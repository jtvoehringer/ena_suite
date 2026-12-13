'use client';

// Stripe-SEPA: welches Konto das Stripe-Guthaben abbildet, wohin
// Stripe auszahlt und welche Einnahmen-Kategorie gilt, wenn eine
// Rechnung aus keinem Dauerauftrag stammt.

import { useState } from 'react';
import { Landmark, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

type Option = { id: string; name: string };
type Props = {
  clientId: string;
  konten: (Option & { type: string })[];
  kategorien: Option[];
  initial: { stripe_konto_id: string | null; auszahlung_konto_id: string | null; einnahmen_kategorie_id: string | null };
};

export default function StripeEinstellungenCard({ clientId, konten, kategorien, initial }: Props) {
  const [werte, setWerte] = useState(initial);
  const [busy, setBusy]   = useState(false);
  const [msg, setMsg]     = useState('');

  async function speichern() {
    setBusy(true); setMsg('');
    if (werte.stripe_konto_id && werte.stripe_konto_id === werte.auszahlung_konto_id) {
      setMsg('Stripe-Konto und Auszahlungskonto müssen verschieden sein.');
      setBusy(false);
      return;
    }
    const { error } = await createClient().from('stripe_einstellungen').upsert({
      client_id: clientId, ...werte, updated_at: new Date().toISOString(),
    });
    setMsg(error ? error.message : '✓ Gespeichert');
    setBusy(false);
  }

  const auswahl = (feld: keyof typeof werte, optionen: Option[], leer: string) => (
    <select
      value={werte[feld] ?? ''}
      onChange={e => setWerte(w => ({ ...w, [feld]: e.target.value || null }))}
      className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm"
    >
      <option value="">{leer}</option>
      {optionen.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  );

  return (
    <div className="card p-6 space-y-4">
      <h2 className="text-[17px] font-semibold text-navy flex items-center gap-2">
        <Landmark size={18} strokeWidth={1.75} />
        SEPA-Lastschrift über Stripe
      </h2>
      <p className="text-sm text-ink-2">
        Eingezogene Beträge werden auf das Stripe-Konto gebucht. Auszahlungen von Stripe an die Bank
        werden automatisch als Umbuchung erfasst; die Auszahlung im Bankimport daher nicht noch einmal buchen.
        Stripe-Gebühren kommen über die monatliche Gebührenrechnung von Stripe als Eingangsrechnung (bezahlt vom Stripe-Konto).
      </p>
      <label className="block text-sm space-y-1">
        <span className="text-ink-2">Stripe-Konto (Konto-Art „Zahlungsdienst“)</span>
        {auswahl('stripe_konto_id', konten.filter(k => k.type === 'zahlungsdienst'), '– bitte wählen –')}
      </label>
      <label className="block text-sm space-y-1">
        <span className="text-ink-2">Auszahlungen gehen auf</span>
        {auswahl('auszahlung_konto_id', konten.filter(k => k.type !== 'zahlungsdienst'), '– bitte wählen –')}
      </label>
      <label className="block text-sm space-y-1">
        <span className="text-ink-2">Einnahmen-Kategorie für Rechnungen ohne Dauerauftrag</span>
        {auswahl('einnahmen_kategorie_id', kategorien, '– keine (dann manuell buchen) –')}
      </label>
      <button
        type="button" onClick={speichern} disabled={busy}
        className="inline-flex items-center gap-2 bg-navy hover:bg-navy-2 text-white text-sm font-semibold px-4 py-2 rounded-xl disabled:opacity-50"
      >
        {busy && <Loader2 size={15} className="animate-spin" />}
        Speichern
      </button>
      {msg && (
        <p className={`text-sm px-3 py-2 rounded-lg ${msg.startsWith('✓') ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>{msg}</p>
      )}
    </div>
  );
}
