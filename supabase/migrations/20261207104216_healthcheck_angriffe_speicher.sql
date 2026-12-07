-- Kunden-Health-Check: Angriffe und Dateiablage je Prüflauf (für Angriffshinweise und Monatsbericht).
-- Nur neue, leere Spalten: bestehende Läufe und der bisherige Morgenlauf bleiben gültig.
-- Felder und Bedeutung: src/lib/healthcheck.ts.

ALTER TABLE healthcheck_laeufe
  ADD COLUMN IF NOT EXISTS speicher_mb   NUMERIC(10,1),
  ADD COLUMN IF NOT EXISTS angriffe      INTEGER,
  ADD COLUMN IF NOT EXISTS angriffe_30t  INTEGER,
  ADD COLUMN IF NOT EXISTS angriffe_text TEXT;

ALTER TABLE healthcheck_laeufe
  DROP CONSTRAINT IF EXISTS healthcheck_angriffe_nicht_negativ,
  ADD CONSTRAINT healthcheck_angriffe_nicht_negativ
    CHECK (coalesce(angriffe, 0) >= 0 AND coalesce(angriffe_30t, 0) >= 0 AND coalesce(speicher_mb, 0) >= 0);

COMMENT ON COLUMN healthcheck_laeufe.speicher_mb   IS 'Dateiablage in MB (Anwendungen mit eigener Ablage, z. B. Supabase Storage)';
COMMENT ON COLUMN healthcheck_laeufe.angriffe      IS 'Blockierte bzw. abgelehnte Zugriffe am Prüftag (Firewall, abgelehnte Anmeldungen)';
COMMENT ON COLUMN healthcheck_laeufe.angriffe_30t  IS 'Blockierte Angriffe der letzten 30 Tage, wenn die Quelle es liefert (Wordfence)';
COMMENT ON COLUMN healthcheck_laeufe.angriffe_text IS 'Ein Satz zu den Angriffen, kundentauglich';
