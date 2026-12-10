// Kunden-Health-Check – Verlauf (/health-check/verlauf), Welle 10.
// Datenbankgröße je Firma über die Zeit und alle Prüfläufe als Tabelle.

import { ChartLine } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import { Badge, Card, CardHeader, Td, Th, Tr } from '@/components/ui';
import { AMPEL_LABEL, AMPEL_TON, DB_GRENZE_MB, dbGrenzeMb, kennzahlTon, zahl, zeitpunkt } from '@/lib/healthcheck';
import { cn } from '@/lib/utils';
import { ladeLaeufe } from '../daten';
import LadeHinweis from '../LadeHinweis';
import DbVerlaufDiagramm from '../DbVerlaufDiagramm';

export const dynamic = 'force-dynamic';

const TON_KLASSE = { navy: '', warn: 'text-warn font-semibold', crit: 'text-crit font-semibold' } as const;

export default async function HealthCheckVerlaufPage() {
  const laden = await ladeLaeufe();

  return (
    <div className="px-6 py-7 max-w-6xl mx-auto">
      <PageHeader
        title="Health-Check-Verlauf"
        subtitle={`Datenbankgröße je Firma gegen die Hoster-Grenze von ${zahl(DB_GRENZE_MB, 'MB')} und alle Prüfläufe.`}
        icon={ChartLine}
      />

      {'grund' in laden ? <LadeHinweis grund={laden.grund} meldung={laden.meldung} /> : (
        <div className="space-y-5">
          <Card>
            <CardHeader title="Datenbankgröße" />
            <DbVerlaufDiagramm laeufe={laden.laeufe} />
          </Card>

          <Card padded={false}>
            <CardHeader title={`Prüfläufe (${laden.laeufe.length})`} border />
            {laden.laeufe.length === 0 ? (
              <p className="px-5 py-4 text-[13px] text-ink-3">Noch keine Prüfläufe eingetragen.</p>
            ) : (
              <div className="overflow-x-auto">
                {/* Zusammenfassung nimmt die Restbreite und bricht um; die übrigen Spalten bleiben so schmal wie ihr Inhalt. */}
                <table className="w-full text-[13.5px]">
                  <thead>
                    <tr>
                      <Th>Zeitpunkt</Th>
                      <Th className="px-2!">Firma</Th>
                      <Th className="px-2!">Ampel</Th>
                      <Th num className="px-2!">DB</Th>
                      <Th num className="px-2!" title="Langsamste Seite">Max. Seite</Th>
                      <Th num className="px-2!">SSL</Th>
                      <Th num className="px-2!">Updates</Th>
                      <Th num className="px-2!">Angriffe</Th>
                      <Th className="w-full px-2!">Zusammenfassung</Th>
                      <Th><span className="sr-only">PDF</span></Th>
                    </tr>
                  </thead>
                  <tbody>
                    {laden.laeufe.map(l => (
                      <Tr key={l.id}>
                        <Td className="num text-[12.5px] whitespace-nowrap">
                          {/* Datum und Uhrzeit untereinander, damit die Spalte schmal bleibt */}
                          {zeitpunkt(l.datum).split(', ').map((teil, i) => <div key={i}>{teil}</div>)}
                        </Td>
                        <Td className="min-w-[150px] px-2!">
                          <div className="font-medium text-ink">{l.firma}</div>
                          <div className="font-mono text-[11.5px] text-ink-3 [overflow-wrap:anywhere]">{l.domain}</div>
                        </Td>
                        <Td className="px-2!"><Badge tone={AMPEL_TON[l.ampel]}>{AMPEL_LABEL[l.ampel]}</Badge></Td>
                        <Td num className={cn('whitespace-nowrap px-2!', TON_KLASSE[kennzahlTon('db_mb', l.db_mb, dbGrenzeMb(l.domain))])}>{zahl(l.db_mb, 'MB')}</Td>
                        <Td num className={cn('whitespace-nowrap px-2!', TON_KLASSE[kennzahlTon('seiten_ms_max', l.seiten_ms_max)])}>{zahl(l.seiten_ms_max, 'ms')}</Td>
                        <Td num className={cn('whitespace-nowrap px-2!', TON_KLASSE[kennzahlTon('ssl_tage', l.ssl_tage)])}>{zahl(l.ssl_tage, 'T')}</Td>
                        <Td num className="px-2!">{zahl(l.plugin_updates)}</Td>
                        <Td num className="px-2!">{zahl(l.angriffe)}</Td>
                        <Td className="text-ink-2 min-w-[240px] px-2! text-[13px] leading-snug">{l.zusammenfassung ?? '–'}</Td>
                        <Td className="whitespace-nowrap">
                          <a
                            href={`/health-check/pdf/${l.id}`}
                            target="_blank"
                            rel="noopener"
                            className="text-[12.5px] font-medium text-navy hover:underline"
                            title="Kundenfassung dieses Laufs als PDF"
                          >
                            PDF
                          </a>
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
