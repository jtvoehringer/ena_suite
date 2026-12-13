'use client';

// Stand des SEPA-Einzugs einer Rechnung und Knopf zum Einziehen.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Landmark, Loader2 } from 'lucide-react';
import { EINZUG_STATUS_TEXT } from '@/lib/stripe/einzug';
import type { EinzugStatus } from '@/lib/supabase/database.types';

type Props = {
  invoiceId: string;
  einzugStatus: EinzugStatus | null;
  einzugAm: string | null;
  einzugFehler: string | null;
  gebuehr: number | null;
  /** null = darf eingezogen werden, sonst der Grund */
  verhindert: string | null;
};

export default function SepaEinzugCard(p: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg]   = useState('');

  async function einziehen() {
    setBusy(true); setMsg('');
    try {
      const res = await fetch(`/api/rechnungen/${p.invoiceId}/einziehen`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Fehler bei Stripe');
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Fehler bei Stripe');
    }
    setBusy(false);
  }

  const farbe = p.einzugStatus === 'erfolgreich' ? 'bg-green-50 text-green-700'
    : p.einzugStatus === 'eingereicht' ? 'bg-amber-50 text-amber-700'
    : p.einzugStatus ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-ink-2';

  return (
    <div className="card p-5 space-y-3">
      <h2 className="text-[15px] font-semibold text-navy flex items-center gap-2">
        <Landmark size={16} strokeWidth={1.75} />
        SEPA-Einzug (Stripe)
      </h2>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${farbe}`}>
          {p.einzugStatus ? EINZUG_STATUS_TEXT[p.einzugStatus] : 'Nicht eingezogen'}
        </span>
        {p.einzugAm && <span className="text-ink-2">am {new Date(p.einzugAm).toLocaleDateString('de-AT')}</span>}
        {p.gebuehr != null && <span className="text-ink-3">Stripe-Gebühr {p.gebuehr.toFixed(2).replace('.', ',')} €</span>}
      </div>
      {p.einzugFehler && <p className="text-sm px-3 py-2 rounded-lg bg-red-50 text-red-700">{p.einzugFehler}</p>}
      {p.verhindert === null ? (
        <button
          type="button" onClick={einziehen} disabled={busy}
          className="inline-flex items-center gap-2 bg-navy hover:bg-navy-2 text-white text-sm font-semibold px-4 py-2 rounded-xl disabled:opacity-50"
        >
          {busy && <Loader2 size={15} className="animate-spin" />}
          {p.einzugStatus === 'fehlgeschlagen' ? 'Erneut einziehen' : 'Jetzt per SEPA einziehen'}
        </button>
      ) : (
        !p.einzugStatus && <p className="text-xs text-ink-3">{p.verhindert}</p>
      )}
      {msg && <p className="text-sm px-3 py-2 rounded-lg bg-red-50 text-red-700">{msg}</p>}
    </div>
  );
}
