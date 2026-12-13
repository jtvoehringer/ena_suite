export const dynamic = 'force-dynamic';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import KundeForm from '../KundeForm';
import StammsatzDauerauftraege, { type StammsatzDauerauftrag } from '../../StammsatzDauerauftraege';
import StammsatzDateien from '../../StammsatzDateien';
import StammsatzAktivitaeten from '../../StammsatzAktivitaeten';
import { kundenAktivitaeten } from '@/lib/stammsatz-aktivitaeten';
import StammsatzRechnungen, { type StammsatzRechnung } from '../../StammsatzRechnungen';
import SepaMandatCard from './SepaMandatCard';
import { istStripeMandant } from '@/lib/stripe/server';

export default async function KundeBearbeitenPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const admin = createAdminClient();
  const { data: membership } = await admin
    .from('client_memberships')
    .select('client_id')
    .eq('user_id', user.id)
    .order('created_at')
    .limit(1)
    .maybeSingle();

  if (!membership?.client_id) redirect('/dashboard');

  const { data: customer } = await admin
    .from('customers')
    .select('*')
    .eq('id', id)
    .eq('client_id', membership.client_id)
    .maybeSingle();

  if (!customer) notFound();

  // Alle Rechnungen dieses Kunden – Grundlage für die Auswertung je Kunde
  const { data: rechnungen } = await admin
    .from('invoices')
    .select('id, invoice_number, invoice_date, due_date, status, total_gross, paid_date, sent_at, sent_to, updated_at, recurring_id')
    .eq('client_id', membership.client_id)
    .eq('customer_id', id)
    .order('invoice_date', { ascending: false });

  const zeilen: StammsatzRechnung[] = (rechnungen ?? []).map(r => ({
    id:      r.id,
    nummer:  r.invoice_number,
    datum:   r.invoice_date,
    faellig: r.due_date,
    status:  r.status,
    brutto:  Number(r.total_gross),
    href:    `/rechnungen/${r.id}`,
  }));


  // Daueraufträge dieses Kunden
  const { data: dauer } = await admin
    .from('recurring_transactions')
    .select('id, name, amount_net, vat_rate, interval, next_run_date, is_active, mode')
    .eq('client_id', membership.client_id)
    .eq('customer_id', id)
    .order('name');

  const auftraege: StammsatzDauerauftrag[] = (dauer ?? []).map(d => ({
    id: d.id, name: d.name, netto: Number(d.amount_net), ust: d.vat_rate,
    intervall: d.interval, naechste: d.next_run_date, aktiv: d.is_active,
    rechnung: d.mode === 'invoice',
  }));


  // Dateien und Notizen am Stammsatz
  const [{ data: dateien }, { data: notizen }] = await Promise.all([
    admin.from('partner_documents')
      .select('id, doc_type, file_name, storage_path, file_size, created_at')
      .eq('client_id', membership.client_id).eq('customer_id', id)
      .order('created_at', { ascending: false }),
    admin.from('partner_notes')
      .select('id, note_date, body, created_at')
      .eq('client_id', membership.client_id).eq('customer_id', id),
  ]);
  const aktivitaeten = kundenAktivitaeten(rechnungen ?? [], dateien ?? [], notizen ?? []);

  const initial = {
    id:           customer.id,
    name:         customer.name          ?? '',
    contact_person: customer.contact_person ?? '',
    payment_days:   customer.payment_days ?? 14,
    street:       customer.street        ?? '',
    zip:          customer.zip           ?? '',
    city:         customer.city          ?? '',
    country:      customer.country       ?? 'Österreich',
    email:        customer.email         ?? '',
    phone:        customer.phone         ?? '',
    uid_number:   customer.uid_number    ?? '',
    notes:        customer.notes         ?? '',
  };

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/kunden" className="text-ink-3 hover:text-navy transition-colors text-sm">
          ← Kunden
        </Link>
        <span className="text-ink-3">/</span>
        <h1 className="text-2xl font-semibold text-navy tracking-[-0.01em]">{customer.name}</h1>
      </div>
      <KundeForm clientId={membership.client_id} initial={initial} />

      {istStripeMandant(membership.client_id) && (
        <div className="mt-5">
          <SepaMandatCard
            customerId={customer.id}
            sepaEinzug={!!customer.sepa_einzug}
            status={customer.sepa_mandat_status ?? 'keins'}
            referenz={customer.sepa_mandat_referenz ?? null}
            last4={customer.sepa_iban_last4 ?? null}
          />
        </div>
      )}

      <div className="mt-5">
        <StammsatzDateien
          clientId={membership.client_id}
          partner={{ art: 'kunde', id }}
          dateien={dateien ?? []}
        />
      </div>

      <div className="mt-5">
        <StammsatzAktivitaeten
          clientId={membership.client_id}
          partner={{ art: 'kunde', id }}
          aktivitaeten={aktivitaeten}
        />
      </div>

      <div className="mt-5">
        <StammsatzRechnungen
          titel="Rechnungen"
          zeilen={zeilen}
          leerText="Für diesen Kunden wurde noch keine Rechnung erstellt."
        />
      </div>

      <div className="mt-5">
        <StammsatzDauerauftraege
          auftraege={auftraege}
          leerText="Für diesen Kunden läuft kein Dauerauftrag – z. B. für einen Supportvertrag mit monatlicher Rechnung."
        />
      </div>
    </div>
  );
}
