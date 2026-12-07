// Kunden-Health-Check – Druckansicht eines Laufs (/health-check/pdf/<id>).
// Kundenfassung im ICP-Briefdesign zum Übermitteln: interne Vermerke
// fallen weg (kundenPunkt), der ganze interne Bericht bleibt draußen.
// Das PDF erzeugt der Browser über „Drucken → Als PDF speichern“.

import {
  AMPEL_LABEL, dbGrenzeMb, kennzahlTon, kundenPunkt, kundenPunkte, zahl, type Ampel,
} from '@/lib/healthcheck';
import { ladeLauf } from '@/app/(dashboard)/health-check/daten';
import DruckLeiste from './DruckLeiste';
import { DRUCK_CSS as CSS } from '../../druckstil';

export const dynamic = 'force-dynamic';

const ZONE = 'Europe/Vienna';

const TITEL: Record<Ampel, string> = {
  gruen: 'alles in Ordnung',
  gelb: 'in Ordnung, mit Hinweisen',
  rot: 'Handlungsbedarf',
};
const AMPEL_TEXT: Record<Ampel, string> = { gruen: 'keine Alarme', gelb: 'Hinweise', rot: 'Alarm' };
const AMPEL_FARBE: Record<Ampel, string> = { gruen: '#2E8B57', gelb: '#D98E04', rot: '#C0392B' };

function langesDatum(iso: string): string {
  const d = new Date(iso);
  const tag = new Intl.DateTimeFormat('de-AT', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  const zeit = new Intl.DateTimeFormat('de-AT', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(d);
  return `${tag}, ${zeit}`;
}

/** JJJJ-MM-TT in Wiener Zeit (en-CA liefert genau dieses Format) */
function isoTag(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

const BEWERTUNG = {
  navy: { text: 'in Ordnung', klasse: 'ok' },
  warn: { text: 'beobachten', klasse: 'warn' },
  crit: { text: 'Handlungsbedarf', klasse: 'crit' },
} as const;

type Ton = keyof typeof BEWERTUNG;

export default async function HealthCheckPdfPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const l = await ladeLauf(id);

  const sekunden = l.seiten_ms_max === null ? null : l.seiten_ms_max / 1000;
  const zusammenfassung = l.zusammenfassung ? kundenPunkt(l.zusammenfassung) : null;

  const abschnitte = [
    { titel: 'Alarme', punkte: kundenPunkte(l.alarme), warn: true },
    { titel: 'Neu seit dem letzten Lauf', punkte: kundenPunkte(l.neu), warn: false },
    { titel: 'Hinweise', punkte: kundenPunkte(l.warnungen), warn: false },
    { titel: 'Bekannt und eingeplant', punkte: kundenPunkte(l.bekannt), warn: false },
  ].filter(a => a.punkte.length > 0);

  // Shop (WordPress/WooCommerce) oder Web-Anwendung: nur der Shop kennt Bestellungen
  const shop = l.wartestellung !== null;
  const grenze = dbGrenzeMb(l.domain);
  const seite = shop ? 'Shop-Seite' : 'Seite';
  const updates = shop ? 'Plugin-Updates' : 'Sicherheitsupdates';

  const zeilen: { bereich: string; wert: string; ton: Ton | null }[] = [
    { bereich: `Langsamste ${seite}`, wert: zahl(sekunden, 's'), ton: l.seiten_ms_max === null ? null : kennzahlTon('seiten_ms_max', l.seiten_ms_max) },
    { bereich: 'Datenbank', wert: l.db_mb === null ? '–' : `${zahl(l.db_mb, 'MB')} (Grenze ${zahl(grenze, 'MB')})`, ton: l.db_mb === null ? null : kennzahlTon('db_mb', l.db_mb, grenze) },
    { bereich: 'SSL-Zertifikat gültig noch', wert: zahl(l.ssl_tage, 'Tage'), ton: l.ssl_tage === null ? null : kennzahlTon('ssl_tage', l.ssl_tage) },
    { bereich: `Offene ${updates}`, wert: zahl(l.plugin_updates), ton: l.plugin_updates === null ? null : kennzahlTon('plugin_updates', l.plugin_updates) },
  ];
  if (shop) {
    zeilen.push({
      bereich: 'Bestellungen in Wartestellung',
      wert: `${zahl(l.wartestellung)}${l.bearbeitung !== null ? ` (${zahl(l.bearbeitung)} in Bearbeitung)` : ''}`,
      ton: l.wartestellung === null ? null : kennzahlTon('wartestellung', l.wartestellung),
    });
  }
  if (l.speicher_mb !== null) zeilen.push({ bereich: 'Dateiablage', wert: zahl(l.speicher_mb, 'MB'), ton: 'navy' });
  if (l.angriffe !== null) {
    zeilen.push({
      bereich: 'Blockierte Zugriffe am Prüftag',
      wert: `${zahl(l.angriffe)}${l.angriffe_30t !== null ? ` (${zahl(l.angriffe_30t)} in den 30 Tagen davor)` : ''}`,
      ton: 'navy',
    });
  }

  const kacheln = [
    { wert: zahl(sekunden, 's'), label: `langsamste ${seite}` },
    { wert: zahl(l.db_mb, 'MB'), label: 'Datenbank' },
    { wert: zahl(l.ssl_tage, 'Tage'), label: 'SSL-Zertifikat gültig' },
    { wert: zahl(l.plugin_updates), label: `offene ${updates}` },
  ];

  return (
    <>
      {/* Der Titel wird beim Speichern als Dateiname vorgeschlagen */}
      <title>{`Healthcheck_${l.firma}_${isoTag(l.datum)}_ICP`}</title>
      <style>{CSS}</style>
      <DruckLeiste />
      <div className="sheet" contentEditable suppressContentEditableWarning spellCheck={false}>
        <div className="letterhead">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icp-lockup-navy.png" alt="ICP Solutions" />
          <div className="sender">
            <b>ICP Solutions · Jörgen Vöhringer</b><br />
            Wienerstraße 103, 2352 Gumpoldskirchen<br />
            +43 664 5149383 · jv@icp-consultants.at
          </div>
        </div>

        <div className="eyebrow">Health-Check · {langesDatum(l.datum)}</div>
        <h1>{l.firma}: {TITEL[l.ampel]}</h1>
        <div className="ampel" style={{ background: AMPEL_FARBE[l.ampel] }}>
          ● {AMPEL_LABEL[l.ampel]} · {AMPEL_TEXT[l.ampel]}
        </div>

        <p>
          {shop
            ? 'Die Website wird jeden Morgen automatisch geprüft: Shop, Bestellungen, Datenbank, Sicherungen, SSL-Zertifikat, Mail-Einstellungen und von der Firewall blockierte Zugriffe. Die Prüfung arbeitet nur lesend und ändert nichts an der Website.'
            : 'Die Anwendung wird jeden Morgen automatisch geprüft: Erreichbarkeit, Anmeldung, Datenbank, Dateiablage, SSL-Zertifikat, Zugriffsregeln, Mail-Zustellung und abgelehnte Zugriffe. Die Prüfung arbeitet nur lesend und ändert nichts an der Anwendung.'}
          {zusammenfassung ? <> {zusammenfassung}</> : null}
        </p>

        <div className="kpi">
          {kacheln.map(k => (
            <div key={k.label}><b>{k.wert}</b><span>{k.label}</span></div>
          ))}
        </div>

        <h2>Kennzahlen</h2>
        <table>
          <thead><tr><th>Bereich</th><th>Wert</th><th>Bewertung</th></tr></thead>
          <tbody>
            {zeilen.map(z => (
              <tr key={z.bereich}>
                <td className="k">{z.bereich}</td>
                <td>{z.wert}</td>
                <td className={z.ton ? BEWERTUNG[z.ton].klasse : 'grau'}>{z.ton ? BEWERTUNG[z.ton].text : 'nicht geprüft'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {abschnitte.map(a => (
          <div key={a.titel} className={a.warn ? 'box warn' : 'box'}>
            <h3>{a.titel}</h3>
            <ul>{a.punkte.map((p, i) => <li key={i}>{p}</li>)}</ul>
          </div>
        ))}

        <p className="small">
          Geprüft durch ICP Solutions. Die Prüfung läuft täglich; Auffälligkeiten melden wir, sobald sie auftreten.
        </p>
        {l.angriffe_text && <p className="small">Angriffe: {l.angriffe_text}</p>}
        <p>{shop ? 'Bei Fragen ruf mich gerne an. Liebe Grüße, Jörgen' : 'Für Rückfragen stehe ich gerne zur Verfügung. Mit freundlichen Grüßen, Jörgen Vöhringer'}</p>
      </div>
    </>
  );
}
