// Buchung bearbeiten – /buchungen/[id]/bearbeiten
import { createClient } from '@/lib/supabase/server';
import { redirect, notFound } from 'next/navigation';
import BuchungBearbeitenForm from './BuchungBearbeitenForm';
import { getMyClientId } from '@/lib/supabase/get-my-client';
import { Pencil } from 'lucide-react';
import { auswaehlbareKategorien } from '@/lib/kategorien';

export default async function BuchungBearbeitenPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const clientId = await getMyClientId(supabase, user.id);
  const { data: client } = !clientId ? { data: null } : await supabase
    .from('clients')
    .select('id, booking_mode')
    .eq('id', clientId)
    .maybeSingle();

  if (!client) redirect('/dashboard');

  // Buchung laden – nur wenn sie dem Mandanten gehört
  const { data: transaction } = await supabase
    .from('transactions')
    .select('id, type, amount_net, vat_rate, vat_amount, booking_date, description, is_locked, category_id, is_eauto, ust_kennzeichen, bewirtung_anlass, bewirtung_teilnehmer, reise_typ, reise_ziel, reise_zweck, reise_von, reise_bis, reise_km, reise_stunden, account_id, is_reconciled')
    .eq('id', id)
    .eq('client_id', client.id)
    .maybeSingle();

  if (!transaction) notFound();
  if (transaction.is_locked) redirect('/buchungen');

  // Aktive Konten – plus das bisher zugeordnete, falls es inzwischen
  // deaktiviert wurde (sonst ginge die Zuordnung beim Speichern verloren).
  const { data: accounts } = await supabase
    .from('accounts')
    .select('id, name, type, is_active')
    .eq('client_id', client.id)
    .order('name');
  const kontoAuswahl = (accounts ?? []).filter(a => a.is_active || a.id === transaction.account_id);

  const { data: categories } = await supabase
    .from('categories')
    .select('id, name, type, vat_rate')
    .order('type')
    .order('sort_order');

  // Bereits vorhandene Belege dieser Buchung laden, damit sie nachträglich
  // ergänzt (oder eingesehen/gelöscht) werden können. Die Belegverwaltung
  // ist – wie im Neu-Formular – immer verfügbar, kein Freischalt-Flag nötig.
  const { data: attachments } = await supabase
    .from('attachments')
    .select('id, file_name, storage_path, uploaded_at')
    .eq('transaction_id', transaction.id)
    .order('uploaded_at', { ascending: true });

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-navy tracking-[-0.01em] flex items-center gap-2">
          <Pencil size={24} strokeWidth={1.75} className="text-navy" />
          Buchung bearbeiten
        </h1>
        <p className="text-ink-2 text-sm mt-0.5">Änderungen werden sofort gespeichert.</p>
      </div>
      <BuchungBearbeitenForm
        transaction={transaction}
        categories={await auswaehlbareKategorien(supabase, client.id, categories, [transaction.category_id])}
        bookingMode={client.booking_mode ?? 'netto'}
        attachmentsEnabled={true}
        attachments={attachments ?? []}
        clientId={client.id}
        accounts={kontoAuswahl}
      />
    </div>
  );
}
