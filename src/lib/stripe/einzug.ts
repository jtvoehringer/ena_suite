// ============================================================
// Stripe-SEPA: reine Hilfsfunktionen (ohne Netz, ohne Datenbank)
//
// Grundsatz: Die Suite schreibt die Rechnung, Stripe holt nur das
// Mandat und zieht den Betrag ein. Siehe src/lib/stripe/server.ts.
// ============================================================

import type { EinzugStatus, SepaMandatStatus } from '@/lib/supabase/database.types';

export type SepaKunde = {
  sepa_einzug?: boolean | null;
  sepa_mandat_status?: string | null;
  sepa_mandat_referenz?: string | null;
  sepa_iban_last4?: string | null;
  stripe_customer_id?: string | null;
  stripe_payment_method_id?: string | null;
  stripe_mandat_id?: string | null;
};

export type EinzugRechnung = {
  status: string;
  invoice_number: string | null;
  total_gross: number | string;
  transaction_id: string | null;
  einzug_status: EinzugStatus | null;
};

/** Mandat ist da und darf für Einzüge benutzt werden. */
export function mandatAktiv(k: SepaKunde | null | undefined): boolean {
  return !!k
    && k.sepa_mandat_status === 'aktiv'
    && !!k.stripe_customer_id
    && !!k.stripe_payment_method_id
    && !!k.stripe_mandat_id;
}

/**
 * Hinweis auf der Rechnung. Er gilt zugleich als Vorabankündigung
 * (Pre-Notification) des Einzugs nach dem SEPA-Regelwerk.
 * Nur wenn der Kunde für den Einzug vorgesehen ist und das Mandat steht.
 */
export function sepaHinweis(k: SepaKunde | null | undefined): string | null {
  if (!k?.sepa_einzug || !mandatAktiv(k)) return null;
  const konto = k.sepa_iban_last4 ? ` von Ihrem Konto mit der Endung ${k.sepa_iban_last4}` : '';
  const ref = k.sepa_mandat_referenz ? ` (Mandatsreferenz ${k.sepa_mandat_referenz})` : '';
  return `Der Rechnungsbetrag wird in den nächsten Tagen per SEPA-Lastschrift${konto}${ref} eingezogen. Bitte nicht überweisen.`;
}

/** Euro-Betrag (auch als Text aus NUMERIC) in Cent. */
export function inCent(betrag: number | string): number {
  const n = typeof betrag === 'string' ? Number(betrag) : betrag;
  if (!Number.isFinite(n)) throw new Error(`Ungültiger Betrag: ${betrag}`);
  return Math.round(n * 100);
}

/** Gibt null zurück, wenn eingezogen werden darf, sonst den Grund. */
export function einzugVerhindert(r: EinzugRechnung, k: SepaKunde | null | undefined): string | null {
  if (r.status !== 'open') return 'Nur offene (finalisierte, unbezahlte) Rechnungen können eingezogen werden.';
  if (!r.invoice_number) return 'Die Rechnung hat noch keine Rechnungsnummer.';
  if (r.transaction_id) return 'Die Rechnung ist bereits als bezahlt verbucht.';
  if (r.einzug_status === 'eingereicht') return 'Der Einzug läuft bereits.';
  if (r.einzug_status === 'erfolgreich') return 'Der Betrag wurde bereits eingezogen.';
  if (r.einzug_status === 'rueckbuchung') return 'Der Einzug wurde zurückgebucht. Bitte mit dem Kunden klären, bevor erneut eingezogen wird.';
  if (inCent(r.total_gross) <= 0) return 'Der Rechnungsbetrag ist 0 oder negativ.';
  if (!mandatAktiv(k)) return 'Für diesen Kunden liegt kein aktives SEPA-Mandat vor.';
  return null;
}

/** Stripe-Mandatsstatus → Status in der Suite. */
export function mandatStatusAusStripe(status: string | null | undefined): SepaMandatStatus {
  if (status === 'active') return 'aktiv';
  if (status === 'inactive') return 'inaktiv';
  if (status === 'pending') return 'angefragt';
  return 'keins';
}

/** Unix-Sekunden → Kalendertag in Wien (JJJJ-MM-TT). */
export function wienerDatum(unixSekunden: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(unixSekunden * 1000));
}

/**
 * Text auf dem Kontoauszug des Kunden (max. 22 Zeichen, ohne < > \ ' " *).
 * Enthält die Rechnungsnummer, damit der Kunde die Abbuchung zuordnen kann.
 */
export function kontoauszugText(rechnungsnummer: string): string {
  const sauber = `RE ${rechnungsnummer}`.replace(/[<>\\'"*]/g, '').trim();
  return sauber.slice(0, 22);
}

export const EINZUG_STATUS_TEXT: Record<EinzugStatus, string> = {
  eingereicht:    'Einzug eingereicht',
  erfolgreich:    'Eingezogen',
  fehlgeschlagen: 'Einzug fehlgeschlagen',
  rueckbuchung:   'Zurückgebucht',
};

export const MANDAT_STATUS_TEXT: Record<SepaMandatStatus, string> = {
  keins:     'Kein Mandat',
  angefragt: 'Mandat angefragt',
  aktiv:     'Mandat aktiv',
  inaktiv:   'Mandat inaktiv',
};
