// Kunden-Health-Check – Monatsbericht je Firma (/health-check/monat/<firma>/<JJJJ-MM>).
// Kundenfassung im ICP-Briefdesign: fasst die Prüfläufe des Monats zusammen
// (Prüftage, Kennzahlen Anfang → Ende, blockierte Zugriffe, Ereignisse).
// Der Text lässt sich vor dem Speichern direkt anpassen; das PDF erzeugt der
// Browser über „Drucken → Als PDF speichern“.

import { notFound } from 'next/navigation';
import {
  MONAT_MUSTER, dbGrenzeMb, kennzahlTon, kundenPunkte, monateMitLaeufen, monatsAuswertung, monatsName,
  verschiebeMonat, zahl, type HealthcheckLauf,
} from '@/lib/healthcheck';
import { ladeLaeufe } from '@/app/(dashboard)/health-check/daten';
import DruckLeiste from '../../../pdf/[id]/DruckLeiste';
import { DRUCK_CSS } from '../../../druckstil';

export const dynamic = 'force-dynamic';

/** 07.12. aus 2026-12-07 */
const kurzTag = (tag: string) => `${tag.slice(8, 10)}.${tag.slice(5, 7)}.`;

const BEWERTUNG = {
  navy: { text: 'in Ordnung', klasse: 'ok' },
  warn: { text: 'beobachten', klasse: 'warn' },
  crit: { text: 'Handlungsbedarf', klasse: 'crit' },
} as const;

/** „324 MB → 323 MB“ bzw. nur ein Wert, wenn sich nichts geändert hat */
function verlauf(a: number | null | undefined, b: number | null | undefined, einheit = ''): string {
  if (b === null || b === undefined) return '–';
  if (a === null || a === undefined || a === b) return zahl(b, einheit);
  return `${zahl(a, einheit)} → ${zahl(b, einheit)}`;
}

export default async function HealthCheckMonatPage({ params }: { params: Promise<{ firma: string; monat: string }> }) {
  const p = await params;
  const firma = decodeURIComponent(p.firma);
  const monat = p.monat;
  if (!MONAT_MUSTER.test(monat)) notFound();

  const laden = await ladeLaeufe();
  if (!('laeufe' in laden)) throw new Error(laden.meldung);
  const alle = laden.laeufe as HealthcheckLauf[];
  if (!alle.some(l => l.firma === firma)) notFound();

  const a = monatsAuswertung(alle, firma, monat);
  const monate = monateMitLaeufen(alle, firma);
  const pfad = (m: string) => `/health-check/monat/${encodeURIComponent(firma)}/${m}`;
  const e = a.erster, l = a.letzter;
  const shop = l ? l.wartestellung !== null : false;
  const sache = shop ? 'Website' : 'Anwendung';
  const grenze = dbGrenzeMb(a.domain);

  const titel =
    a.laeufe === 0 ? 'keine Prüfläufe'
    : a.tage_rot > 0 ? 'Betrieb mit Störungen'
    : a.tage_gelb > 0 ? 'stabiler Betrieb, mit Hinweisen'
    : 'stabiler Betrieb';

  const zeilen: { bereich: string; wert: string; ton: keyof typeof BEWERTUNG | null }[] = l ? [
    { bereich: 'Langsamste Seite im Monat', wert: zahl(a.seiten_ms_max === null ? null : a.seiten_ms_max / 1000, 's'), ton: a.seiten_ms_max === null ? null : kennzahlTon('seiten_ms_max', a.seiten_ms_max) },
    { bereich: 'Datenbank (Monatsanfang → Monatsende)', wert: l.db_mb === null ? '–' : `${verlauf(e?.db_mb, l.db_mb, 'MB')} (Grenze ${zahl(grenze, 'MB')})`, ton: l.db_mb === null ? null : kennzahlTon('db_mb', l.db_mb, grenze) },
    ...(l.speicher_mb !== null ? [{ bereich: 'Dateiablage (Monatsanfang → Monatsende)', wert: verlauf(e?.speicher_mb, l.speicher_mb, 'MB'), ton: 'navy' as const }] : []),
    { bereich: 'SSL-Zertifikat gültig noch', wert: zahl(l.ssl_tage, 'Tage'), ton: l.ssl_tage === null ? null : kennzahlTon('ssl_tage', l.ssl_tage) },
    { bereich: `Offene ${shop ? 'Plugin-Updates' : 'Sicherheitsupdates'} (Monatsanfang → Monatsende)`, wert: verlauf(e?.plugin_updates, l.plugin_updates), ton: l.plugin_updates === null ? null : kennzahlTon('plugin_updates', l.plugin_updates) },
    ...(shop ? [{ bereich: 'Bestellungen in Wartestellung (Monatsende)', wert: zahl(l.wartestellung), ton: l.wartestellung === null ? null : kennzahlTon('wartestellung', l.wartestellung) }] : []),
  ] : [];

  const kacheln = [
    { wert: `${a.pruef_tage} von ${a.tage_im_monat}`, label: 'Tage geprüft' },
    { wert: zahl(a.tage_gruen + a.tage_gelb), label: 'Tage ohne Alarm' },
    { wert: zahl(a.tage_rot), label: 'Tage mit Alarm' },
    {
      wert: zahl(a.angriffe),
      label: a.angriffe_quelle === '30t' && a.angriffe_bis
        ? `Zugriffe blockiert (30 Tage bis ${kurzTag(a.angriffe_bis)})`
        : a.angriffe_quelle === 'summe'
          ? `Zugriffe blockiert (${a.pruef_tage} ${a.pruef_tage === 1 ? 'Prüftag' : 'Prüftage'})`
          : 'Zugriffe blockiert',
    },
  ];

  const alarme = a.ereignisse.filter(x => x.art === 'alarm');
  const neues = a.ereignisse.filter(x => x.art === 'neu');
  const bekannt = l ? kundenPunkte(l.bekannt) : [];

  return (
    <>
      {/* Der Titel wird beim Speichern als Dateiname vorgeschlagen */}
      <title>{`Monatsbericht_${firma}_${monat}_ICP`}</title>
      <style>{DRUCK_CSS}</style>
      <style>{`.monate{ width:210mm; margin:0 auto 4mm; font-family:var(--font-space-grotesk),sans-serif; font-size:12px; color:#6C7C90; display:flex; gap:10px; flex-wrap:wrap; }
        .monate a{ color:#14355C; font-weight:600; text-decoration:none; } .monate a:hover{ text-decoration:underline; } .monate b{ color:#1F2A37; }`}</style>
      <DruckLeiste />
      <div className="no-print monate">
        <a href={pfad(verschiebeMonat(monat, -1))}>← {monatsName(verschiebeMonat(monat, -1))}</a>
        <b>{monatsName(monat)}</b>
        <a href={pfad(verschiebeMonat(monat, 1))}>{monatsName(verschiebeMonat(monat, 1))} →</a>
        {monate.length > 0 && <span>· Läufe vorhanden für: {monate.map(m => monatsName(m)).join(', ')}</span>}
      </div>

      <div className="sheet" contentEditable suppressContentEditableWarning spellCheck={false}>
        <div className="letterhead">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icp-lockup-navy.png" alt="ICP Solutions" />
          <div className="sender">
            <b>ICP Solutions · Jörgen Vöhringer</b><br />
            Wienerstraße 103, 2352 Gumpoldskirchen<br />
            +43 664 5149383 · jv@icp-consultants.at<br />
            IC&amp;P Consultants e.U. · FN 415469i · UID ATU68587567
          </div>
        </div>

        <div className="eyebrow">Monatsbericht · {monatsName(monat)}</div>
        <h1>{firma}: {titel}</h1>

        {a.laeufe === 0 ? (
          <p>Für {monatsName(monat)} sind keine Prüfläufe eingetragen.</p>
        ) : (
          <>
            <p>
              Die {sache}{a.domain ? ` ${a.domain}` : ''} wurde im {monatsName(monat)} an {a.pruef_tage} von {a.tage_im_monat} Tagen
              automatisch geprüft ({a.laeufe} {a.laeufe === 1 ? 'Prüflauf' : 'Prüfläufe'}). An {a.tage_gruen} {a.tage_gruen === 1 ? 'Tag' : 'Tagen'} gab es keinen Befund,
              an {a.tage_gelb} {a.tage_gelb === 1 ? 'Tag' : 'Tagen'} Hinweise und an {a.tage_rot} {a.tage_rot === 1 ? 'Tag' : 'Tagen'} einen Alarm.
              Die Prüfung arbeitet nur lesend und ändert nichts an der {sache}.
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

            <h2>Sicherheit und Angriffe</h2>
            {a.angriffe === null ? (
              <p>Für diesen Monat liegen noch keine Zahlen zu Angriffen vor.</p>
            ) : (
              <p>
                {a.angriffe_quelle === '30t'
                  ? <>In den 30 Tagen bis {a.angriffe_bis ? `zum ${kurzTag(a.angriffe_bis)}` : 'zum letzten Prüflauf'} hat die Firewall {zahl(a.angriffe)} Zugriffe blockiert. Der Zeitraum kann in den Vormonat reichen; gezählt werden einzelne Anfragen, ein automatisierter Suchlauf ergibt oft Dutzende davon.</>
                  : <>An {a.pruef_tage === 1 ? 'dem einen Prüftag' : `den ${a.pruef_tage} Prüftagen`} wurden zusammen {zahl(a.angriffe)} abgelehnte oder blockierte Zugriffe gezählt, darunter auch vertippte Anmeldecodes und abgelaufene Links.</>}
                {a.angriffe_max_tag && a.angriffe_max_tag.anzahl > 0
                  ? <> Der stärkste Tag war der {kurzTag(a.angriffe_max_tag.tag)} mit {zahl(a.angriffe_max_tag.anzahl)}.</>
                  : null}
                {' '}Der Großteil sind automatisierte Abtastversuche, wie sie jede öffentlich erreichbare {sache} laufend treffen.
                {alarme.length === 0 ? ' Ein erfolgreicher Angriff oder ein unbefugter Zugriff wurde nicht festgestellt.' : ''}
                {a.angriffe_text ? <> Stand letzter Prüflauf: {a.angriffe_text}</> : null}
              </p>
            )}

            {alarme.length > 0 && (
              <div className="box warn">
                <h3>Alarme im Monat</h3>
                <ul>{alarme.map((x, i) => <li key={i}>{kurzTag(x.tag)} {x.text}</li>)}</ul>
              </div>
            )}

            {neues.length > 0 && (
              <div className="box">
                <h3>Ereignisse und Änderungen</h3>
                <ul>{neues.map((x, i) => <li key={i}>{kurzTag(x.tag)} {x.text}</li>)}</ul>
              </div>
            )}

            {bekannt.length > 0 && (
              <div className="box">
                <h3>Bekannt und eingeplant</h3>
                <ul>{bekannt.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
            )}

            <h2>Empfehlungen</h2>
            <p>Keine über die eingeplanten Punkte hinaus.</p>
          </>
        )}

        <p className="small">
          Grundlage sind die täglichen Prüfläufe von ICP Solutions. Tage ohne Prüflauf sind in diesem Bericht nicht bewertet.
        </p>
        <p>Für Rückfragen stehe ich gerne zur Verfügung. Jörgen Vöhringer, ICP Solutions</p>
      </div>
    </>
  );
}
