-- ============================================================
-- Stripe: SEPA-Lastschrift für Rechnungen der Suite
--
-- NOCH NICHT EINGESPIELT. Nach Freigabe per Supabase-MCP
-- apply_migration mit dem Namen "stripe_sepa_einzug" einspielen,
-- danach die von list_migrations gemeldete Version übernehmen und
-- diese Datei als supabase/migrations/<version>_stripe_sepa_einzug.sql
-- ablegen (siehe CLAUDE.md). Den Ordner supabase/pending/ dann löschen.
--
-- Grundsatz: Die Suite schreibt die Rechnung (eigener Nummernkreis,
-- Dauerauftrag). Stripe holt nur Mandat und Betrag. Die Zahlung wird
-- über den Webhook auf ein eigenes Konto "Stripe" gebucht; die
-- Auszahlung an die Bank ist eine Umbuchung Stripe → Girokonto.
-- ============================================================

-- 1. Konto-Art für Zahlungsdienstleister (Stripe-Guthaben)
ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_type_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_type_check
  CHECK (type IN ('kontokorrent','kreditkarte','kreditkonto','zahlungsdienst'));

-- 2. Herkunft einer Buchung: auch "stripe"
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_import_source_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_import_source_check
  CHECK (import_source IN ('manual','camt053','csv','stripe'));

-- 3. Kunde: SEPA-Mandat bei Stripe
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS sepa_einzug              BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS stripe_customer_id       TEXT,
  ADD COLUMN IF NOT EXISTS stripe_payment_method_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_mandat_id         TEXT,
  ADD COLUMN IF NOT EXISTS sepa_mandat_status       TEXT NOT NULL DEFAULT 'keins'
    CHECK (sepa_mandat_status IN ('keins','angefragt','aktiv','inaktiv')),
  ADD COLUMN IF NOT EXISTS sepa_mandat_referenz     TEXT,
  ADD COLUMN IF NOT EXISTS sepa_iban_last4          TEXT,
  ADD COLUMN IF NOT EXISTS sepa_mandat_seit         TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS customers_stripe_customer_uq
  ON customers (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

COMMENT ON COLUMN customers.sepa_einzug IS
  'Rechnungen dieses Kunden aus Daueraufträgen werden automatisch versendet und per Stripe-SEPA eingezogen, sobald das Mandat aktiv ist.';

-- 4. Rechnung: Stand des Einzugs
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT,
  ADD COLUMN IF NOT EXISTS einzug_status TEXT
    CHECK (einzug_status IN ('eingereicht','erfolgreich','fehlgeschlagen','rueckbuchung')),
  ADD COLUMN IF NOT EXISTS einzug_am     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS einzug_fehler TEXT,
  ADD COLUMN IF NOT EXISTS stripe_gebuehr NUMERIC(12,2);

CREATE UNIQUE INDEX IF NOT EXISTS invoices_stripe_pi_uq
  ON invoices (stripe_payment_intent_id) WHERE stripe_payment_intent_id IS NOT NULL;

-- 5. Einstellungen je Mandant
CREATE TABLE IF NOT EXISTS stripe_einstellungen (
  client_id              UUID PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  stripe_konto_id        UUID REFERENCES accounts(id) ON DELETE SET NULL,
  auszahlung_konto_id    UUID REFERENCES accounts(id) ON DELETE SET NULL,
  einnahmen_kategorie_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE stripe_einstellungen IS
  'Stripe-SEPA je Mandant: Verrechnungskonto für das Stripe-Guthaben, Zielkonto der Auszahlungen, Einnahmen-Kategorie, falls die Rechnung aus keinem Dauerauftrag stammt.';

ALTER TABLE stripe_einstellungen ENABLE ROW LEVEL SECURITY;
CREATE POLICY stripe_einstellungen_select ON stripe_einstellungen
  FOR SELECT TO authenticated USING (client_id IN (SELECT get_my_client_ids()));
CREATE POLICY stripe_einstellungen_insert ON stripe_einstellungen
  FOR INSERT TO authenticated WITH CHECK (client_id IN (SELECT get_my_client_ids()));
CREATE POLICY stripe_einstellungen_update ON stripe_einstellungen
  FOR UPDATE TO authenticated USING (client_id IN (SELECT get_my_client_ids()))
  WITH CHECK (client_id IN (SELECT get_my_client_ids()));
GRANT SELECT, INSERT, UPDATE ON stripe_einstellungen TO authenticated;

-- 6. Eingegangene Webhook-Ereignisse (Doppelverarbeitung verhindern)
CREATE TABLE IF NOT EXISTS stripe_events (
  id           TEXT PRIMARY KEY,
  type         TEXT NOT NULL,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  fehler       TEXT
);
ALTER TABLE stripe_events ENABLE ROW LEVEL SECURITY;
-- keine Policies: nur der Service-Role-Schlüssel (Webhook) schreibt hier
REVOKE ALL ON stripe_events FROM anon, authenticated;

-- 7. Zahlungseingang aus Stripe verbuchen
--    Wie rechnung_bezahlt_buchen, aber ohne Benutzer (Webhook):
--    nur für service_role ausführbar.
CREATE OR REPLACE FUNCTION stripe_zahlung_buchen(
  p_invoice_id  UUID,
  p_paid_date   DATE,
  p_category_id UUID,
  p_account_id  UUID,
  p_stripe_ref  TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_inv        invoices%ROWTYPE;
  v_kundenname TEXT;
  v_first_tx   UUID := NULL;
  v_tx         UUID;
  r            RECORD;
BEGIN
  SELECT * INTO v_inv FROM invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rechnung nicht gefunden.';
  END IF;
  IF v_inv.status IN ('cancelled','draft') THEN
    RAISE EXCEPTION 'Rechnung % hat den Status % und kann nicht als bezahlt gebucht werden.', v_inv.invoice_number, v_inv.status;
  END IF;
  -- Schon verbucht (z. B. Webhook doppelt zugestellt): nichts tun
  IF v_inv.transaction_id IS NOT NULL THEN
    RETURN v_inv.transaction_id;
  END IF;
  IF p_category_id IS NULL THEN
    RAISE EXCEPTION 'Keine Einnahmen-Kategorie für die Stripe-Zahlung festgelegt.';
  END IF;
  IF p_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM accounts WHERE id = p_account_id AND client_id = v_inv.client_id
  ) THEN
    RAISE EXCEPTION 'Das Stripe-Konto gehört nicht zu diesem Mandanten.';
  END IF;

  SELECT c.name INTO v_kundenname FROM customers c WHERE c.id = v_inv.customer_id;

  FOR r IN
    SELECT (it->>'vat_rate')::INT                       AS vat_rate,
           ROUND(SUM((it->>'amount_net')::NUMERIC), 2)  AS netto,
           ROUND(SUM((it->>'amount_vat')::NUMERIC), 2)  AS ust
    FROM jsonb_array_elements(v_inv.items) AS it
    GROUP BY (it->>'vat_rate')::INT
    HAVING ROUND(SUM((it->>'amount_net')::NUMERIC), 2) <> 0
        OR ROUND(SUM((it->>'amount_vat')::NUMERIC), 2) <> 0
    ORDER BY 1
  LOOP
    INSERT INTO transactions (
      client_id, category_id, type, amount_net, vat_rate, vat_amount,
      booking_date, description, import_source, bank_ref, account_id
    ) VALUES (
      v_inv.client_id, p_category_id, 'income', r.netto, r.vat_rate, r.ust,
      p_paid_date,
      'SEPA-Einzug (Stripe) ' || COALESCE(v_inv.invoice_number, '(ohne Nummer)')
        || COALESCE(' – ' || v_kundenname, ''),
      'stripe',
      p_stripe_ref || ':' || r.vat_rate,
      p_account_id
    )
    RETURNING id INTO v_tx;
    IF v_first_tx IS NULL THEN
      v_first_tx := v_tx;
    END IF;
  END LOOP;

  IF v_first_tx IS NULL THEN
    RAISE EXCEPTION 'Die Rechnung enthält keine verbuchbaren Positionen.';
  END IF;

  UPDATE invoices
     SET status = 'paid', paid_date = p_paid_date, transaction_id = v_first_tx
   WHERE id = p_invoice_id;

  RETURN v_first_tx;
END;
$$;

REVOKE ALL ON FUNCTION stripe_zahlung_buchen(UUID, DATE, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION stripe_zahlung_buchen(UUID, DATE, UUID, UUID, TEXT) TO service_role;
