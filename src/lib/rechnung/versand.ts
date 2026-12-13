// Rechnungsversand per E-Mail (PDF + Zusatzanhänge, Resend).
//
// Aus der Route /api/rechnungen/[id]/send herausgelöst, damit auch der
// tägliche Stripe-Lauf Rechnungen aus Daueraufträgen versenden kann.
// userId ist beim Lauf ohne Benutzer null.

import { Resend } from 'resend';
import type { createAdminClient } from '@/lib/supabase/admin';
import { renderInvoicePdf } from '@/lib/pdf/invoiceReactPdf';
import { istEmail, versandProtokollieren } from '@/lib/mail/versand';
import { anrede } from '@/lib/mail/anrede';
import { sepaHinweis } from '@/lib/stripe/einzug';

type Admin = ReturnType<typeof createAdminClient>;

export type VersandErgebnis =
  | { ok: true; sentAt: string; sentTo: string }
  | { ok: false; error: string; status: number };

function fehler(error: string, status: number): VersandErgebnis {
  return { ok: false, error, status };
}

export async function rechnungVersenden(
  admin: Admin,
  args: { clientId: string; userId: string | null; invoiceId: string; to?: string; message?: string },
): Promise<VersandErgebnis> {
  const { clientId, userId, invoiceId: id } = args;
  const body = { to: args.to, message: args.message };

  // Rechnung + Kunde + Branding + eigene Firmendaten laden
  const [{ data: invoice }, { data: branding }, { data: clientData }] = await Promise.all([
    admin.from('invoices')
      .select(`*, customers(*)`)
      .eq('id', id)
      .eq('client_id', clientId)
      .maybeSingle(),
    admin.from('client_branding').select('*')
      .eq('client_id', clientId).maybeSingle(),
    admin.from('clients').select('company_name, uid_number')
      .eq('id', clientId).maybeSingle(),
  ]);

  if (!invoice) {
    return fehler('Rechnung nicht gefunden', 404);
  }

  // Ein Entwurf hat noch keine Rechnungsnummer. Ohne die ist die
  // Rechnung nach § 11 Abs. 1 Z 2 UStG unvollständig – und beim
  // Empfänger nicht vorsteuerabzugsfähig.
  if (invoice.status === 'draft' || !invoice.invoice_number) {
    return fehler('Diese Rechnung ist noch ein Entwurf und hat keine Rechnungsnummer. Bitte zuerst finalisieren.', 400);
  }
  if (invoice.status === 'cancelled') {
    return fehler('Diese Rechnung ist storniert und kann nicht versendet werden.', 400);
  }

  const customer = invoice.customers as {
    name: string; contact_person: string | null;
    street: string | null; zip: string | null; city: string | null;
    country: string; uid_number: string | null; email: string | null;
    sepa_einzug?: boolean; sepa_mandat_status?: string;
    sepa_mandat_referenz?: string | null; sepa_iban_last4?: string | null;
  } | null;

  // Bei aktivem SEPA-Mandat steht der Einzugshinweis auf der Rechnung.
  // Er gilt zugleich als Vorabankündigung (Pre-Notification) des
  // Einzugs. Gespeichert wird er in den Notizen der Rechnung, damit
  // die PDF-Ansicht in der Suite dasselbe zeigt wie das Mail-PDF.
  const hinweis = sepaHinweis(customer);
  if (hinweis && !(invoice.notes ?? '').includes(hinweis)) {
    const notes = invoice.notes?.trim() ? `${invoice.notes.trim()}\n\n${hinweis}` : hinweis;
    const { error: notizErr } = await admin.from('invoices').update({ notes }).eq('id', id);
    if (notizErr) return fehler(`SEPA-Hinweis konnte nicht gespeichert werden: ${notizErr.message}`, 500);
    invoice.notes = notes;
  }

  const recipient = body.to?.trim() || customer?.email?.trim() || '';
  if (!recipient) {
    return fehler('Keine Empfänger-E-Mail-Adresse vorhanden. Bitte beim Kunden hinterlegen oder manuell eingeben.', 400);
  }
  if (!istEmail(recipient)) {
    return fehler(`"${recipient}" ist keine gültige E-Mail-Adresse.`, 400);
  }

  const apiKey = process.env.RESEND_API_KEY;
  const fromAddress = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !fromAddress) {
    return fehler('E-Mail-Versand ist noch nicht konfiguriert (RESEND_API_KEY / RESEND_FROM_EMAIL fehlt in den Umgebungsvariablen).', 500);
  }

  // Zusatzanhänge (Leistungs-/Zeitnachweise) der Rechnung laden.
  // Geladen wird mit dem Service-Role-Schlüssel – deshalb gilt dieselbe
  // Pfadprüfung wie bei der Belegerkennung: nur aus dem Ordner des
  // eigenen Mandanten, sonst wird der Anhang übersprungen.
  const { data: anhangZeilen } = await admin
    .from('invoice_attachments')
    .select('file_name, storage_path, file_size')
    .eq('invoice_id', id)
    .eq('client_id', clientId)
    .order('created_at', { ascending: true });

  const gesamtGroesse = (anhangZeilen ?? []).reduce((s, a) => s + (Number(a.file_size) || 0), 0);
  if (gesamtGroesse > 25 * 1024 * 1024) {
    return fehler('Die Anhänge sind zusammen größer als 25 MB – das übersteigt das E-Mail-Limit. Bitte einzelne Anhänge entfernen.', 400);
  }

  const erlaubt = await versandProtokollieren(admin, {
    clientId: clientId,
    userId: userId,
    zweck: 'rechnung',
    empfaenger: recipient,
  });
  if (!erlaubt.ok) {
    return fehler(erlaubt.fehler ?? 'Versandlimit erreicht.', 429);
  }

  try {
    const pdfBuffer = await renderInvoicePdf({
      invoice: {
        invoice_number: invoice.invoice_number,
        invoice_date: invoice.invoice_date,
        due_date: invoice.due_date,
        total_net: invoice.total_net,
        total_vat: invoice.total_vat,
        total_gross: invoice.total_gross,
        notes: invoice.notes,
        footer_override: invoice.footer_override,
        items: invoice.items ?? [],
      },
      customer,
      branding: branding ?? null,
      senderCompanyName: clientData?.company_name ?? '',
      senderUid: clientData?.uid_number ?? null,
    });

    const mailAnhaenge: { filename: string; content: Buffer }[] = [
      {
        filename: `Rechnung-${invoice.invoice_number || id}.pdf`,
        content: pdfBuffer,
      },
    ];
    for (const a of anhangZeilen ?? []) {
      const pfad = String(a.storage_path ?? '');
      if (!pfad.startsWith(`${clientId}/`) || pfad.includes('..')) {
        console.error('[Rechnungsversand] Anhang außerhalb des Mandantenordners übersprungen:', pfad);
        continue;
      }
      const { data: datei, error: dlErr } = await admin.storage.from('belege').download(pfad);
      if (dlErr || !datei) {
        // Lieber abbrechen als eine Rechnung ohne den zugesagten
        // Nachweis zu verschicken.
        return fehler(`Anhang "${a.file_name}" konnte nicht geladen werden (${dlErr?.message ?? 'nicht gefunden'}). Bitte den Anhang entfernen oder neu hochladen.`, 500);
      }
      mailAnhaenge.push({
        filename: a.file_name,
        content: Buffer.from(await datei.arrayBuffer()),
      });
    }

    const resend = new Resend(apiKey);
    const senderName = clientData?.company_name || 'Ihre Buchhaltung';
    // Angesprochen wird der Kontakt ("z.H." der Rechnung, sonst der
    // aus dem Kundenstamm) – nicht die Firmenbezeichnung.
    const gruss = anrede(invoice.contact_person || customer?.contact_person);

    const { error: sendErr } = await resend.emails.send({
      from: fromAddress,
      to: recipient,
      subject: `Rechnung ${invoice.invoice_number || ''} von ${senderName}`.trim(),
      text: [
        gruss,
        '',
        body.message?.trim() || `anbei erhalten Sie die Rechnung ${invoice.invoice_number || ''}.`,
        '',
        `Freundliche Grüße`,
        senderName,
      ].join('\n'),
      attachments: mailAnhaenge,
    });

    if (sendErr) {
      return fehler(sendErr.message, 502);
    }

    const sentAt = new Date().toISOString();
    const { error: sentErr } = await admin.from('invoices').update({ sent_at: sentAt, sent_to: recipient }).eq('id', id);
    if (sentErr) {
      // Die Mail ist raus – der Vermerk fehlt. Ohne Log versendet
      // der Nutzer die Rechnung womöglich ein zweites Mal.
      console.error('[Rechnungsversand] sent_at konnte nicht gesetzt werden', sentErr);
    }

    return { ok: true, sentAt, sentTo: recipient };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unbekannter Fehler beim Versand';
    return fehler(msg, 500);
  }
}
