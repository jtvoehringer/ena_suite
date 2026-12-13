'use client';

// SEPA-Einzug über Stripe am Kundenstammsatz: Mandatsstatus, Link zum
// Erteilen des Mandats und Schalter für den automatischen Einzug.

import { useState } from 'react';
import { Landmark, Link2, Loader2, Copy } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { MANDAT_STATUS_TEXT } from '@/lib/stripe/einzug';
import type { SepaMandatStatus } from '@/lib/supabase/database.types';

type Props = {
  customerId: string;
  sepaEinzug: boolean;
  status: SepaMandatStatus;
  referenz: string | null;
  last4: string | null;
};

export default function SepaMandatCard(p: Props) {
  const [einzug, setEinzug] = useState(p.sepaEinzug);
  const [link, setLink]     = useState('');
  const [busy, setBusy]     = useState(false);
  const [msg, setMsg]       = useState('');

  async function linkErzeugen() {
    setBusy(true); setMsg(''); setLink('');
    try {
      const res = await fetch('/api/stripe/mandat-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerId: p.customerId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Fehler bei Stripe');
      setLink(data.url);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Fehler bei Stripe');
    }
    setBusy(false);
  }

  async function einzugUmschalten(wert: boolean) {
    setMsg('');
    const { error } = await createClient().from('customers').update({ sepa_einzug: wert }).eq('id', p.customerId);
    if (error) { setMsg(error.message); return; }
    setEinzug(wert);
  }

  const farbe = p.status === 'aktiv' ? 'bg-green-50 text-green-700'
    : p.status === 'angefragt' ? 'bg-amber-50 text-amber-700'
    : 'bg-gray-100 text-ink-2';

  return (
    <div className="card p-6 space-y-4">
      <h2 className="text-[17px] font-semibold text-navy flex items-center gap-2">
        <Landmark size={18} strokeWidth={1.75} />
        SEPA-Lastschrift (Stripe)
      </h2>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${farbe}`}>{MANDAT_STATUS_TEXT[p.status]}</span>
        {p.last4 && <span className="text-ink-2">Konto …{p.last4}</span>}
        {p.referenz && <span className="text-ink-2">Mandatsreferenz {p.referenz}</span>}
      </div>

      <label className="flex items-start gap-3 text-sm text-ink-1">
        <input type="checkbox" className="mt-1" checked={einzug} onChange={e => einzugUmschalten(e.target.checked)} />
        <span>
          Rechnungen aus Daueraufträgen automatisch versenden und einziehen
          <span className="block text-xs text-ink-3">
            Täglich nach dem Dauerauftragslauf: Rechnung per Mail (mit Einzugshinweis), danach Lastschrift über Stripe. Nur bei aktivem Mandat.
          </span>
        </span>
      </label>

      <div className="space-y-2">
        <button
          type="button" onClick={linkErzeugen} disabled={busy}
          className="inline-flex items-center gap-2 bg-navy hover:bg-navy-2 text-white text-sm font-semibold px-4 py-2 rounded-xl disabled:opacity-50"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />}
          {p.status === 'aktiv' ? 'Neues Mandat anfordern' : 'Mandatslink erzeugen'}
        </button>
        <p className="text-xs text-ink-3">
          Über den Link gibt der Kunde seine IBAN ein und erteilt das SEPA-Mandat bei Stripe. Den Link bitte selbst an den Kunden schicken; er ist 24 Stunden gültig.
        </p>
        {link && (
          <div className="flex items-center gap-2">
            <input readOnly value={link} className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-xs" onFocus={e => e.target.select()} />
            <button type="button" onClick={() => navigator.clipboard.writeText(link)} className="p-2 rounded-lg border border-line-2 hover:bg-gray-50" title="Kopieren">
              <Copy size={14} />
            </button>
          </div>
        )}
      </div>

      {msg && <p className="text-sm px-3 py-2 rounded-lg bg-red-50 text-red-700">{msg}</p>}
    </div>
  );
}
