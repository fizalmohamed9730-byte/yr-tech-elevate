-- =============================================================================
-- CERTIFICATE PRICING, COHORTS, COUPONS AND ENTITLEMENTS
-- DATE: 2026-12-26
-- =============================================================================
-- BUSINESS RULES
--   * Registration and internship participation are always free.
--   * The certificate fee is INR 99 only for students who register between
--     2027-01-01 and 2027-12-31 (Asia/Kolkata calendar dates). Every other
--     registration cohort is free.
--   * A valid admin-issued coupon waives 100% of the INR 99 certificate fee.
--     A redeemed coupon becomes an immutable entitlement snapshot: later
--     expiry, disabling, deletion attempts or exhaustion never revoke it.
--   * Students can never write pricing, entitlement, coupon or payment tables
--     directly. All financial tables are default-deny (RLS enabled, no client
--     policies, direct grants revoked). Access is only through audited,
--     SECURITY DEFINER RPCs added in later migrations.
--
-- SAFETY
--   * Additive only. No existing rows, legacy payment rows or columns are
--     deleted or rewritten.
--   * Idempotent: safe to re-run (CREATE IF NOT EXISTS / OR REPLACE / seed
--     ON CONFLICT DO NOTHING / trigger recreation).
--   * Legacy certificate_payments / app_settings / certificate_flow_version
--     objects are intentionally NOT referenced or reused by this flow.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Cohort derivation (single source of truth, server clock only)
--    Asia/Kolkata is used because the published dates are Indian calendar
--    dates. Timestamps are stored as timestamptz in UTC and converted here.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_cohort_for_registration(
  p_registered_at timestamptz
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_registered_at IS NOT NULL
     AND (p_registered_at AT TIME ZONE 'Asia/Kolkata')
           >= TIMESTAMP '2027-01-01 00:00:00'
     AND (p_registered_at AT TIME ZONE 'Asia/Kolkata')
           <  TIMESTAMP '2028-01-01 00:00:00'
    THEN '2027'
    ELSE 'legacy'
  END;
$$;

REVOKE ALL ON FUNCTION public.certificate_cohort_for_registration(timestamptz)
  FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Pricing policies (money is always integer paise)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.certificate_pricing_policies (
  id            text PRIMARY KEY,
  amount_paise  integer NOT NULL CHECK (amount_paise >= 0),
  currency      text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  description   text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.certificate_pricing_policies (id, amount_paise, currency, description)
VALUES
  ('legacy_free_v1', 0, 'INR', 'Free certificate entitlement for registrations outside the 2027 paid cohort.'),
  ('paid_99_v1', 9900, 'INR', 'INR 99 certificate fee for students registering between 2027-01-01 and 2027-12-31 (Asia/Kolkata).')
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. Cohorts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.certificate_cohorts (
  code              text PRIMARY KEY CHECK (code IN ('legacy', '2027')),
  pricing_policy_id text NOT NULL REFERENCES public.certificate_pricing_policies(id) ON DELETE RESTRICT,
  description       text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.certificate_cohorts (code, pricing_policy_id, description)
VALUES
  ('legacy', 'legacy_free_v1', 'Registrations before 2027-01-01 or after 2027-12-31 (Asia/Kolkata): free certificate.'),
  ('2027',   'paid_99_v1',     'Registrations from 2027-01-01 through 2027-12-31 (Asia/Kolkata): INR 99 certificate fee unless waived by coupon.')
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Internships: server-managed cohort column
--    The authoritative original internship registration timestamp is
--    public.internships.created_at (the one-per-student enrollment row's
--    server-set creation time). public.profiles.created_at is account/profile
--    creation time and is never used for cohort classification. Existing rows
--    are classified once BEFORE the immutable trigger is installed. In the
--    normal rollout (before 2027) every existing row is 'legacy' and therefore
--    stays free. The trigger below always derives the cohort server-side on
--    INSERT from NEW.created_at and makes both created_at and the stored cohort
--    immutable on UPDATE.
-- -----------------------------------------------------------------------------
ALTER TABLE public.internships
  ADD COLUMN IF NOT EXISTS certificate_cohort text NOT NULL DEFAULT 'legacy';

DO $$
BEGIN
  -- Classify pre-existing rows once, before the immutability trigger is
  -- installed. On a re-run the trigger already exists and every row was
  -- classified on first run, so the backfill is skipped.
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'certificate_set_internship_cohort'
      AND tgrelid = 'public.internships'::regclass
  ) THEN
    UPDATE public.internships i
      SET certificate_cohort = public.certificate_cohort_for_registration(i.created_at)
      WHERE i.certificate_cohort IS DISTINCT FROM public.certificate_cohort_for_registration(
        i.created_at
      );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'internships_certificate_cohort_check'
      AND conrelid = 'public.internships'::regclass
  ) THEN
    ALTER TABLE public.internships
      ADD CONSTRAINT internships_certificate_cohort_check
      CHECK (certificate_cohort IN ('legacy', '2027'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'internships_certificate_cohort_fkey'
      AND conrelid = 'public.internships'::regclass
  ) THEN
    ALTER TABLE public.internships
      ADD CONSTRAINT internships_certificate_cohort_fkey
      FOREIGN KEY (certificate_cohort) REFERENCES public.certificate_cohorts(code) ON DELETE RESTRICT;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 5. Coupons
--    A coupon is always a 100% certificate-fee waiver. Usage is tracked in
--    certificate_coupon_redemptions; redemption_count is a denormalized counter
--    maintained only by the redemption RPC. Lowering max_redemptions below the
--    current count is allowed and simply prevents further redemptions.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.certificate_coupons (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             text NOT NULL,
  description      text,
  waiver_percent   integer NOT NULL DEFAULT 100 CHECK (waiver_percent = 100),
  max_redemptions  integer NOT NULL DEFAULT 1 CHECK (max_redemptions >= 1),
  redemption_count integer NOT NULL DEFAULT 0 CHECK (redemption_count >= 0),
  valid_from       timestamptz NOT NULL DEFAULT now(),
  -- Expiry is optional. NULL means the coupon has no expiry window; when set,
  -- it must be after valid_from. Both create/update RPCs enforce this.
  expires_at       timestamptz,
  disabled         boolean NOT NULL DEFAULT false,
  disabled_at      timestamptz,
  created_by       uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT certificate_coupons_code_unique UNIQUE (code),
  CONSTRAINT certificate_coupons_code_not_blank CHECK (length(btrim(code)) > 0),
  CONSTRAINT certificate_coupons_window_check CHECK (expires_at IS NULL OR expires_at > valid_from)
);

-- Idempotent upgrades for workspaces that ran an earlier not-null draft.
ALTER TABLE public.certificate_coupons ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE public.certificate_coupons DROP CONSTRAINT IF EXISTS certificate_coupons_window_check;
ALTER TABLE public.certificate_coupons
  ADD CONSTRAINT certificate_coupons_window_check
  CHECK (expires_at IS NULL OR expires_at > valid_from);

CREATE INDEX IF NOT EXISTS idx_certificate_coupons_created_at
  ON public.certificate_coupons (created_at DESC);

-- -----------------------------------------------------------------------------
-- 6. Entitlements (one immutable financial snapshot per internship)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.certificate_entitlements (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_id         uuid NOT NULL REFERENCES public.internships(id) ON DELETE RESTRICT,
  student_id            uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  pricing_policy_id     text NOT NULL REFERENCES public.certificate_pricing_policies(id) ON DELETE RESTRICT,
  cohort                text NOT NULL REFERENCES public.certificate_cohorts(code) ON DELETE RESTRICT,
  list_amount_paise     integer NOT NULL CHECK (list_amount_paise >= 0),
  discount_paise        integer NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  amount_payable_paise  integer NOT NULL CHECK (amount_payable_paise >= 0),
  amount_paid_paise     integer NOT NULL DEFAULT 0 CHECK (amount_paid_paise >= 0),
  currency              text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status                text NOT NULL CHECK (status IN ('payable', 'settled')),
  settlement_source     text CHECK (settlement_source IN ('legacy_free', 'policy_free', 'coupon', 'cashfree_payment')),
  settled_at            timestamptz,
  coupon_id             uuid REFERENCES public.certificate_coupons(id) ON DELETE RESTRICT,
  coupon_code_snapshot  text,
  coupon_redeemed_at    timestamptz,
  payment_reference     text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT certificate_entitlements_internship_unique UNIQUE (internship_id),
  CONSTRAINT certificate_entitlements_amount_math_check
    CHECK (amount_payable_paise = list_amount_paise - discount_paise),
  CONSTRAINT certificate_entitlements_state_check CHECK (
    (
      status = 'payable'
      AND settlement_source IS NULL
      AND settled_at IS NULL
      AND amount_paid_paise = 0
      AND amount_payable_paise > 0
      AND discount_paise = 0
      AND coupon_id IS NULL
      AND coupon_code_snapshot IS NULL
      AND coupon_redeemed_at IS NULL
      AND payment_reference IS NULL
    )
    OR
    (
      status = 'settled'
      AND settlement_source IS NOT NULL
      AND settled_at IS NOT NULL
      AND (
        (
          settlement_source IN ('legacy_free', 'policy_free')
          AND list_amount_paise = 0
          AND discount_paise = 0
          AND amount_payable_paise = 0
          AND amount_paid_paise = 0
          AND coupon_id IS NULL
          AND coupon_code_snapshot IS NULL
          AND coupon_redeemed_at IS NULL
          AND payment_reference IS NULL
        )
        OR
        (
          settlement_source = 'coupon'
          AND list_amount_paise > 0
          AND discount_paise = list_amount_paise
          AND amount_payable_paise = 0
          AND amount_paid_paise = 0
          AND coupon_id IS NOT NULL
          AND coupon_code_snapshot IS NOT NULL
          AND coupon_redeemed_at IS NOT NULL
          AND payment_reference IS NULL
        )
        OR
        (
          settlement_source = 'cashfree_payment'
          AND list_amount_paise > 0
          AND discount_paise = 0
          AND amount_payable_paise = list_amount_paise
          AND amount_paid_paise = amount_payable_paise
          AND coupon_id IS NULL
          AND coupon_code_snapshot IS NULL
          AND coupon_redeemed_at IS NULL
          AND payment_reference IS NOT NULL
        )
      )
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_certificate_entitlements_student
  ON public.certificate_entitlements (student_id);
CREATE INDEX IF NOT EXISTS idx_certificate_entitlements_status
  ON public.certificate_entitlements (status);
CREATE INDEX IF NOT EXISTS idx_certificate_entitlements_coupon
  ON public.certificate_entitlements (coupon_id) WHERE coupon_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 7. Coupon redemptions (immutable proof that a coupon was consumed)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.certificate_coupon_redemptions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id            uuid NOT NULL REFERENCES public.certificate_coupons(id) ON DELETE RESTRICT,
  entitlement_id       uuid NOT NULL REFERENCES public.certificate_entitlements(id) ON DELETE RESTRICT,
  internship_id        uuid NOT NULL REFERENCES public.internships(id) ON DELETE RESTRICT,
  student_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  coupon_code_snapshot text NOT NULL,
  discount_paise       integer NOT NULL CHECK (discount_paise > 0),
  redeemed_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT certificate_coupon_redemptions_entitlement_unique UNIQUE (entitlement_id),
  CONSTRAINT certificate_coupon_redemptions_once_per_coupon UNIQUE (coupon_id, entitlement_id)
);

CREATE INDEX IF NOT EXISTS idx_certificate_coupon_redemptions_coupon
  ON public.certificate_coupon_redemptions (coupon_id);
CREATE INDEX IF NOT EXISTS idx_certificate_coupon_redemptions_student
  ON public.certificate_coupon_redemptions (student_id);

-- -----------------------------------------------------------------------------
-- 8. Immutability guards
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_coupons_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Coupon identity and waiver terms never change. Expiry, redemption limit,
  -- disabled state and description may be adjusted by the admin RPC.
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.code IS DISTINCT FROM OLD.code
     OR NEW.waiver_percent IS DISTINCT FROM OLD.waiver_percent
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.valid_from IS DISTINCT FROM OLD.valid_from
     OR NEW.redemption_count < OLD.redemption_count THEN
    RAISE EXCEPTION 'Coupon identity, waiver terms and redemption count are immutable';
  END IF;

  NEW.code := upper(btrim(NEW.code));
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS certificate_coupons_guard ON public.certificate_coupons;
CREATE TRIGGER certificate_coupons_guard
  BEFORE UPDATE ON public.certificate_coupons
  FOR EACH ROW EXECUTE FUNCTION public.certificate_coupons_guard();

CREATE OR REPLACE FUNCTION public.certificate_coupon_redemptions_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Certificate coupon redemptions are immutable financial records';
END $$;

DROP TRIGGER IF EXISTS certificate_coupon_redemptions_immutable ON public.certificate_coupon_redemptions;
CREATE TRIGGER certificate_coupon_redemptions_immutable
  BEFORE UPDATE OR DELETE ON public.certificate_coupon_redemptions
  FOR EACH ROW EXECUTE FUNCTION public.certificate_coupon_redemptions_immutable();

CREATE OR REPLACE FUNCTION public.certificate_entitlements_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.internship_id IS DISTINCT FROM OLD.internship_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.pricing_policy_id IS DISTINCT FROM OLD.pricing_policy_id
     OR NEW.cohort IS DISTINCT FROM OLD.cohort
     OR NEW.list_amount_paise IS DISTINCT FROM OLD.list_amount_paise
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Certificate entitlement identity and list-price snapshot are immutable';
  END IF;

  IF OLD.status = 'settled' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.discount_paise IS DISTINCT FROM OLD.discount_paise
       OR NEW.amount_payable_paise IS DISTINCT FROM OLD.amount_payable_paise
       OR NEW.amount_paid_paise IS DISTINCT FROM OLD.amount_paid_paise
       OR NEW.settlement_source IS DISTINCT FROM OLD.settlement_source
       OR NEW.settled_at IS DISTINCT FROM OLD.settled_at
       OR NEW.coupon_id IS DISTINCT FROM OLD.coupon_id
       OR NEW.coupon_code_snapshot IS DISTINCT FROM OLD.coupon_code_snapshot
       OR NEW.coupon_redeemed_at IS DISTINCT FROM OLD.coupon_redeemed_at
       OR NEW.payment_reference IS DISTINCT FROM OLD.payment_reference THEN
      RAISE EXCEPTION 'Settled certificate entitlements are immutable';
    END IF;
  ELSIF OLD.status = 'payable' THEN
    IF NEW.status = 'payable' THEN
      IF NEW.discount_paise IS DISTINCT FROM OLD.discount_paise
         OR NEW.amount_payable_paise IS DISTINCT FROM OLD.amount_payable_paise
         OR NEW.amount_paid_paise IS DISTINCT FROM OLD.amount_paid_paise
         OR NEW.settlement_source IS DISTINCT FROM OLD.settlement_source
         OR NEW.settled_at IS DISTINCT FROM OLD.settled_at
         OR NEW.coupon_id IS DISTINCT FROM OLD.coupon_id
         OR NEW.coupon_code_snapshot IS DISTINCT FROM OLD.coupon_code_snapshot
         OR NEW.coupon_redeemed_at IS DISTINCT FROM OLD.coupon_redeemed_at
         OR NEW.payment_reference IS DISTINCT FROM OLD.payment_reference THEN
        RAISE EXCEPTION 'Payable certificate entitlements can only change by settling';
      END IF;
    ELSIF NEW.status <> 'settled' THEN
      RAISE EXCEPTION 'Invalid certificate entitlement status transition';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid certificate entitlement status';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS certificate_entitlements_guard ON public.certificate_entitlements;
CREATE TRIGGER certificate_entitlements_guard
  BEFORE UPDATE ON public.certificate_entitlements
  FOR EACH ROW EXECUTE FUNCTION public.certificate_entitlements_guard();

-- -----------------------------------------------------------------------------
-- 9. Entitlement creation helper
--    Reads the internship's server-managed cohort, snapshots the active
--    pricing policy, and creates either a settled zero-payable entitlement or
--    a payable entitlement awaiting Cashfree payment. Idempotent.
--    Internal only: execute is revoked from clients; triggers/RPCs call it.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_ensure_entitlement(p_internship_id uuid)
RETURNS public.certificate_entitlements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ent       public.certificate_entitlements;
  v_intern    record;
  v_policy    record;
  v_amount    integer;
  v_source    text;
  v_now       timestamptz := now();
BEGIN
  SELECT e.* INTO v_ent
    FROM public.certificate_entitlements e
    WHERE e.internship_id = p_internship_id;
  IF FOUND THEN
    RETURN v_ent;
  END IF;

  SELECT i.id, i.student_id, i.certificate_cohort
    INTO v_intern
    FROM public.internships i
    WHERE i.id = p_internship_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  SELECT c.code AS cohort, pp.id AS policy_id, pp.amount_paise, pp.currency
    INTO v_policy
    FROM public.certificate_cohorts c
    JOIN public.certificate_pricing_policies pp ON pp.id = c.pricing_policy_id
    WHERE c.code = v_intern.certificate_cohort
      AND pp.active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active certificate pricing policy for cohort %', v_intern.certificate_cohort;
  END IF;

  v_amount := v_policy.amount_paise;

  IF v_amount = 0 THEN
    v_source := CASE WHEN v_policy.policy_id = 'legacy_free_v1' THEN 'legacy_free' ELSE 'policy_free' END;

    INSERT INTO public.certificate_entitlements (
      internship_id, student_id, pricing_policy_id, cohort,
      list_amount_paise, discount_paise, amount_payable_paise, amount_paid_paise,
      currency, status, settlement_source, settled_at, created_at, updated_at
    )
    VALUES (
      p_internship_id, v_intern.student_id, v_policy.policy_id, v_policy.cohort,
      0, 0, 0, 0,
      v_policy.currency, 'settled', v_source, v_now, v_now, v_now
    )
    ON CONFLICT (internship_id) DO NOTHING
    RETURNING * INTO v_ent;
  ELSE
    INSERT INTO public.certificate_entitlements (
      internship_id, student_id, pricing_policy_id, cohort,
      list_amount_paise, discount_paise, amount_payable_paise, amount_paid_paise,
      currency, status, created_at, updated_at
    )
    VALUES (
      p_internship_id, v_intern.student_id, v_policy.policy_id, v_policy.cohort,
      v_amount, 0, v_amount, 0,
      v_policy.currency, 'payable', v_now, v_now
    )
    ON CONFLICT (internship_id) DO NOTHING
    RETURNING * INTO v_ent;
  END IF;

  IF v_ent.id IS NULL THEN
    SELECT e.* INTO v_ent
      FROM public.certificate_entitlements e
      WHERE e.internship_id = p_internship_id;
  END IF;

  IF v_ent.id IS NULL THEN
    RAISE EXCEPTION 'Unable to create certificate entitlement';
  END IF;

  RETURN v_ent;
END $$;

REVOKE ALL ON FUNCTION public.certificate_ensure_entitlement(uuid) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 10. Internship triggers: derive cohort server-side, create entitlement,
--     and keep the cohort immutable forever after insert.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_set_internship_cohort()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- The browser-facing role must never choose an earlier/later created_at to
    -- pick its own cohort. Service-role and direct maintenance keep the
    -- explicit/default timestamp they inserted.
    IF auth.role() IN ('authenticated', 'anon')
       AND NOT public.has_role(auth.uid(), 'admin') THEN
      NEW.created_at := now();
    ELSIF NEW.created_at IS NULL THEN
      NEW.created_at := now();
    END IF;
    NEW.certificate_cohort := public.certificate_cohort_for_registration(NEW.created_at);
    RETURN NEW;
  END IF;

  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'internship registration timestamp is immutable';
  END IF;
  IF NEW.certificate_cohort IS DISTINCT FROM OLD.certificate_cohort THEN
    RAISE EXCEPTION 'certificate_cohort is server-managed and cannot be changed';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS certificate_set_internship_cohort ON public.internships;
CREATE TRIGGER certificate_set_internship_cohort
  BEFORE INSERT OR UPDATE ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.certificate_set_internship_cohort();

CREATE OR REPLACE FUNCTION public.certificate_create_entitlement_after_internship_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.certificate_ensure_entitlement(NEW.id);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS certificate_create_entitlement ON public.internships;
CREATE TRIGGER certificate_create_entitlement
  AFTER INSERT ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.certificate_create_entitlement_after_internship_insert();

-- -----------------------------------------------------------------------------
-- 11. Lock down all new financial tables: default-deny RLS, no client grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.certificate_pricing_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_cohorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_coupon_redemptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.certificate_pricing_policies,
  public.certificate_cohorts,
  public.certificate_coupons,
  public.certificate_entitlements,
  public.certificate_coupon_redemptions
FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      public.certificate_pricing_policies,
      public.certificate_cohorts,
      public.certificate_coupons,
      public.certificate_entitlements,
      public.certificate_coupon_redemptions
      TO service_role';
  END IF;
END $$;

-- Internal trigger functions should not be exposed as RPCs.
REVOKE ALL ON FUNCTION public.certificate_coupons_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.certificate_coupon_redemptions_immutable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.certificate_entitlements_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.certificate_set_internship_cohort() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.certificate_create_entitlement_after_internship_insert() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
