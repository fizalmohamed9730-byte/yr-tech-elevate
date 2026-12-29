-- =============================================================================
-- CASHFREE CERTIFICATE PAYMENT ORDERS AND VERIFIED WEBHOOK EVENTS
-- DATE: 2026-12-26
-- =============================================================================
--   * certificate_payment_orders tracks our server-created Cashfree orders.
--   * certificate_payment_events is the append-only webhook ledger, deduped by
--     dedupe_key. Verified provider retries therefore become idempotent.
--   * Money is integer paise. Orders are always created server-side for the
--     exact payable amount snapshotted on the entitlement.
--   * Default-deny RLS: no client policies, direct grants revoked.
--
-- SAFETY: additive, idempotent, no legacy objects or rows are touched.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.certificate_payment_orders (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entitlement_id      uuid NOT NULL REFERENCES public.certificate_entitlements(id) ON DELETE RESTRICT,
  internship_id       uuid NOT NULL REFERENCES public.internships(id) ON DELETE RESTRICT,
  student_id          uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  merchant_order_id   text NOT NULL,
  cf_order_id         text,
  payment_session_id  text,
  amount_paise        integer NOT NULL CHECK (amount_paise > 0),
  currency            text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status              text NOT NULL DEFAULT 'creating'
                        CHECK (status IN ('creating', 'pending', 'paid', 'failed', 'expired', 'cancelled', 'duplicate_review')),
  provider_status     text,
  failure_code        text,
  failure_reason      text,
  cf_payment_id       text,
  paid_amount_paise   integer CHECK (paid_amount_paise IS NULL OR paid_amount_paise > 0),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz,
  paid_at             timestamptz,
  CONSTRAINT certificate_payment_orders_merchant_order_unique UNIQUE (merchant_order_id),
  CONSTRAINT certificate_payment_orders_cf_order_unique UNIQUE (cf_order_id),
  CONSTRAINT certificate_payment_orders_merchant_order_format
    CHECK (merchant_order_id ~ '^[A-Za-z0-9_-]{3,45}$')
);

CREATE INDEX IF NOT EXISTS idx_certificate_payment_orders_entitlement
  ON public.certificate_payment_orders (entitlement_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_certificate_payment_orders_student
  ON public.certificate_payment_orders (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_certificate_payment_orders_status
  ON public.certificate_payment_orders (status, created_at DESC);

-- At most one open (creating/pending) order per entitlement. paid/failed/
-- expired/cancelled/duplicate_review orders remain as financial history.
CREATE UNIQUE INDEX IF NOT EXISTS certificate_payment_orders_one_open_per_entitlement
  ON public.certificate_payment_orders (entitlement_id)
  WHERE status IN ('creating', 'pending');

CREATE OR REPLACE FUNCTION public.certificate_payment_orders_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.entitlement_id IS DISTINCT FROM OLD.entitlement_id
     OR NEW.internship_id IS DISTINCT FROM OLD.internship_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.merchant_order_id IS DISTINCT FROM OLD.merchant_order_id
     OR NEW.amount_paise IS DISTINCT FROM OLD.amount_paise
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Certificate payment order identity and amount are immutable';
  END IF;

  IF OLD.status = 'paid' AND (
    NEW.status IS DISTINCT FROM OLD.status
    OR NEW.cf_payment_id IS DISTINCT FROM OLD.cf_payment_id
    OR NEW.paid_amount_paise IS DISTINCT FROM OLD.paid_amount_paise
    OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
  ) THEN
    RAISE EXCEPTION 'Paid certificate payment orders are immutable';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS certificate_payment_orders_guard ON public.certificate_payment_orders;
CREATE TRIGGER certificate_payment_orders_guard
  BEFORE UPDATE ON public.certificate_payment_orders
  FOR EACH ROW EXECUTE FUNCTION public.certificate_payment_orders_guard();

CREATE TABLE IF NOT EXISTS public.certificate_payment_events (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dedupe_key           text NOT NULL,
  event_type           text,
  order_id             uuid REFERENCES public.certificate_payment_orders(id) ON DELETE RESTRICT,
  merchant_order_id    text,
  cf_order_id          text,
  cf_payment_id        text,
  payment_status       text,
  amount_paise         integer,
  currency             text,
  outcome              text NOT NULL DEFAULT 'received'
                         CHECK (outcome IN (
                           'received', 'settled', 'already_settled', 'duplicate_payment',
                           'duplicate_event', 'ignored', 'unmatched', 'amount_mismatch',
                           'currency_mismatch', 'order_mismatch', 'invalid_payment', 'conflict'
                         )),
  detail               text,
  payload              jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at          timestamptz NOT NULL DEFAULT now(),
  processed_at         timestamptz,
  CONSTRAINT certificate_payment_events_dedupe_unique UNIQUE (dedupe_key),
  CONSTRAINT certificate_payment_events_dedupe_not_blank CHECK (length(btrim(dedupe_key)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_certificate_payment_events_order
  ON public.certificate_payment_events (order_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_certificate_payment_events_merchant_order
  ON public.certificate_payment_events (merchant_order_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_certificate_payment_events_outcome
  ON public.certificate_payment_events (outcome, received_at DESC);

CREATE OR REPLACE FUNCTION public.certificate_payment_events_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Certificate payment events are append-only and cannot be deleted';
  END IF;

  -- Processing only fills in resolution columns; the captured event facts and
  -- raw payload never change after insert.
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key
     OR NEW.event_type IS DISTINCT FROM OLD.event_type
     OR NEW.merchant_order_id IS DISTINCT FROM OLD.merchant_order_id
     OR NEW.cf_order_id IS DISTINCT FROM OLD.cf_order_id
     OR NEW.cf_payment_id IS DISTINCT FROM OLD.cf_payment_id
     OR NEW.payment_status IS DISTINCT FROM OLD.payment_status
     OR NEW.amount_paise IS DISTINCT FROM OLD.amount_paise
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.payload IS DISTINCT FROM OLD.payload
     OR NEW.received_at IS DISTINCT FROM OLD.received_at THEN
    RAISE EXCEPTION 'Certificate payment event facts are immutable';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS certificate_payment_events_immutable ON public.certificate_payment_events;
CREATE TRIGGER certificate_payment_events_immutable
  BEFORE UPDATE OR DELETE ON public.certificate_payment_events
  FOR EACH ROW EXECUTE FUNCTION public.certificate_payment_events_immutable();

ALTER TABLE public.certificate_payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_payment_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.certificate_payment_orders,
  public.certificate_payment_events
FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      public.certificate_payment_orders,
      public.certificate_payment_events
      TO service_role';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.certificate_payment_orders_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.certificate_payment_events_immutable() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
