'use client';

// Auswahl des Zahlungskontos einer Buchung („Bezahlt über“).
// transactions.account_id gibt es seit Migration 016 – erst damit
// erscheint die Buchung in der Kontoabstimmung des Kontos und zählt
// in dessen Saldenlauf.
import Link from 'next/link';

export type KontoOption = { id: string; name: string; type: string; is_active?: boolean };

export const KONTO_ART: Record<string, string> = {
  kontokorrent: 'Girokonto', kreditkarte: 'Kreditkarte', kreditkonto: 'Kreditkonto',
};

export function kontoLabel(k: KontoOption) {
  return `${k.name} (${KONTO_ART[k.type] ?? k.type})${k.is_active === false ? ' – inaktiv' : ''}`;
}

export default function KontoAuswahl({
  id, accounts, value, onChange, typ, hinweis,
}: {
  id: string;
  accounts: KontoOption[];
  value: string;
  onChange: (v: string) => void;
  /** Einnahme → „Eingegangen auf“, Ausgabe → „Bezahlt über“ */
  typ: 'income' | 'expense';
  hinweis?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-ink mb-1">
        {typ === 'income' ? 'Eingegangen auf Konto' : 'Bezahlt über Konto'}
      </label>
      {accounts.length === 0 ? (
        <p className="text-xs text-ink-3 py-2">
          Noch keine Konten angelegt – für die Kontoabstimmung zuerst ein{' '}
          <Link href="/konten/neu" className="text-navy underline underline-offset-2">Konto anlegen</Link>.
        </p>
      ) : (
        <>
          <select id={id} value={value} onChange={e => onChange(e.target.value)}
            className="w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30">
            <option value="">Kein Konto (bar, privat bezahlt …)</option>
            {accounts.map(k => <option key={k.id} value={k.id}>{kontoLabel(k)}</option>)}
          </select>
          <p className="text-xs text-ink-3 mt-1">
            {hinweis ?? 'Die Buchung erscheint in der Kontoabstimmung dieses Kontos und zählt in dessen Saldo.'}
          </p>
        </>
      )}
    </div>
  );
}
