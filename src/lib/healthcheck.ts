// Kunden-Health-Check (Welle 10) – Datenmodell, Prüfung eingehender Läufe
// und Auswertung für Übersicht und Verlauf. Die Tabelle healthcheck_laeufe
// füllt der tägliche Morgenlauf über POST /api/healthcheck.

export type Ampel = 'gruen' | 'gelb' | 'rot';
export const AMPELN: readonly Ampel[] = ['gruen', 'gelb', 'rot'];

/** Hoster-Grenze für die Datenbankgröße (hetych.at, Meldung des Hosters vom 24.11.2026) */
export const DB_GRENZE_MB = 1000;

/** Abweichende Grenzen je Domain (Supabase-Gratis-Tarif: 500 MB); alle anderen: DB_GRENZE_MB */
const DB_GRENZEN: Record<string, number> = { 'mgm-gumpoldskirchen.vercel.app': 500 };
export function dbGrenzeMb(domain: string | null | undefined): number {
  return (domain && DB_GRENZEN[domain]) || DB_GRENZE_MB;
}

export type HealthcheckLauf = {
  id: string;
  firma: string;
  domain: string;
  /** Zeitpunkt der Prüfung (ISO, mit Zeitzone) */
  datum: string;
  ampel: Ampel;
  db_mb: number | null;
  seiten_ms_max: number | null;
  ssl_tage: number | null;
  plugin_updates: number | null;
  wartestellung: number | null;
  bearbeitung: number | null;
  as_fehler: number | null;
  /** Dateiablage in MB (Anwendungen mit eigener Ablage, z. B. Supabase Storage) */
  speicher_mb: number | null;
  /** Blockierte bzw. abgelehnte Zugriffe am Prüftag (Firewall, abgelehnte Anmeldungen) */
  angriffe: number | null;
  /** Dasselbe über die letzten 30 Tage, wenn die Quelle es liefert (Wordfence) */
  angriffe_30t: number | null;
  /** Ein Satz zu den Angriffen, kundentauglich */
  angriffe_text: string | null;
  /** Punkte mit " | " getrennt */
  alarme: string | null;
  neu: string | null;
  warnungen: string | null;
  bekannt: string | null;
  zusammenfassung: string | null;
  bericht: string | null;
  created_at: string;
};

export type HealthcheckLaufInsert = Omit<HealthcheckLauf, 'id' | 'created_at'>;

export const ZAHL_FELDER = [
  'db_mb', 'seiten_ms_max', 'ssl_tage', 'plugin_updates', 'wartestellung', 'bearbeitung', 'as_fehler',
  'speicher_mb', 'angriffe', 'angriffe_30t',
] as const;
export const TEXT_FELDER = [
  'alarme', 'neu', 'warnungen', 'bekannt', 'zusammenfassung', 'bericht', 'angriffe_text',
] as const;
const PFLICHT_FELDER = ['firma', 'domain', 'datum', 'ampel'] as const;
const ALLE_FELDER = new Set<string>([...PFLICHT_FELDER, ...ZAHL_FELDER, ...TEXT_FELDER]);

/** Höchstlänge je Textfeld – der Bericht darf ausführlich sein, die Listen nicht endlos */
const MAX_TEXT = 4000;
const MAX_BERICHT = 100_000;

export type Pruefergebnis =
  | { ok: true; lauf: HealthcheckLaufInsert }
  | { ok: false; fehler: string[] };

/**
 * Prüft einen Lauf aus dem Morgenlauf. Unbekannte Felder sind ein Fehler
 * (Tippfehler im Feldnamen sollen nicht still verloren gehen); leere
 * Strings bei Textfeldern werden zu null.
 */
export function pruefeLauf(eingabe: unknown): Pruefergebnis {
  if (!eingabe || typeof eingabe !== 'object' || Array.isArray(eingabe)) {
    return { ok: false, fehler: ['Ein Lauf muss ein JSON-Objekt sein.'] };
  }
  const e = eingabe as Record<string, unknown>;
  const fehler: string[] = [];

  for (const k of Object.keys(e)) {
    if (!ALLE_FELDER.has(k)) fehler.push(`Unbekanntes Feld „${k}“.`);
  }

  const text = (k: string): string | null => {
    const v = e[k];
    if (v === undefined || v === null) return null;
    if (typeof v !== 'string') { fehler.push(`„${k}“ muss Text sein.`); return null; }
    const t = v.trim();
    const max = k === 'bericht' ? MAX_BERICHT : MAX_TEXT;
    if (t.length > max) fehler.push(`„${k}“ ist länger als ${max} Zeichen.`);
    return t === '' ? null : t;
  };

  const firma  = text('firma');
  const domain = text('domain');
  if (!firma)  fehler.push('„firma“ fehlt.');
  if (!domain) fehler.push('„domain“ fehlt.');

  let datum: string | null = null;
  if (typeof e.datum !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(e.datum)) {
    fehler.push('„datum“ fehlt oder ist kein Zeitpunkt (z. B. 2026-11-25T08:00:00+01:00).');
  } else if (!/(Z|[+-]\d{2}:?\d{2})$/.test(e.datum.trim())) {
    // Ohne Zone wäre der Zeitpunkt je nach Server (Vercel = UTC) um eine Stunde verschoben
    fehler.push('„datum“ braucht eine Zeitzone (z. B. +01:00 oder Z).');
  } else if (Number.isNaN(Date.parse(e.datum.trim().replace(' ', 'T')))) {
    fehler.push('„datum“ ist kein gültiger Zeitpunkt.');
  } else {
    datum = new Date(e.datum.trim().replace(' ', 'T')).toISOString();
  }

  const ampel = e.ampel;
  if (typeof ampel !== 'string' || !(AMPELN as readonly string[]).includes(ampel)) {
    fehler.push('„ampel“ muss gruen, gelb oder rot sein.');
  }

  const zahlen = {} as Record<(typeof ZAHL_FELDER)[number], number | null>;
  for (const k of ZAHL_FELDER) {
    const v = e[k];
    if (v === undefined || v === null) { zahlen[k] = null; continue; }
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
      fehler.push(`„${k}“ muss eine Zahl ≥ 0 oder null sein.`);
      zahlen[k] = null;
      continue;
    }
    // Nur die MB-Werte dürfen Nachkommastellen haben (Spalten NUMERIC(10,1)), der Rest ist ganzzahlig
    zahlen[k] = k === 'db_mb' || k === 'speicher_mb' ? Math.round(v * 10) / 10 : Math.round(v);
  }

  const texte = {} as Record<(typeof TEXT_FELDER)[number], string | null>;
  for (const k of TEXT_FELDER) texte[k] = text(k);

  if (fehler.length > 0 || !firma || !domain || !datum) return { ok: false, fehler };
  return { ok: true, lauf: { firma, domain, datum, ampel: ampel as Ampel, ...zahlen, ...texte } };
}

/** Zerlegt eine Punkte-Liste ("a | b | c") in einzelne Punkte */
export function punkte(text: string | null | undefined): string[] {
  if (!text) return [];
  return text.split(' | ').map(p => p.trim()).filter(Boolean);
}

/** Jüngster Lauf je Firma, Firmen alphabetisch */
export function letzteJeFirma(laeufe: Pick<HealthcheckLauf, 'firma' | 'datum'>[]): typeof laeufe {
  const je = new Map<string, (typeof laeufe)[number]>();
  for (const l of laeufe) {
    const bisher = je.get(l.firma);
    if (!bisher || Date.parse(l.datum) > Date.parse(bisher.datum)) je.set(l.firma, l);
  }
  return [...je.values()].sort((a, b) => a.firma.localeCompare(b.firma, 'de'));
}

/** Datenbankgröße je Firma als Zeitreihe (aufsteigend), Läufe ohne db_mb fallen weg */
export function dbSerien(laeufe: Pick<HealthcheckLauf, 'firma' | 'datum' | 'db_mb'>[]): { firma: string; punkte: { t: number; mb: number }[] }[] {
  const je = new Map<string, { t: number; mb: number }[]>();
  for (const l of laeufe) {
    if (l.db_mb === null || l.db_mb === undefined) continue;
    const liste = je.get(l.firma) ?? [];
    liste.push({ t: Date.parse(l.datum), mb: Number(l.db_mb) });
    je.set(l.firma, liste);
  }
  return [...je.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'de'))
    .map(([firma, punkte]) => ({ firma, punkte: punkte.sort((a, b) => a.t - b.t) }));
}

const firmen = (n: number) => (n === 1 ? 'Firma' : 'Firmen');

/**
 * Ein Satz zum Gesamtstand über die jüngsten Läufe, z. B.
 * „Kein Handlungsbedarf. 1 von 1 Firma hat Hinweise.“
 */
export function gesamtSatz(letzte: Pick<HealthcheckLauf, 'ampel'>[]): string {
  const n = letzte.length;
  if (n === 0) return 'Noch keine Prüfläufe eingetragen.';
  const rot  = letzte.filter(l => l.ampel === 'rot').length;
  const gelb = letzte.filter(l => l.ampel === 'gelb').length;
  const teile: string[] = [];
  if (rot > 0) {
    teile.push(`Handlungsbedarf: ${rot} von ${n} ${firmen(n)} ${rot === 1 ? 'hat' : 'haben'} Alarme.`);
  } else {
    teile.push('Kein Handlungsbedarf.');
  }
  if (gelb > 0) teile.push(`${gelb} von ${n} ${firmen(n)} ${gelb === 1 ? 'hat' : 'haben'} Hinweise.`);
  if (rot === 0 && gelb === 0) teile.push(`${n === 1 ? 'Die Firma ist' : `Alle ${n} Firmen sind`} ohne Befund.`);
  return teile.join(' ');
}

export const AMPEL_LABEL: Record<Ampel, string> = { gruen: 'Grün', gelb: 'Gelb', rot: 'Rot' };
export const AMPEL_TON: Record<Ampel, 'good' | 'warn' | 'crit'> = { gruen: 'good', gelb: 'warn', rot: 'crit' };

const ZONE = 'Europe/Vienna';

/** 24.11.2026, 19:05 – immer Wiener Zeit, auch auf dem Server (UTC) */
export function zeitpunkt(iso: string): string {
  return new Intl.DateTimeFormat('de-AT', {
    timeZone: ZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}

export function zahl(v: number | null | undefined, einheit = ''): string {
  if (v === null || v === undefined) return '–';
  return `${new Intl.NumberFormat('de-AT', { maximumFractionDigits: 1 }).format(v)}${einheit ? ` ${einheit}` : ''}`;
}

/** Ton einer Kennzahl für die Kachel: über Schwelle gelb/rot */
export function kennzahlTon(feld: 'db_mb' | 'seiten_ms_max' | 'ssl_tage' | 'plugin_updates' | 'wartestellung', v: number | null, dbGrenze = DB_GRENZE_MB): 'navy' | 'warn' | 'crit' {
  if (v === null) return 'navy';
  switch (feld) {
    case 'db_mb':          return v >= dbGrenze ? 'crit' : v >= dbGrenze * 0.8 ? 'warn' : 'navy';
    case 'seiten_ms_max':  return v >= 5000 ? 'crit' : v >= 2000 ? 'warn' : 'navy';
    case 'ssl_tage':       return v < 7 ? 'crit' : v < 21 ? 'warn' : 'navy';
    case 'plugin_updates': return v > 0 ? 'warn' : 'navy';
    case 'wartestellung':  return v > 0 ? 'warn' : 'navy';
  }
}

/*
 * Kundenfassung für das PDF: Die Punkte des Morgenlaufs sind für ICP
 * geschrieben und enthalten teils interne Vermerke („Nicht selbst
 * einspielen, AH zuständig.“, „Basis.md anpassen“). Sätze mit solchen
 * Vermerken fallen weg; der Rest bleibt wörtlich. Was dann noch nicht
 * passt, korrigiert man in der Druckansicht direkt im Text.
 */
const INTERN = [
  /\bAH\b/,
  /\bBasis\.md\b/i,
  /nicht selbst einspielen/i,
  /\bzuständig\b/i,
  /\bnicht überprüft\b/i,
  /\bnicht angemeldet\b/i,
  /\bnachfragen\b/i,
];

/** Ein Punkt ohne interne Sätze; null, wenn nichts übrig bleibt */
export function kundenPunkt(punkt: string): string | null {
  // Satzgrenze: Punkt nach einem Nicht-Ziffern-Zeichen, Leerzeichen, Großbuchstabe –
  // „am 10.12. kontrolliert“ und „3. Tag“ bleiben ganz
  const saetze = punkt.split(/(?<=[^\d\s][.!?])\s+(?=[A-ZÄÖÜ])/);
  const rest = saetze.filter(s => !INTERN.some(r => r.test(s))).join(' ').trim();
  return rest === '' ? null : rest;
}

export function kundenPunkte(text: string | null | undefined): string[] {
  return punkte(text).map(kundenPunkt).filter((p): p is string => p !== null);
}

/*
 * Monatsbericht je Firma: fasst die Prüfläufe eines Kalendermonats (Wiener
 * Zeit) zusammen. Grundlage sind nur die gespeicherten Läufe – fehlt ein
 * Tag, fehlt er auch hier (pruef_tage < tage_im_monat).
 */

/** JJJJ-MM-TT in Wiener Zeit (en-CA liefert genau dieses Format) */
export function wienerTag(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

export const MONAT_MUSTER = /^\d{4}-(0[1-9]|1[0-2])$/;

/** „Dezember 2026“ aus „2026-12“ */
export function monatsName(monat: string): string {
  const [j, m] = monat.split('-').map(Number);
  return new Intl.DateTimeFormat('de-AT', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(j, m - 1, 15)));
}

/** Nachbarmonat: verschiebeMonat('2027-01', -1) = '2026-12' */
export function verschiebeMonat(monat: string, um: number): string {
  const [j, m] = monat.split('-').map(Number);
  const d = new Date(Date.UTC(j, m - 1 + um, 15));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export type MonatsEreignis = { tag: string; art: 'alarm' | 'neu'; text: string };

export type Monatsauswertung = {
  firma: string;
  domain: string | null;
  monat: string;
  tage_im_monat: number;
  laeufe: number;
  pruef_tage: number;
  /** Tage nach der schlechtesten Ampel des Tages */
  tage_gruen: number;
  tage_gelb: number;
  tage_rot: number;
  erster: HealthcheckLauf | null;
  letzter: HealthcheckLauf | null;
  seiten_ms_max: number | null;
  /** Blockierte bzw. abgelehnte Zugriffe in den 30 Tagen bis angriffe_bis (alle Kunden gleich); null = keine Angaben */
  angriffe: number | null;
  /** '30t' = 30-Tage-Zahl der Quelle (Wordfence), 'summe' = Summe der Tageswerte dieser 30 Tage */
  angriffe_quelle: '30t' | 'summe' | null;
  /** Tag (JJJJ-MM-TT), an dem der 30-Tage-Zeitraum endet */
  angriffe_bis: string | null;
  /** Bei 'summe': an wie vielen der 30 Tage ein Wert vorlag */
  angriffe_tage: number | null;
  angriffe_max_tag: { tag: string; anzahl: number } | null;
  angriffe_text: string | null;
  /** Alarme und Neuigkeiten in zeitlicher Reihenfolge, Kundenfassung, jeder Text nur einmal */
  ereignisse: MonatsEreignis[];
};

const RANG: Record<Ampel, number> = { gruen: 0, gelb: 1, rot: 2 };

export function monatsAuswertung(alle: HealthcheckLauf[], firma: string, monat: string): Monatsauswertung {
  const laeufe = alle
    .filter(l => l.firma === firma && wienerTag(l.datum).startsWith(monat))
    .sort((a, b) => Date.parse(a.datum) - Date.parse(b.datum));
  const [j, m] = monat.split('-').map(Number);
  const tage_im_monat = new Date(Date.UTC(j, m, 0)).getUTCDate();

  const jeTag = new Map<string, HealthcheckLauf[]>();
  for (const l of laeufe) {
    const t = wienerTag(l.datum);
    jeTag.set(t, [...(jeTag.get(t) ?? []), l]);
  }
  let tage_gruen = 0, tage_gelb = 0, tage_rot = 0;
  let angriffe_max_tag: Monatsauswertung['angriffe_max_tag'] = null;
  for (const [tag, ls] of jeTag) {
    const schlecht = Math.max(...ls.map(l => RANG[l.ampel]));
    if (schlecht === 2) tage_rot++; else if (schlecht === 1) tage_gelb++; else tage_gruen++;
    // je Tag zählt der letzte Lauf mit Angabe (ein zweiter Lauf am selben Tag zählt nicht doppelt)
    const a = [...ls].reverse().find(l => l.angriffe !== null)?.angriffe;
    if (a !== undefined && a !== null && (!angriffe_max_tag || a > angriffe_max_tag.anzahl)) {
      angriffe_max_tag = { tag, anzahl: a };
    }
  }

  const letzter = laeufe.at(-1) ?? null;
  // Angriffe: für alle Kunden dieselbe Darstellung, die 30 Tage bis zum letzten Lauf des
  // Monats mit Angabe. Liefert die Quelle selbst eine 30-Tage-Zahl (Wordfence), gilt die;
  // sonst die Summe der Tageswerte dieser 30 Tage (je Tag der letzte Lauf), auch aus dem Vormonat.
  const lauf30 = [...laeufe].reverse().find(l => l.angriffe_30t !== null) ?? null;
  const laufTag = [...laeufe].reverse().find(l => l.angriffe !== null) ?? null;
  let angriffe: number | null = null;
  let angriffe_quelle: Monatsauswertung['angriffe_quelle'] = null;
  let angriffe_bis: string | null = null;
  let angriffe_tage: number | null = null;
  if (lauf30) {
    angriffe = lauf30.angriffe_30t;
    angriffe_quelle = '30t';
    angriffe_bis = wienerTag(lauf30.datum);
  } else if (laufTag) {
    const bis = wienerTag(laufTag.datum);
    const [bj, bm, bt] = bis.split('-').map(Number);
    const von = new Date(Date.UTC(bj, bm - 1, bt - 29)).toISOString().slice(0, 10);
    const tagWert = new Map<string, number>();
    for (const l of alle
      .filter(l => l.firma === firma && l.angriffe !== null)
      .sort((x, y) => Date.parse(x.datum) - Date.parse(y.datum))) {
      const t = wienerTag(l.datum);
      if (t >= von && t <= bis) tagWert.set(t, l.angriffe as number);
    }
    angriffe = [...tagWert.values()].reduce((x, y) => x + y, 0);
    angriffe_quelle = 'summe';
    angriffe_bis = bis;
    angriffe_tage = tagWert.size;
  }

  const gesehen = new Set<string>();
  const ereignisse: MonatsEreignis[] = [];
  for (const l of laeufe) {
    for (const [art, text] of [['alarm', l.alarme], ['neu', l.neu]] as const) {
      for (const p of kundenPunkte(text)) {
        if (gesehen.has(p)) continue;
        gesehen.add(p);
        ereignisse.push({ tag: wienerTag(l.datum), art, text: p });
      }
    }
  }

  const zeiten = laeufe.map(l => l.seiten_ms_max).filter((v): v is number => v !== null);
  return {
    firma, domain: letzter?.domain ?? null, monat, tage_im_monat,
    laeufe: laeufe.length, pruef_tage: jeTag.size, tage_gruen, tage_gelb, tage_rot,
    erster: laeufe[0] ?? null, letzter,
    seiten_ms_max: zeiten.length > 0 ? Math.max(...zeiten) : null,
    angriffe, angriffe_quelle, angriffe_bis, angriffe_tage, angriffe_max_tag,
    angriffe_text: [...laeufe].reverse().find(l => l.angriffe_text)?.angriffe_text ?? null,
    ereignisse,
  };
}

/** Monate (JJJJ-MM, jüngster zuerst), in denen es für die Firma Läufe gibt */
export function monateMitLaeufen(alle: Pick<HealthcheckLauf, 'firma' | 'datum'>[], firma: string): string[] {
  return [...new Set(alle.filter(l => l.firma === firma).map(l => wienerTag(l.datum).slice(0, 7)))].sort().reverse();
}
