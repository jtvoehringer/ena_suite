import { describe, it, expect } from 'vitest';
import {
  mandatAktiv, sepaHinweis, inCent, einzugVerhindert,
  mandatStatusAusStripe, wienerDatum, kontoauszugText,
} from './einzug';

const kunde = {
  sepa_einzug: true,
  sepa_mandat_status: 'aktiv',
  sepa_mandat_referenz: 'ABC123',
  sepa_iban_last4: '3204',
  stripe_customer_id: 'cus_1',
  stripe_payment_method_id: 'pm_1',
  stripe_mandat_id: 'mandate_1',
};

const rechnung = {
  status: 'open',
  invoice_number: '2026-017',
  total_gross: '180.00',
  transaction_id: null,
  einzug_status: null,
};

describe('mandatAktiv', () => {
  it('braucht Status aktiv und alle Stripe-Kennungen', () => {
    expect(mandatAktiv(kunde)).toBe(true);
    expect(mandatAktiv({ ...kunde, sepa_mandat_status: 'angefragt' })).toBe(false);
    expect(mandatAktiv({ ...kunde, stripe_mandat_id: null })).toBe(false);
    expect(mandatAktiv(null)).toBe(false);
  });
});

describe('sepaHinweis', () => {
  it('nennt Kontoendung und Mandatsreferenz', () => {
    expect(sepaHinweis(kunde)).toBe(
      'Der Rechnungsbetrag wird in den nächsten Tagen per SEPA-Lastschrift von Ihrem Konto mit der Endung 3204 (Mandatsreferenz ABC123) eingezogen. Bitte nicht überweisen.',
    );
  });
  it('fehlt, wenn der Kunde nicht für den Einzug vorgesehen ist', () => {
    expect(sepaHinweis({ ...kunde, sepa_einzug: false })).toBeNull();
  });
  it('fehlt ohne aktives Mandat', () => {
    expect(sepaHinweis({ ...kunde, sepa_mandat_status: 'inaktiv' })).toBeNull();
  });
});

describe('inCent', () => {
  it('rundet kaufmännisch und nimmt Text aus NUMERIC', () => {
    expect(inCent('180.00')).toBe(18000);
    expect(inCent(0.1 + 0.2)).toBe(30);
    expect(inCent(99.995)).toBe(10000);
  });
  it('weist Unsinn ab', () => {
    expect(() => inCent('abc')).toThrow();
  });
});

describe('einzugVerhindert', () => {
  it('erlaubt eine offene Rechnung mit aktivem Mandat', () => {
    expect(einzugVerhindert(rechnung, kunde)).toBeNull();
  });
  it('erlaubt einen neuen Versuch nach einem Fehlschlag', () => {
    expect(einzugVerhindert({ ...rechnung, einzug_status: 'fehlgeschlagen' }, kunde)).toBeNull();
  });
  it('sperrt doppelte und unpassende Einzüge', () => {
    expect(einzugVerhindert({ ...rechnung, einzug_status: 'eingereicht' }, kunde)).toMatch(/läuft bereits/);
    expect(einzugVerhindert({ ...rechnung, einzug_status: 'erfolgreich' }, kunde)).toMatch(/bereits eingezogen/);
    expect(einzugVerhindert({ ...rechnung, einzug_status: 'rueckbuchung' }, kunde)).toMatch(/zurückgebucht/);
    expect(einzugVerhindert({ ...rechnung, status: 'draft' }, kunde)).toMatch(/offene/);
    expect(einzugVerhindert({ ...rechnung, transaction_id: 'tx' }, kunde)).toMatch(/verbucht/);
    expect(einzugVerhindert({ ...rechnung, total_gross: 0 }, kunde)).toMatch(/0 oder negativ/);
    expect(einzugVerhindert(rechnung, { ...kunde, sepa_mandat_status: 'keins' })).toMatch(/kein aktives/);
  });
});

describe('mandatStatusAusStripe', () => {
  it('übersetzt die Stripe-Zustände', () => {
    expect(mandatStatusAusStripe('active')).toBe('aktiv');
    expect(mandatStatusAusStripe('inactive')).toBe('inaktiv');
    expect(mandatStatusAusStripe('pending')).toBe('angefragt');
    expect(mandatStatusAusStripe(undefined)).toBe('keins');
  });
});

describe('wienerDatum', () => {
  it('nimmt den Wiener Kalendertag, nicht UTC', () => {
    // 31.12.2026 23:30 UTC = 1.1.2027 00:30 in Wien
    expect(wienerDatum(Date.UTC(2026, 11, 31, 23, 30) / 1000)).toBe('2027-01-01');
    // Sommerzeit: 30.6.2026 22:30 UTC = 1.7. 00:30
    expect(wienerDatum(Date.UTC(2026, 5, 30, 22, 30) / 1000)).toBe('2026-07-01');
  });
});

describe('kontoauszugText', () => {
  it('enthält die Rechnungsnummer und bleibt unter 22 Zeichen', () => {
    expect(kontoauszugText('2026-017')).toBe('RE 2026-017');
    expect(kontoauszugText('"<X>"*1234567890123456789').length).toBeLessThanOrEqual(22);
    expect(kontoauszugText('A"B')).toBe('RE AB');
  });
});
