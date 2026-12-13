// ============================================================
// Stripe-SEPA: Serverseitige Abläufe
//
//   1. Mandat einholen:  Checkout-Seite (mode=setup) → Kunde gibt IBAN
//      ein und erteilt das SEPA-Mandat. Der Webhook trägt Mandat,
//      Zahlungsmethode, Referenz und Kontoendung beim Kunden ein.
//   2. Einziehen:        PaymentIntent über den Rechnungsbetrag mit dem
//      gespeicherten Mandat. Rechnungsnummer steht in Beschreibung,
//      Metadaten und auf dem Kontoauszug des Kunden.
//   3. Webhook:          Erfolg → Rechnung bezahlt + Buchung auf das
//      Stripe-Konto; Fehlschlag/Rückbuchung → Vermerk an der Rechnung;
//      Auszahlung → Umbuchung Stripe-Konto → Bankkonto.
//   4. Tageslauf:        Rechnungen aus Daueraufträgen für Kunden mit
//      SEPA-Einzug werden versendet und eingezogen.
//
// Ein Stripe-Konto gehört zu genau einem Mandanten der Suite
// (STRIPE_MANDANT_ID). Nur dieser Mandant darf die Funktionen nutzen.
// ============================================================

import Stripe from 'stripe';
import type { createAdminClient } from '@/lib/supabase/admin';
import { rechnungVersenden } from '@/lib/rechnung/versand';
import {
  einzugVerhindert, inCent, kontoauszugText, mandatStatusAusStripe, wienerDatum,
} from './einzug';

type Admin = ReturnType<typeof createAdminClient>;

export class StripeNichtEingerichtet extends Error {}

export function stripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new StripeNichtEingerichtet('Stripe ist nicht eingerichtet (STRIPE_SECRET_KEY fehlt).');
  return new Stripe(key);
}

/** Der Mandant, dem das Stripe-Konto gehört. */
export function stripeMandantId(): string {
  const id = process.env.STRIPE_MANDANT_ID?.trim();
  if (!id) throw new StripeNichtEingerichtet('Stripe ist nicht eingerichtet (STRIPE_MANDANT_ID fehlt).');
  return id;
}

/** true, wenn der Mandant das Stripe-Konto nutzen darf. */
export function istStripeMandant(clientId: string): boolean {
  return !!process.env.STRIPE_MANDANT_ID && process.env.STRIPE_MANDANT_ID.trim() === clientId;
}

// ------------------------------------------------------------
// 1. Mandat einholen
// ------------------------------------------------------------

export async function mandatLinkErzeugen(
  admin: Admin,
  stripe: Stripe,
  args: { clientId: string; customerId: string; basisUrl: string },
): Promise<{ url: string }> {
  const { data: kunde, error } = await admin
    .from('customers')
    .select('id, name, email, stripe_customer_id')
    .eq('id', args.customerId)
    .eq('client_id', args.clientId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!kunde) throw new Error('Kunde nicht gefunden.');

  let stripeKundeId = kunde.stripe_customer_id;
  if (!stripeKundeId) {
    const sk = await stripe.customers.create({
      name: kunde.name,
      email: kunde.email ?? undefined,
      preferred_locales: ['de'],
      metadata: { client_id: args.clientId, customer_id: kunde.id },
    }, { idempotencyKey: `kunde-${kunde.id}` });
    stripeKundeId = sk.id;
    const { error: upErr } = await admin.from('customers')
      .update({ stripe_customer_id: stripeKundeId })
      .eq('id', kunde.id);
    if (upErr) throw new Error(upErr.message);
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'setup',
    customer: stripeKundeId,
    currency: 'eur',
    allowed_payment_method_types: ['sepa_debit'],
    locale: 'de',
    success_url: `${args.basisUrl}/sepa-mandat?ergebnis=ok`,
    cancel_url: `${args.basisUrl}/sepa-mandat?ergebnis=abgebrochen`,
    metadata: { client_id: args.clientId, customer_id: kunde.id },
  });
  if (!session.url) throw new Error('Stripe hat keinen Link geliefert.');

  await admin.from('customers')
    .update({ sepa_mandat_status: 'angefragt' })
    .eq('id', kunde.id)
    .in('sepa_mandat_status', ['keins', 'inaktiv']);

  return { url: session.url };
}

// ------------------------------------------------------------
// 2. Einziehen
// ------------------------------------------------------------

export type EinzugErgebnis = { ok: true; paymentIntentId: string } | { ok: false; fehler: string };

export async function rechnungEinziehen(
  admin: Admin,
  stripe: Stripe,
  args: { clientId: string; invoiceId: string },
): Promise<EinzugErgebnis> {
  const { data: rechnung, error } = await admin
    .from('invoices')
    .select('id, status, invoice_number, total_gross, transaction_id, einzug_status, stripe_payment_intent_id, customers(*)')
    .eq('id', args.invoiceId)
    .eq('client_id', args.clientId)
    .maybeSingle();
  if (error) return { ok: false, fehler: error.message };
  if (!rechnung) return { ok: false, fehler: 'Rechnung nicht gefunden.' };

  const kunde = rechnung.customers as unknown as {
    id: string; stripe_customer_id: string | null; stripe_payment_method_id: string | null;
    stripe_mandat_id: string | null; sepa_mandat_status: string; sepa_einzug: boolean;
  } | null;

  const grund = einzugVerhindert(rechnung, kunde);
  if (grund) return { ok: false, fehler: grund };

  // Rechnung für diesen Einzug "beanspruchen". Laufen Tageslauf und
  // Knopfdruck gleichzeitig, gewinnt genau einer.
  const vorher = rechnung.einzug_status;
  let claim = admin.from('invoices')
    .update({ einzug_status: 'eingereicht', einzug_am: new Date().toISOString(), einzug_fehler: null })
    .eq('id', rechnung.id);
  claim = vorher === null ? claim.is('einzug_status', null) : claim.eq('einzug_status', vorher);
  const { data: beansprucht, error: claimErr } = await claim.select('id');
  if (claimErr) return { ok: false, fehler: claimErr.message };
  if (!beansprucht?.length) return { ok: false, fehler: 'Der Einzug wurde gerade parallel gestartet.' };

  try {
    const nr = rechnung.invoice_number!;
    const pi = await stripe.paymentIntents.create({
      amount: inCent(rechnung.total_gross),
      currency: 'eur',
      customer: kunde!.stripe_customer_id!,
      payment_method: kunde!.stripe_payment_method_id!,
      allowed_payment_method_types: ['sepa_debit'],
      mandate: kunde!.stripe_mandat_id!,
      confirm: true,
      off_session: true,
      description: `Rechnung ${nr}`,
      statement_descriptor: kontoauszugText(nr),
      metadata: { client_id: args.clientId, invoice_id: rechnung.id, invoice_number: nr },
    }, {
      // Ein neuer Versuch nach einem Fehlschlag braucht einen neuen Schlüssel
      idempotencyKey: `einzug-${rechnung.id}-${rechnung.stripe_payment_intent_id ?? 'erst'}`,
    });

    const { error: upErr } = await admin.from('invoices')
      .update({ stripe_payment_intent_id: pi.id })
      .eq('id', rechnung.id);
    if (upErr) console.error('[Stripe] PaymentIntent-Kennung nicht gespeichert', rechnung.id, pi.id, upErr.message);
    return { ok: true, paymentIntentId: pi.id };
  } catch (e) {
    const fehler = e instanceof Error ? e.message : 'Unbekannter Fehler bei Stripe';
    await admin.from('invoices')
      .update({ einzug_status: 'fehlgeschlagen', einzug_fehler: fehler })
      .eq('id', rechnung.id);
    return { ok: false, fehler };
  }
}

// ------------------------------------------------------------
// 3. Webhook
// ------------------------------------------------------------

async function rechnungZuPaymentIntent(admin: Admin, clientId: string, pi: Stripe.PaymentIntent) {
  const { data } = await admin.from('invoices')
    .select('id, recurring_id, invoice_number')
    .eq('client_id', clientId)
    .eq('stripe_payment_intent_id', pi.id)
    .maybeSingle();
  if (data) return data;
  // Fallback: Kennung wurde nicht gespeichert, aber die Metadaten stimmen
  const invId = pi.metadata?.invoice_id;
  if (!invId || pi.metadata?.client_id !== clientId) return null;
  const { data: perMeta } = await admin.from('invoices')
    .select('id, recurring_id, invoice_number')
    .eq('client_id', clientId)
    .eq('id', invId)
    .maybeSingle();
  if (perMeta) {
    await admin.from('invoices').update({ stripe_payment_intent_id: pi.id }).eq('id', perMeta.id);
  }
  return perMeta;
}

async function einstellungen(admin: Admin, clientId: string) {
  const { data } = await admin.from('stripe_einstellungen')
    .select('*').eq('client_id', clientId).maybeSingle();
  return data;
}

async function mandatEintragen(admin: Admin, stripe: Stripe, clientId: string, session: Stripe.Checkout.Session) {
  if (session.mode !== 'setup' || !session.setup_intent) return;
  const siId = typeof session.setup_intent === 'string' ? session.setup_intent : session.setup_intent.id;
  const si = await stripe.setupIntents.retrieve(siId, { expand: ['mandate', 'payment_method'] });
  const mandat = si.mandate && typeof si.mandate !== 'string' ? si.mandate : null;
  const pm = si.payment_method && typeof si.payment_method !== 'string' ? si.payment_method : null;
  const stripeKundeId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
  if (!mandat || !pm || !stripeKundeId) {
    throw new Error(`Setup ${siId}: Mandat, Zahlungsmethode oder Kunde fehlt.`);
  }

  const { data, error } = await admin.from('customers')
    .update({
      stripe_payment_method_id: pm.id,
      stripe_mandat_id: mandat.id,
      sepa_mandat_status: mandatStatusAusStripe(mandat.status),
      sepa_mandat_referenz: mandat.payment_method_details?.sepa_debit?.reference ?? null,
      sepa_iban_last4: pm.sepa_debit?.last4 ?? null,
      sepa_mandat_seit: new Date().toISOString(),
    })
    .eq('client_id', clientId)
    .eq('stripe_customer_id', stripeKundeId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error(`Kein Kunde mit Stripe-Kennung ${stripeKundeId}.`);
}

async function zahlungErfolgreich(admin: Admin, stripe: Stripe, clientId: string, pi: Stripe.PaymentIntent, eventZeit: number) {
  const rechnung = await rechnungZuPaymentIntent(admin, clientId, pi);
  if (!rechnung) throw new Error(`Keine Rechnung zu ${pi.id}.`);

  const st = await einstellungen(admin, clientId);
  let kategorie: string | null = null;
  if (rechnung.recurring_id) {
    const { data: da } = await admin.from('recurring_transactions')
      .select('category_id').eq('id', rechnung.recurring_id).maybeSingle();
    kategorie = da?.category_id ?? null;
  }
  kategorie = kategorie ?? st?.einnahmen_kategorie_id ?? null;

  // Stripe-Gebühr zur Information an der Rechnung vermerken. Verbucht
  // wird sie über die monatliche Gebührenrechnung von Stripe.
  let gebuehr: number | null = null;
  if (pi.latest_charge) {
    try {
      const chargeId = typeof pi.latest_charge === 'string' ? pi.latest_charge : pi.latest_charge.id;
      const charge = await stripe.charges.retrieve(chargeId, { expand: ['balance_transaction'] });
      const bt = charge.balance_transaction;
      if (bt && typeof bt !== 'string') gebuehr = bt.fee / 100;
    } catch (e) {
      console.error('[Stripe] Gebühr nicht ermittelbar', pi.id, e);
    }
  }

  if (!kategorie) {
    // Ohne Kategorie keine Buchung: Rechnung bleibt offen, mit Hinweis.
    await admin.from('invoices').update({
      einzug_status: 'erfolgreich', stripe_gebuehr: gebuehr,
      einzug_fehler: 'Eingezogen, aber nicht verbucht: keine Einnahmen-Kategorie (Dauerauftrag oder Stripe-Einstellungen). Bitte manuell als bezahlt buchen.',
    }).eq('id', rechnung.id);
    return;
  }

  const { error } = await admin.rpc('stripe_zahlung_buchen', {
    p_invoice_id: rechnung.id,
    p_paid_date: wienerDatum(eventZeit),
    p_category_id: kategorie,
    p_account_id: st?.stripe_konto_id ?? null,
    p_stripe_ref: pi.id,
  });
  if (error) throw new Error(`Buchung ${rechnung.invoice_number}: ${error.message}`);

  await admin.from('invoices').update({
    einzug_status: 'erfolgreich', einzug_fehler: null, stripe_gebuehr: gebuehr,
  }).eq('id', rechnung.id);
}

async function zahlungFehlgeschlagen(admin: Admin, clientId: string, pi: Stripe.PaymentIntent) {
  const rechnung = await rechnungZuPaymentIntent(admin, clientId, pi);
  if (!rechnung) throw new Error(`Keine Rechnung zu ${pi.id}.`);
  await admin.from('invoices').update({
    einzug_status: 'fehlgeschlagen',
    einzug_fehler: pi.last_payment_error?.message ?? 'Lastschrift von der Bank abgelehnt.',
  }).eq('id', rechnung.id);
}

async function rueckbuchung(admin: Admin, clientId: string, dispute: Stripe.Dispute) {
  const piId = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id;
  if (!piId) return;
  const { data } = await admin.from('invoices')
    .update({
      einzug_status: 'rueckbuchung',
      einzug_fehler: `Lastschrift vom Kunden zurückgebucht (${dispute.reason}). Die Buchung des Zahlungseingangs bitte manuell zurücknehmen und mit dem Kunden klären.`,
    })
    .eq('client_id', clientId)
    .eq('stripe_payment_intent_id', piId)
    .select('id');
  if (!data?.length) throw new Error(`Keine Rechnung zu ${piId} (Rückbuchung ${dispute.id}).`);
}

async function auszahlung(admin: Admin, clientId: string, payout: Stripe.Payout) {
  if (payout.amount <= 0) return;
  const st = await einstellungen(admin, clientId);
  if (!st?.stripe_konto_id || !st.auszahlung_konto_id) {
    console.warn('[Stripe] Auszahlung ohne Kontozuordnung übersprungen', payout.id);
    return;
  }
  const { error } = await admin.from('account_transfers').insert({
    client_id: clientId,
    from_account_id: st.stripe_konto_id,
    to_account_id: st.auszahlung_konto_id,
    transfer_date: wienerDatum(payout.arrival_date),
    amount: payout.amount / 100,
    description: `Stripe-Auszahlung ${payout.id}`,
  });
  if (error) throw new Error(`Umbuchung ${payout.id}: ${error.message}`);
}

/**
 * Verarbeitet ein (bereits signaturgeprüftes) Ereignis genau einmal.
 * Wirft bei Fehlern – die Route antwortet dann 500 und Stripe stellt
 * das Ereignis später erneut zu.
 */
export async function webhookVerarbeiten(admin: Admin, stripe: Stripe, event: Stripe.Event): Promise<'verarbeitet' | 'doppelt' | 'ignoriert'> {
  const clientId = stripeMandantId();

  const { data: bekannt } = await admin.from('stripe_events')
    .select('processed_at').eq('id', event.id).maybeSingle();
  if (bekannt?.processed_at) return 'doppelt';
  if (!bekannt) {
    const { error } = await admin.from('stripe_events').insert({ id: event.id, type: event.type });
    // Paralleler Zustellversuch hat gewonnen
    if (error) return 'doppelt';
  }

  try {
    let ergebnis: 'verarbeitet' | 'ignoriert' = 'verarbeitet';
    switch (event.type) {
      case 'checkout.session.completed':
        await mandatEintragen(admin, stripe, clientId, event.data.object);
        break;
      case 'mandate.updated': {
        const m = event.data.object;
        await admin.from('customers')
          .update({ sepa_mandat_status: mandatStatusAusStripe(m.status) })
          .eq('client_id', clientId)
          .eq('stripe_mandat_id', m.id);
        break;
      }
      case 'payment_intent.processing': {
        const pi = event.data.object;
        await admin.from('invoices').update({ einzug_status: 'eingereicht' })
          .eq('client_id', clientId).eq('stripe_payment_intent_id', pi.id)
          .is('transaction_id', null);
        break;
      }
      case 'payment_intent.succeeded':
        await zahlungErfolgreich(admin, stripe, clientId, event.data.object, event.created);
        break;
      case 'payment_intent.payment_failed':
        await zahlungFehlgeschlagen(admin, clientId, event.data.object);
        break;
      case 'charge.dispute.created':
        await rueckbuchung(admin, clientId, event.data.object);
        break;
      case 'payout.paid':
        await auszahlung(admin, clientId, event.data.object);
        break;
      default:
        ergebnis = 'ignoriert';
    }
    await admin.from('stripe_events')
      .update({ processed_at: new Date().toISOString(), fehler: null }).eq('id', event.id);
    return ergebnis;
  } catch (e) {
    const fehler = e instanceof Error ? e.message : String(e);
    await admin.from('stripe_events').update({ fehler }).eq('id', event.id);
    throw e;
  }
}

// ------------------------------------------------------------
// 4. Tageslauf
// ------------------------------------------------------------

export type TageslaufErgebnis = {
  versendet: string[];
  eingezogen: string[];
  fehler: { rechnung: string; fehler: string }[];
};

/**
 * Rechnungen aus Daueraufträgen für Kunden mit SEPA-Einzug und aktivem
 * Mandat: noch nicht versendete werden zuerst versendet (der Hinweis
 * auf der Rechnung ist die Vorabankündigung), dann eingezogen.
 * Rechnungen von vor der Mandatserteilung bleiben unberührt.
 */
export async function tageslauf(admin: Admin, stripe: Stripe): Promise<TageslaufErgebnis> {
  const clientId = stripeMandantId();
  const ergebnis: TageslaufErgebnis = { versendet: [], eingezogen: [], fehler: [] };

  const { data: kunden, error: kErr } = await admin.from('customers')
    .select('id, sepa_mandat_seit')
    .eq('client_id', clientId)
    .eq('sepa_einzug', true)
    .eq('sepa_mandat_status', 'aktiv');
  if (kErr) throw new Error(kErr.message);

  for (const k of kunden ?? []) {
    if (!k.sepa_mandat_seit) continue;
    const { data: rechnungen, error } = await admin.from('invoices')
      .select('id, invoice_number, sent_at')
      .eq('client_id', clientId)
      .eq('customer_id', k.id)
      .eq('status', 'open')
      .is('einzug_status', null)
      .is('transaction_id', null)
      .not('recurring_id', 'is', null)
      .gte('created_at', k.sepa_mandat_seit)
      .order('invoice_date');
    if (error) throw new Error(error.message);

    for (const r of rechnungen ?? []) {
      const nr = r.invoice_number ?? r.id;
      if (!r.sent_at) {
        const v = await rechnungVersenden(admin, { clientId, userId: null, invoiceId: r.id });
        if ('error' in v) {
          ergebnis.fehler.push({ rechnung: nr, fehler: `Versand: ${v.error}` });
          continue; // ohne Vorabankündigung kein Einzug
        }
        ergebnis.versendet.push(nr);
      }
      const e = await rechnungEinziehen(admin, stripe, { clientId, invoiceId: r.id });
      if (!('fehler' in e)) ergebnis.eingezogen.push(nr);
      else ergebnis.fehler.push({ rechnung: nr, fehler: `Einzug: ${e.fehler}` });
    }
  }
  return ergebnis;
}
