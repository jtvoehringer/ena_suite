import { describe, it, expect } from 'vitest';
import {
  MONAT_MUSTER, dbGrenzeMb, dbSerien, gesamtSatz, kennzahlTon, kundenPunkt, kundenPunkte, letzteJeFirma, monateMitLaeufen,
  monatsAuswertung, monatsName, pruefeLauf, punkte, verschiebeMonat, zeitpunkt, type HealthcheckLauf,
} from './healthcheck';

const gueltig = {
  firma: 'hetych.at',
  domain: 'www.hetych.at',
  datum: '2026-11-24T19:05:00+01:00',
  ampel: 'gelb',
  db_mb: 324,
  seiten_ms_max: 1208,
  ssl_tage: 81,
  plugin_updates: 2,
  wartestellung: 0,
  bearbeitung: 4,
  as_fehler: 32,
  neu: 'DMARC-Eintrag mit Leerzeichen | Systemsicherung fehlte',
  zusammenfassung: 'Erstlauf von Hand.',
};

describe('pruefeLauf', () => {
  it('nimmt einen vollständigen Lauf an und rechnet den Zeitpunkt in UTC um', () => {
    const r = pruefeLauf(gueltig);
    expect(r.ok).toBe(true);
    if (!('lauf' in r)) return;
    expect(r.lauf.datum).toBe('2026-11-24T18:05:00.000Z');
    expect(r.lauf.alarme).toBeNull();
    expect(r.lauf.bericht).toBeNull();
    expect(r.lauf.db_mb).toBe(324);
  });

  it('Zahlen dürfen null sein, leere Texte werden null', () => {
    const r = pruefeLauf({ ...gueltig, seiten_ms_max: null, alarme: '  ' });
    expect(r.ok && r.lauf.seiten_ms_max).toBeNull();
    expect(r.ok && r.lauf.alarme).toBeNull();
  });

  it('lehnt fehlende Pflichtfelder, falsche Ampel und unbekannte Felder ab', () => {
    const r = pruefeLauf({ ampel: 'orange', db_groesse: 3 });
    expect(r.ok).toBe(false);
    if (!('fehler' in r)) return;
    expect(r.fehler.join(' ')).toMatch(/Unbekanntes Feld „db_groesse“/);
    expect(r.fehler.join(' ')).toMatch(/„firma“ fehlt/);
    expect(r.fehler.join(' ')).toMatch(/„domain“ fehlt/);
    expect(r.fehler.join(' ')).toMatch(/„datum“ fehlt/);
    expect(r.fehler.join(' ')).toMatch(/gruen, gelb oder rot/);
  });

  it('verlangt eine Zeitzone im Datum', () => {
    const r = pruefeLauf({ ...gueltig, datum: '2026-11-25T08:00:00' });
    expect(r.ok).toBe(false);
  });

  it('lehnt negative Zahlen und Text in Zahlenfeldern ab', () => {
    expect(pruefeLauf({ ...gueltig, ssl_tage: -1 }).ok).toBe(false);
    expect(pruefeLauf({ ...gueltig, db_mb: '324' }).ok).toBe(false);
  });

  it('lehnt Nicht-Objekte ab', () => {
    expect(pruefeLauf(null).ok).toBe(false);
    expect(pruefeLauf([gueltig]).ok).toBe(false);
  });
});

describe('Auswertung', () => {
  it('punkte trennt an " | "', () => {
    expect(punkte('a | b |  c ')).toEqual(['a', 'b', 'c']);
    expect(punkte(null)).toEqual([]);
  });

  it('letzteJeFirma nimmt den jüngsten Lauf', () => {
    const l = letzteJeFirma([
      { firma: 'b', datum: '2026-11-24T08:15:00Z' },
      { firma: 'a', datum: '2026-11-24T08:15:00Z' },
      { firma: 'b', datum: '2026-11-24T18:05:00Z' },
    ]);
    expect(l.map(x => `${x.firma}@${x.datum}`)).toEqual(['a@2026-11-24T08:15:00Z', 'b@2026-11-24T18:05:00Z']);
  });

  it('gesamtSatz', () => {
    expect(gesamtSatz([{ ampel: 'gelb' }])).toBe('Kein Handlungsbedarf. 1 von 1 Firma hat Hinweise.');
    expect(gesamtSatz([{ ampel: 'rot' }, { ampel: 'gelb' }, { ampel: 'gruen' }]))
      .toBe('Handlungsbedarf: 1 von 3 Firmen hat Alarme. 1 von 3 Firmen hat Hinweise.');
    expect(gesamtSatz([{ ampel: 'gruen' }, { ampel: 'gruen' }])).toBe('Kein Handlungsbedarf. Alle 2 Firmen sind ohne Befund.');
    expect(gesamtSatz([])).toBe('Noch keine Prüfläufe eingetragen.');
  });

  it('dbSerien sortiert je Firma aufsteigend und lässt Läufe ohne Messung weg', () => {
    const s = dbSerien([
      { firma: 'hetych.at', datum: '2026-11-24T18:05:00Z', db_mb: 324 },
      { firma: 'hetych.at', datum: '2026-11-24T08:15:00Z', db_mb: 2320 },
      { firma: 'x.at', datum: '2026-11-24T08:15:00Z', db_mb: null },
    ]);
    expect(s).toHaveLength(1);
    expect(s[0].punkte.map(p => p.mb)).toEqual([2320, 324]);
  });

  it('kennzahlTon: Datenbank über der Hoster-Grenze ist rot', () => {
    expect(kennzahlTon('db_mb', 2320)).toBe('crit');
    expect(kennzahlTon('db_mb', 850)).toBe('warn');
    expect(kennzahlTon('db_mb', 324)).toBe('navy');
    expect(kennzahlTon('ssl_tage', 5)).toBe('crit');
  });

  it('zeitpunkt zeigt Wiener Zeit', () => {
    expect(zeitpunkt('2026-11-24T18:05:00Z')).toBe('24.11.2026, 19:05');
  });
});

describe('Kundenfassung', () => {
  it('lässt interne Vermerke weg und behält den Rest', () => {
    expect(kundenPunkt('Plugin-Update Page and Post Restriction 1.6.2 → 1.7.0 offen (seit 29.11.). Nicht selbst einspielen, AH zuständig.'))
      .toBe('Plugin-Update Page and Post Restriction 1.6.2 → 1.7.0 offen (seit 29.11.).');
    expect(kundenPunkt('Bei AH nachfragen und Basis.md anpassen.')).toBeNull();
    expect(kundenPunkt('Sicherungen nicht geprüft (Site Tools nicht angemeldet, 3. Tag)')).toBeNull();
  });

  it('trennt nicht an Datumsangaben', () => {
    expect(kundenPunkt('Updates spielen wir nach dem Umzug am 10.12. kontrolliert ein.'))
      .toBe('Updates spielen wir nach dem Umzug am 10.12. kontrolliert ein.');
  });

  it('kundenPunkte zerlegt und filtert', () => {
    expect(kundenPunkte('Shop-Seite 2,24 s | Theme veraltet, AH zuständig')).toEqual(['Shop-Seite 2,24 s']);
    expect(kundenPunkte(null)).toEqual([]);
  });
});

describe('Angriffe und Dateiablage', () => {
  it('nimmt die neuen Felder an und rundet sie', () => {
    const r = pruefeLauf({ ...gueltig, speicher_mb: 81.94, angriffe: 116.4, angriffe_30t: 4442, angriffe_text: ' Alles abgewehrt. ' });
    expect(r.ok).toBe(true);
    if (!('lauf' in r)) return;
    expect(r.lauf.speicher_mb).toBe(81.9);
    expect(r.lauf.angriffe).toBe(116);
    expect(r.lauf.angriffe_30t).toBe(4442);
    expect(r.lauf.angriffe_text).toBe('Alles abgewehrt.');
  });

  it('lässt die neuen Felder weg, ohne zu klagen', () => {
    const r = pruefeLauf(gueltig);
    if (!('lauf' in r)) throw new Error('ungültig');
    expect(r.lauf.angriffe).toBeNull();
    expect(r.lauf.speicher_mb).toBeNull();
  });

  it('lehnt negative Angriffe ab', () => {
    expect(pruefeLauf({ ...gueltig, angriffe: -1 }).ok).toBe(false);
  });

  it('kennt die Datenbankgrenze je Domain', () => {
    expect(dbGrenzeMb('www.hetych.at')).toBe(1000);
    expect(dbGrenzeMb('mgm-gumpoldskirchen.vercel.app')).toBe(500);
    expect(kennzahlTon('db_mb', 450, 500)).toBe('warn');
    expect(kennzahlTon('db_mb', 450)).toBe('navy');
  });
});

describe('monatsAuswertung', () => {
  const lauf = (datum: string, rest: Partial<HealthcheckLauf> = {}): HealthcheckLauf => ({
    id: datum, firma: 'hetych.at', domain: 'www.hetych.at', datum, ampel: 'gruen',
    db_mb: 323, seiten_ms_max: 1200, ssl_tage: 60, plugin_updates: 2, wartestellung: 0, bearbeitung: 4, as_fehler: 32,
    speicher_mb: null, angriffe: null, angriffe_30t: null, angriffe_text: null,
    alarme: null, neu: null, warnungen: null, bekannt: null, zusammenfassung: null, bericht: null, created_at: datum,
    ...rest,
  });

  const laeufe = [
    lauf('2026-11-30T23:30:00Z', { db_mb: 400 }),                       // 01.12. 00:30 Wiener Zeit
    lauf('2026-12-03T07:10:00Z', { ampel: 'gelb', neu: 'Update offen | Sicherung fehlt. AH zuständig.', angriffe: 100 }),
    lauf('2026-12-03T15:00:00Z', { ampel: 'rot', alarme: 'Seite nicht erreichbar', angriffe: 150, seiten_ms_max: 9000 }),
    lauf('2026-12-04T07:10:00Z', { neu: 'Update offen', angriffe: 50, bekannt: 'Theme veraltet' }),
    lauf('2026-12-31T23:30:00Z'),                                        // schon Jänner
    lauf('2026-12-04T07:10:00Z', { firma: 'andere' }),
  ];

  it('zählt Tage in Wiener Zeit und wertet je Tag die schlechteste Ampel', () => {
    const a = monatsAuswertung(laeufe, 'hetych.at', '2026-12');
    expect(a.laeufe).toBe(4);
    expect(a.pruef_tage).toBe(3);
    expect(a.tage_im_monat).toBe(31);
    expect([a.tage_gruen, a.tage_gelb, a.tage_rot]).toEqual([2, 0, 1]);
    expect(a.erster?.db_mb).toBe(400);
    expect(a.seiten_ms_max).toBe(9000);
  });

  it('summiert Angriffe je Tag nur einmal und nennt den stärksten Tag', () => {
    const a = monatsAuswertung(laeufe, 'hetych.at', '2026-12');
    expect(a.angriffe).toBe(200);
    expect(a.angriffe_quelle).toBe('summe');
    expect(a.angriffe_bis).toBe('2026-12-04');
    expect(a.angriffe_tage).toBe(2);
    expect(a.angriffe_max_tag).toEqual({ tag: '2026-12-03', anzahl: 150 });
  });

  it('summiert ohne Quellzahl die 30 Tage bis zum letzten Lauf, auch aus dem Vormonat', () => {
    const a = monatsAuswertung([
      ...laeufe,
      lauf('2026-11-05T07:00:00Z', { angriffe: 7 }),   // 05.11. = erster Tag der 30 Tage bis 04.12.
      lauf('2026-11-04T07:00:00Z', { angriffe: 1000 }), // 04.11. liegt davor
    ], 'hetych.at', '2026-12');
    expect(a.angriffe).toBe(207);
    expect(a.angriffe_tage).toBe(3);
    expect(a.angriffe_bis).toBe('2026-12-04');
  });

  it('nimmt die 30-Tage-Zahl der Quelle, wenn es sie gibt', () => {
    const a = monatsAuswertung([...laeufe, lauf('2026-12-20T07:00:00Z', { angriffe: 10, angriffe_30t: 4442 })], 'hetych.at', '2026-12');
    expect(a.angriffe).toBe(4442);
    expect(a.angriffe_quelle).toBe('30t');
    expect(a.angriffe_bis).toBe('2026-12-20');
  });

  it('führt Ereignisse einmal, in Kundenfassung und mit Tag', () => {
    const a = monatsAuswertung(laeufe, 'hetych.at', '2026-12');
    expect(a.ereignisse).toEqual([
      { tag: '2026-12-03', art: 'neu', text: 'Update offen' },
      { tag: '2026-12-03', art: 'neu', text: 'Sicherung fehlt.' },
      { tag: '2026-12-03', art: 'alarm', text: 'Seite nicht erreichbar' },
    ]);
  });

  it('liefert einen leeren Monat ohne Fehler', () => {
    const a = monatsAuswertung(laeufe, 'hetych.at', '2026-10');
    expect(a.laeufe).toBe(0);
    expect(a.letzter).toBeNull();
    expect(a.angriffe).toBeNull();
  });

  it('kennt Monatsnamen, Nachbarmonate und Monate mit Läufen', () => {
    expect(monatsName('2027-01')).toBe('Jänner 2027');
    expect(verschiebeMonat('2027-01', -1)).toBe('2026-12');
    expect(verschiebeMonat('2026-12', 1)).toBe('2027-01');
    expect(monateMitLaeufen(laeufe, 'hetych.at')).toEqual(['2027-01', '2026-12']);
    expect(MONAT_MUSTER.test('2026-13')).toBe(false);
  });
});
