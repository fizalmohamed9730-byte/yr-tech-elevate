-- =============================================================================
-- TEMPORARY 2027 MANUAL UPI CERTIFICATE PAYMENTS
-- DATE: 2026-12-31
-- =============================================================================
-- Scope
--   * Exclusively for server-verified 2027 cohort internships
--     (2027-01-01 00:00:00+05:30 through 2027-12-31 23:59:59.999+05:30).
--   * Legacy/pre-2027, 2028+ and unverifiable registrations are never eligible.
--   * All financial tables are default-deny (RLS enabled, no browser policies),
--     with client access only through audited SECURITY DEFINER RPCs.
--   * No Cashfree order, webhook, checkout, credential or provider call is
--     added or enabled by this migration.
--
-- Financial truth
--   * The fee is server-controlled at exactly 9900 paise (INR 99). Browser
--     inputs never include an amount.
--   * A student submission is only a claim. It never settles an entitlement.
--   * Only an admin can approve/reject after checking the company account.
--     Approval settles the existing certificate_entitlements snapshot with
--     settlement_source = 'manual_upi_payment', which the existing issuance
--     gate already treats as settled.
--
-- Safety
--   * Additive and idempotent. Existing internships, certificates, coupons,
--     entitlement rows, payment orders/events and 2026 records are not rewritten.
--   * Existing Cashfree objects and configuration remain untouched.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Allow the manual settlement source on the existing entitlement snapshot
-- -----------------------------------------------------------------------------
-- The original table declared settlement_source with an unnamed inline CHECK.
-- Its deterministic PostgreSQL name is *_settlement_source_check; it must be
-- removed too or the new 'manual_upi_payment' source would still be rejected.
ALTER TABLE public.certificate_entitlements
  DROP CONSTRAINT IF EXISTS certificate_entitlements_settlement_source_check;

ALTER TABLE public.certificate_entitlements
  DROP CONSTRAINT IF EXISTS certificate_entitlements_state_check;

ALTER TABLE public.certificate_entitlements
  ADD CONSTRAINT certificate_entitlements_state_check CHECK (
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
        OR
        (
          settlement_source = 'manual_upi_payment'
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
  );

-- -----------------------------------------------------------------------------
-- 2. Admin-managed official company UPI QR (private storage reference)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manual_upi_payment_settings (
  id             text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  qr_object_path text NOT NULL CHECK (
    qr_object_path ~ '^qr/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'
  ),
  qr_mime_type   text NOT NULL CHECK (qr_mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  updated_by     uuid NOT NULL,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT manual_upi_payment_settings_path_unique UNIQUE (qr_object_path)
);

-- -----------------------------------------------------------------------------
-- 3. Student payment claims (never proof of payment, never self-approved)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manual_upi_payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_id       uuid NOT NULL REFERENCES public.internships(id) ON DELETE RESTRICT,
  student_id          uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  entitlement_id      uuid NOT NULL REFERENCES public.certificate_entitlements(id) ON DELETE RESTRICT,
  amount_paise        integer NOT NULL DEFAULT 9900 CHECK (amount_paise = 9900),
  currency            text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  utr_reference       text NOT NULL CHECK (
    utr_reference = upper(btrim(utr_reference))
    AND utr_reference ~ '^[A-Z0-9][A-Z0-9-]{5,63}$'
  ),
  screenshot_path     text NOT NULL CHECK (
    screenshot_path ~ '^evidence/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'
  ),
  screenshot_mime_type text NOT NULL CHECK (
    screenshot_mime_type IN ('image/jpeg', 'image/png', 'image/webp')
  ),
  status              text NOT NULL DEFAULT 'submitted' CHECK (
    status IN ('submitted', 'approved', 'rejected')
  ),
  submitted_at        timestamptz NOT NULL DEFAULT now(),
  reviewed_by         uuid,
  reviewed_at         timestamptz,
  review_reason       text CHECK (
    review_reason IS NULL
    OR (length(btrim(review_reason)) > 0 AND length(review_reason) <= 500)
  ),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT manual_upi_payments_utr_unique UNIQUE (utr_reference),
  CONSTRAINT manual_upi_payments_screenshot_unique UNIQUE (screenshot_path),
  CONSTRAINT manual_upi_payments_review_state_check CHECK (
    (
      status = 'submitted'
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
      AND review_reason IS NULL
    )
    OR
    (
      status = 'approved'
      AND reviewed_by IS NOT NULL
      AND reviewed_at IS NOT NULL
    )
    OR
    (
      status = 'rejected'
      AND reviewed_by IS NOT NULL
      AND reviewed_at IS NOT NULL
      AND review_reason IS NOT NULL
      AND length(btrim(review_reason)) > 0
    )
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS manual_upi_payments_one_pending_per_internship
  ON public.manual_upi_payments (internship_id)
  WHERE status = 'submitted';

CREATE UNIQUE INDEX IF NOT EXISTS manual_upi_payments_one_approved_per_internship
  ON public.manual_upi_payments (internship_id)
  WHERE status = 'approved';

CREATE INDEX IF NOT EXISTS idx_manual_upi_payments_student
  ON public.manual_upi_payments (student_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_manual_upi_payments_status
  ON public.manual_upi_payments (status, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_manual_upi_payments_entitlement
  ON public.manual_upi_payments (entitlement_id);

-- -----------------------------------------------------------------------------
-- 4. Append-only audit history for submissions and admin decisions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manual_upi_payment_audit (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id    uuid NOT NULL REFERENCES public.manual_upi_payments(id) ON DELETE RESTRICT,
  internship_id uuid NOT NULL REFERENCES public.internships(id) ON DELETE RESTRICT,
  student_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_id      uuid NOT NULL,
  actor_role    text NOT NULL CHECK (actor_role IN ('student', 'admin', 'system')),
  action        text NOT NULL CHECK (action IN ('submitted', 'approved', 'rejected')),
  reason        text CHECK (reason IS NULL OR length(reason) <= 500),
  details       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_manual_upi_payment_audit_payment
  ON public.manual_upi_payment_audit (payment_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_manual_upi_payment_audit_student
  ON public.manual_upi_payment_audit (student_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 5. Immutability guards
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manual_upi_payment_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Manual UPI payment records are retained for audit';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.internship_id IS DISTINCT FROM OLD.internship_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.entitlement_id IS DISTINCT FROM OLD.entitlement_id
     OR NEW.amount_paise IS DISTINCT FROM OLD.amount_paise
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.utr_reference IS DISTINCT FROM OLD.utr_reference
     OR NEW.screenshot_path IS DISTINCT FROM OLD.screenshot_path
     OR NEW.screenshot_mime_type IS DISTINCT FROM OLD.screenshot_mime_type
     OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Manual UPI payment identity and evidence fields are immutable';
  END IF;

  IF OLD.status <> 'submitted' THEN
    RAISE EXCEPTION 'Reviewed manual UPI payments are final and immutable';
  END IF;

  IF NEW.status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Manual UPI payment can only transition from submitted to approved or rejected';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS manual_upi_payment_guard ON public.manual_upi_payments;
CREATE TRIGGER manual_upi_payment_guard
  BEFORE UPDATE OR DELETE ON public.manual_upi_payments
  FOR EACH ROW EXECUTE FUNCTION public.manual_upi_payment_guard();

CREATE OR REPLACE FUNCTION public.manual_upi_payment_audit_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Manual UPI payment audit history is immutable';
END $$;

DROP TRIGGER IF EXISTS manual_upi_payment_audit_immutable ON public.manual_upi_payment_audit;
CREATE TRIGGER manual_upi_payment_audit_immutable
  BEFORE UPDATE OR DELETE ON public.manual_upi_payment_audit
  FOR EACH ROW EXECUTE FUNCTION public.manual_upi_payment_audit_immutable();

CREATE OR REPLACE FUNCTION public.manual_upi_payment_settings_touch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS manual_upi_payment_settings_touch ON public.manual_upi_payment_settings;
CREATE TRIGGER manual_upi_payment_settings_touch
  BEFORE UPDATE ON public.manual_upi_payment_settings
  FOR EACH ROW EXECUTE FUNCTION public.manual_upi_payment_settings_touch();

REVOKE ALL ON FUNCTION public.manual_upi_payment_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.manual_upi_payment_audit_immutable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.manual_upi_payment_settings_touch() FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. Default-deny table security
-- -----------------------------------------------------------------------------
ALTER TABLE public.manual_upi_payment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_upi_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_upi_payment_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.manual_upi_payment_settings,
  public.manual_upi_payments,
  public.manual_upi_payment_audit
FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      public.manual_upi_payment_settings,
      public.manual_upi_payments,
      public.manual_upi_payment_audit
      TO service_role';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 7. Private storage buckets. No browser storage policies are added: only
--    server functions using the service role can upload, and short-lived URLs
--    are minted server-side only after authorization.
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'manual-upi-qr',
    'manual-upi-qr',
    false,
    2097152,
    ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
  ),
  (
    'manual-upi-evidence',
    'manual-upi-evidence',
    false,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
  )
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- 8. Student: read own manual UPI state and eligibility
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_manual_upi_payment_state(p_internship_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid         uuid := auth.uid();
  v_internship  record;
  v_ent         public.certificate_entitlements;
  v_settings    public.manual_upi_payment_settings;
  v_payment     public.manual_upi_payments;
  v_required    integer := 0;
  v_approved    integer := 0;
  v_computed    text;
  v_tasks_ok    boolean := false;
  v_has_pending boolean := false;
  v_block       text := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT i.*, d.slug AS domain_slug
    INTO v_internship
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = p_internship_id
      AND i.student_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found for this account' USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_computed := public.certificate_cohort_for_registration(v_internship.created_at);
  IF v_computed <> '2027' OR v_internship.certificate_cohort <> '2027' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'PAYMENT_NOT_APPLICABLE',
      'error', 'No manual UPI certificate fee applies to your registration cohort.'
    );
  END IF;

  v_ent := public.certificate_ensure_entitlement(p_internship_id);
  SELECT e.* INTO v_ent
    FROM public.certificate_entitlements e
    WHERE e.id = v_ent.id;

  SELECT count(*) INTO v_approved
    FROM public.submissions s
    WHERE s.internship_id = p_internship_id
      AND s.status = 'approved';

  v_required := public.certificate_required_task_count(v_internship.domain_slug, v_internship.duration);
  IF v_required IS NULL OR v_required < 1 THEN
    v_required := 5;
  END IF;
  v_tasks_ok := (v_approved >= v_required);

  SELECT s.* INTO v_settings
    FROM public.manual_upi_payment_settings s
    WHERE s.id = 'default';

  SELECT p.* INTO v_payment
    FROM public.manual_upi_payments p
    WHERE p.internship_id = p_internship_id
    ORDER BY p.submitted_at DESC, p.created_at DESC
    LIMIT 1;

  SELECT EXISTS (
    SELECT 1 FROM public.manual_upi_payments p
    WHERE p.internship_id = p_internship_id
      AND p.status = 'submitted'
  ) INTO v_has_pending;

  IF v_ent.status = 'settled' THEN
    v_block := 'ALREADY_SETTLED';
  ELSIF NOT v_tasks_ok THEN
    v_block := 'TASKS_INCOMPLETE';
  ELSIF v_settings.id IS NULL THEN
    v_block := 'QR_NOT_CONFIGURED';
  ELSIF v_has_pending THEN
    v_block := 'SUBMISSION_PENDING';
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'cohort', '2027',
    'tasks_approved', v_approved,
    'tasks_required', v_required,
    'tasks_remaining', GREATEST(v_required - v_approved, 0),
    'tasks_complete', v_tasks_ok,
    'entitlement_status', v_ent.status,
    'settlement_source', v_ent.settlement_source,
    'list_amount_paise', v_ent.list_amount_paise,
    'amount_payable_paise', v_ent.amount_payable_paise,
    'amount_paid_paise', v_ent.amount_paid_paise,
    'fee_waived', (v_ent.discount_paise > 0),
    'coupon_code', v_ent.coupon_code_snapshot,
    'settled_at', v_ent.settled_at,
    'payment_reference', v_ent.payment_reference,
    'payment_required', (v_ent.status = 'payable'),
    'is_free_entitlement',
      (v_ent.status = 'settled' AND v_ent.settlement_source IN ('coupon', 'legacy_free', 'policy_free')),
    'is_paid',
      (v_ent.status = 'settled' AND v_ent.settlement_source IN ('manual_upi_payment', 'cashfree_payment')),
    'qr_configured', (v_settings.id IS NOT NULL),
    'eligible_for_qr',
      (v_ent.status = 'payable' AND v_tasks_ok AND v_settings.id IS NOT NULL),
    'can_submit',
      (v_ent.status = 'payable' AND v_tasks_ok AND v_settings.id IS NOT NULL AND NOT v_has_pending),
    'has_pending_submission', v_has_pending,
    'block_reason', v_block,
    'latest_submission', CASE
      WHEN v_payment.id IS NULL THEN NULL
      ELSE jsonb_build_object(
        'id', v_payment.id,
        'status', v_payment.status,
        'utr_reference', v_payment.utr_reference,
        'amount_paise', v_payment.amount_paise,
        'currency', v_payment.currency,
        'submitted_at', v_payment.submitted_at,
        'reviewed_at', v_payment.reviewed_at,
        'review_reason', CASE WHEN v_payment.status = 'rejected' THEN v_payment.review_reason ELSE NULL END
      )
    END,
    'server_time', now()
  );
END $$;

REVOKE ALL ON FUNCTION public.get_my_manual_upi_payment_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_manual_upi_payment_state(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. Student: submit UTR + private screenshot reference (never an amount)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_manual_upi_payment(
  p_internship_id uuid,
  p_utr_reference text,
  p_screenshot_path text,
  p_screenshot_mime_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid          uuid := auth.uid();
  v_internship   record;
  v_ent          public.certificate_entitlements;
  v_settings     public.manual_upi_payment_settings;
  v_payment      public.manual_upi_payments;
  v_required     integer := 0;
  v_approved     integer := 0;
  v_computed     text;
  v_utr          text := upper(btrim(coalesce(p_utr_reference, '')));
  v_path         text := btrim(coalesce(p_screenshot_path, ''));
  v_mime         text := lower(btrim(coalesce(p_screenshot_mime_type, '')));
  v_now          timestamptz := now();
  v_constraint   text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT i.*, d.slug AS domain_slug
    INTO v_internship
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = p_internship_id
      AND i.student_id = v_uid
    FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found for this account' USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_computed := public.certificate_cohort_for_registration(v_internship.created_at);
  IF v_computed <> '2027' OR v_internship.certificate_cohort <> '2027' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'PAYMENT_NOT_APPLICABLE',
      'error', 'No manual UPI certificate fee applies to your registration cohort.'
    );
  END IF;

  IF v_utr !~ '^[A-Z0-9][A-Z0-9-]{5,63}$' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_UTR',
      'error', 'Enter a valid UPI transaction reference / UTR (6-64 letters, numbers or hyphens).'
    );
  END IF;

  IF v_mime NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_SCREENSHOT',
      'error', 'The payment screenshot must be a JPEG, PNG or WebP image.'
    );
  END IF;

  IF v_path !~ ('^evidence/' || v_uid::text || '/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$') THEN
    -- Paths are server-generated as evidence/<authenticated-user-id>/<uuid>.<ext>;
    -- a client-supplied RPC call cannot point at another user's evidence prefix.
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_SCREENSHOT_PATH',
      'error', 'The payment screenshot could not be attached to this account.'
    );
  END IF;

  SELECT s.* INTO v_settings
    FROM public.manual_upi_payment_settings s
    WHERE s.id = 'default';
  IF v_settings.id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'QR_NOT_CONFIGURED',
      'error', 'The official company payment QR has not been configured yet. Please check back later.'
    );
  END IF;

  v_ent := public.certificate_ensure_entitlement(p_internship_id);
  SELECT e.* INTO v_ent
    FROM public.certificate_entitlements e
    WHERE e.id = v_ent.id
    FOR UPDATE;

  IF v_ent.status = 'settled' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'ALREADY_SETTLED',
      'error', 'The certificate fee is already covered for this internship. No payment is required.'
    );
  END IF;

  IF v_ent.cohort <> '2027'
     OR v_ent.list_amount_paise <> 9900
     OR v_ent.amount_payable_paise <> 9900
     OR v_ent.discount_paise <> 0
     OR v_ent.amount_paid_paise <> 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'NOT_PAYABLE',
      'error', 'The standard INR 99 certificate fee is not payable for this internship.'
    );
  END IF;

  SELECT count(*) INTO v_approved
    FROM public.submissions s
    WHERE s.internship_id = p_internship_id
      AND s.status = 'approved';

  v_required := public.certificate_required_task_count(v_internship.domain_slug, v_internship.duration);
  IF v_required IS NULL OR v_required < 1 THEN
    v_required := 5;
  END IF;

  IF v_approved < v_required THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'TASKS_INCOMPLETE',
      'error', format(
        'Complete and get approval for all %s required tasks before submitting a certificate payment (%s of %s approved).',
        v_required, v_approved, v_required
      ),
      'approved_tasks', v_approved,
      'required_tasks', v_required,
      'remaining_tasks', v_required - v_approved
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.manual_upi_payments p
    WHERE p.internship_id = p_internship_id
      AND p.status = 'submitted'
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'SUBMISSION_PENDING',
      'error', 'A payment submission is already awaiting admin verification.'
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.manual_upi_payments p
    WHERE p.utr_reference = v_utr
  ) OR EXISTS (
    SELECT 1 FROM public.certificate_entitlements e
    WHERE e.payment_reference = v_utr
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'DUPLICATE_UTR',
      'error', 'This transaction reference has already been submitted. Each payment reference can be used only once.'
    );
  END IF;

  BEGIN
    INSERT INTO public.manual_upi_payments (
      internship_id, student_id, entitlement_id,
      amount_paise, currency, utr_reference,
      screenshot_path, screenshot_mime_type,
      status, submitted_at, created_at, updated_at
    )
    VALUES (
      p_internship_id, v_uid, v_ent.id,
      9900, 'INR', v_utr,
      v_path, v_mime,
      'submitted', v_now, v_now, v_now
    )
    RETURNING * INTO v_payment;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'manual_upi_payments_utr_unique' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error_code', 'DUPLICATE_UTR',
        'error', 'This transaction reference has already been submitted. Each payment reference can be used only once.'
      );
    ELSIF v_constraint = 'manual_upi_payments_one_pending_per_internship' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error_code', 'SUBMISSION_PENDING',
        'error', 'A payment submission is already awaiting admin verification.'
      );
    ELSE
      RAISE;
    END IF;
  END;

  INSERT INTO public.manual_upi_payment_audit (
    payment_id, internship_id, student_id,
    actor_id, actor_role, action, details, created_at
  )
  VALUES (
    v_payment.id, p_internship_id, v_uid,
    v_uid, 'student', 'submitted',
    jsonb_build_object('amount_paise', 9900, 'utr_reference', v_utr),
    v_now
  );

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_payment.id,
    'status', v_payment.status,
    'amount_paise', v_payment.amount_paise,
    'currency', v_payment.currency,
    'submitted_at', v_payment.submitted_at
  );
END $$;

REVOKE ALL ON FUNCTION public.submit_manual_upi_payment(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_manual_upi_payment(uuid, text, text, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 10. Admin: configure or replace the official company UPI QR reference
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_manual_upi_qr(
  p_object_path text,
  p_mime_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_path     text := btrim(coalesce(p_object_path, ''));
  v_mime     text := lower(btrim(coalesce(p_mime_type, '')));
  v_previous text;
  v_settings public.manual_upi_payment_settings;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only admins can configure the company UPI QR' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_path !~ '^qr/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$' THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_QR_PATH', 'error', 'Invalid QR storage path.');
  END IF;
  IF v_mime NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_QR_IMAGE', 'error', 'QR image must be JPEG, PNG or WebP.');
  END IF;

  SELECT s.* INTO v_settings
    FROM public.manual_upi_payment_settings s
    WHERE s.id = 'default'
    FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.manual_upi_payment_settings (
      id, qr_object_path, qr_mime_type, updated_by, updated_at, created_at
    )
    VALUES ('default', v_path, v_mime, v_uid, now(), now())
    RETURNING * INTO v_settings;
    v_previous := NULL;
  ELSE
    v_previous := v_settings.qr_object_path;
    UPDATE public.manual_upi_payment_settings
      SET qr_object_path = v_path,
          qr_mime_type = v_mime,
          updated_by = v_uid,
          updated_at = now()
      WHERE id = 'default'
      RETURNING * INTO v_settings;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'previous_object_path', v_previous,
    'settings', jsonb_build_object(
      'qr_configured', true,
      'qr_object_path', v_settings.qr_object_path,
      'qr_mime_type', v_settings.qr_mime_type,
      'updated_at', v_settings.updated_at
    )
  );
END $$;

REVOKE ALL ON FUNCTION public.admin_set_manual_upi_qr(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_manual_upi_qr(text, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 11. Admin: list manual UPI submissions for review
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_manual_upi_payments()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_payments  jsonb;
  v_settings  jsonb;
  v_summary   jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only admins can review manual UPI payments' USING ERRCODE = 'insufficient_privilege';
  END IF;

  WITH base AS (
    SELECT
      p.*,
      pr.full_name AS student_name,
      pr.email AS student_email,
      i.internship_code,
      i.created_at AS registered_at,
      i.certificate_cohort AS stored_cohort,
      public.certificate_cohort_for_registration(i.created_at) AS computed_cohort,
      d.name AS domain_name,
      d.slug AS domain_slug,
      i.duration,
      public.certificate_required_task_count(d.slug, i.duration) AS required_count,
      (
        SELECT count(*)::integer
        FROM public.submissions s
        WHERE s.internship_id = p.internship_id
          AND s.status = 'approved'
      ) AS approved_count,
      e.status AS entitlement_status,
      e.settlement_source,
      e.list_amount_paise AS entitlement_list_amount_paise,
      e.amount_payable_paise,
      e.amount_paid_paise,
      e.payment_reference AS entitlement_payment_reference,
      reviewer.full_name AS reviewer_name
    FROM public.manual_upi_payments p
    JOIN public.internships i ON i.id = p.internship_id
    JOIN public.profiles pr ON pr.id = p.student_id
    LEFT JOIN public.domains d ON d.id = i.domain_id
    JOIN public.certificate_entitlements e ON e.id = p.entitlement_id
    LEFT JOIN public.profiles reviewer ON reviewer.id = p.reviewed_by
  ),
  rows_json AS (
    SELECT jsonb_build_object(
      'id', b.id,
      'student_id', b.student_id,
      'student_name', b.student_name,
      'student_email', b.student_email,
      'internship_id', b.internship_id,
      'internship_code', b.internship_code,
      'registered_at', b.registered_at,
      'cohort', b.stored_cohort,
      'computed_cohort', b.computed_cohort,
      'cohort_verified', (b.stored_cohort = '2027' AND b.computed_cohort = '2027'),
      'domain_name', b.domain_name,
      'tasks_approved', b.approved_count,
      'tasks_required', CASE WHEN COALESCE(b.required_count, 0) < 1 THEN 5 ELSE b.required_count END,
      'tasks_complete', (
        b.approved_count >= CASE WHEN COALESCE(b.required_count, 0) < 1 THEN 5 ELSE b.required_count END
      ),
      'expected_amount_paise', 9900,
      'entitlement_list_amount_paise', b.entitlement_list_amount_paise,
      'amount_paise', b.amount_paise,
      'currency', b.currency,
      'utr_reference', b.utr_reference,
      'screenshot_path', b.screenshot_path,
      'screenshot_mime_type', b.screenshot_mime_type,
      'status', b.status,
      'submitted_at', b.submitted_at,
      'reviewed_by', b.reviewed_by,
      'reviewer_name', b.reviewer_name,
      'reviewed_at', b.reviewed_at,
      'review_reason', b.review_reason,
      'entitlement_status', b.entitlement_status,
      'settlement_source', b.settlement_source,
      'entitlement_payment_reference', b.entitlement_payment_reference,
      'history', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', a.id,
            'action', a.action,
            'actor_id', a.actor_id,
            'actor_role', a.actor_role,
            'actor_name', actor.full_name,
            'reason', a.reason,
            'details', a.details,
            'created_at', a.created_at
          ) ORDER BY a.created_at ASC, a.id ASC
        )
        FROM public.manual_upi_payment_audit a
        LEFT JOIN public.profiles actor ON actor.id = a.actor_id
        WHERE a.payment_id = b.id
      ), '[]'::jsonb)
    ) AS obj
    FROM base b
    ORDER BY b.submitted_at DESC, b.id DESC
    LIMIT 500
  )
  SELECT COALESCE(jsonb_agg(obj), '[]'::jsonb)
    INTO v_payments
    FROM rows_json;

  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'qr_configured', true,
        'qr_object_path', s.qr_object_path,
        'qr_mime_type', s.qr_mime_type,
        'updated_at', s.updated_at,
        'updated_by', s.updated_by,
        'updated_by_name', updater.full_name
      )
      FROM public.manual_upi_payment_settings s
      LEFT JOIN public.profiles updater ON updater.id = s.updated_by
      WHERE s.id = 'default'
    ),
    jsonb_build_object('qr_configured', false)
  ) INTO v_settings;

  SELECT jsonb_build_object(
    'total', count(*),
    'submitted', count(*) FILTER (WHERE status = 'submitted'),
    'approved', count(*) FILTER (WHERE status = 'approved'),
    'rejected', count(*) FILTER (WHERE status = 'rejected')
  ) INTO v_summary
  FROM public.manual_upi_payments;

  RETURN jsonb_build_object(
    'ok', true,
    'payments', v_payments,
    'settings', v_settings,
    'summary', v_summary
  );
END $$;

REVOKE ALL ON FUNCTION public.admin_list_manual_upi_payments() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_manual_upi_payments() TO authenticated;

-- -----------------------------------------------------------------------------
-- 12. Admin: approve/reject with audited decision; approval settles entitlement
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_review_manual_upi_payment(uuid, text, text);

CREATE OR REPLACE FUNCTION public.admin_review_manual_upi_payment(
  p_payment_id uuid,
  p_decision text,
  p_reason text,
  p_bank_credit_confirmed boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_payment    public.manual_upi_payments;
  v_ent        public.certificate_entitlements;
  v_internship record;
  v_decision   text := lower(btrim(coalesce(p_decision, '')));
  v_reason     text := NULLIF(left(btrim(coalesce(p_reason, '')), 500), '');
  v_required   integer := 0;
  v_approved   integer := 0;
  v_computed   text;
  v_now        timestamptz := now();
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only admins can review manual UPI payments' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_decision NOT IN ('approve', 'reject') THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_DECISION', 'error', 'Decision must be approve or reject.');
  END IF;

  IF p_payment_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PAYMENT_NOT_FOUND', 'error', 'Payment submission not found.');
  END IF;

  SELECT p.* INTO v_payment
    FROM public.manual_upi_payments p
    WHERE p.id = p_payment_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PAYMENT_NOT_FOUND', 'error', 'Payment submission not found.');
  END IF;

  -- An admin may never review their own submission, even if an account holds
  -- both roles. Another authorized admin must make the decision.
  IF v_payment.student_id = v_uid THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'SELF_APPROVAL_NOT_ALLOWED',
      'error', 'You cannot review your own payment submission. Another authorized admin must verify it.'
    );
  END IF;

  -- Lock entitlement first, then payment, matching the financial lock order.
  SELECT e.* INTO v_ent
    FROM public.certificate_entitlements e
    WHERE e.id = v_payment.entitlement_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'ENTITLEMENT_NOT_FOUND', 'error', 'Certificate entitlement not found.');
  END IF;

  IF v_ent.internship_id <> v_payment.internship_id
     OR v_ent.student_id <> v_payment.student_id THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'PAYMENT_INTEGRITY_ERROR',
      'error', 'The payment submission is not linked to the expected certificate entitlement.'
    );
  END IF;

  SELECT p.* INTO v_payment
    FROM public.manual_upi_payments p
    WHERE p.id = p_payment_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PAYMENT_NOT_FOUND', 'error', 'Payment submission not found.');
  END IF;

  IF v_payment.status <> 'submitted' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'ALREADY_REVIEWED',
      'error', 'This payment submission has already been reviewed.'
    );
  END IF;

  IF v_decision = 'reject' THEN
    IF v_reason IS NULL THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error_code', 'REJECTION_REASON_REQUIRED',
        'error', 'A reason is required when rejecting a payment submission.'
      );
    END IF;

    UPDATE public.manual_upi_payments
      SET status = 'rejected',
          reviewed_by = v_uid,
          reviewed_at = v_now,
          review_reason = v_reason,
          updated_at = v_now
      WHERE id = v_payment.id;

    INSERT INTO public.manual_upi_payment_audit (
      payment_id, internship_id, student_id,
      actor_id, actor_role, action, reason, details, created_at
    )
    VALUES (
      v_payment.id, v_payment.internship_id, v_payment.student_id,
      v_uid, 'admin', 'rejected', v_reason,
      jsonb_build_object('amount_paise', v_payment.amount_paise),
      v_now
    );

    RETURN jsonb_build_object(
      'ok', true,
      'payment_id', v_payment.id,
      'status', 'rejected',
      'reviewed_at', v_now
    );
  END IF;

  IF NOT COALESCE(p_bank_credit_confirmed, false) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'BANK_CREDIT_CONFIRMATION_REQUIRED',
      'error', 'Confirm that the actual INR 99 credit was verified in the official company UPI/bank account before approving.'
    );
  END IF;

  -- Approval is allowed only for a still-eligible verified 2027 internship with
  -- all required tasks approved and an unpaid INR 99 entitlement.
  SELECT i.*, d.slug AS domain_slug
    INTO v_internship
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = v_payment.internship_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INTERNSHIP_NOT_FOUND', 'error', 'Internship not found.');
  END IF;

  v_computed := public.certificate_cohort_for_registration(v_internship.created_at);
  IF v_computed <> '2027'
     OR v_internship.certificate_cohort <> '2027'
     OR v_payment.amount_paise <> 9900
     OR v_payment.currency <> 'INR' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'COHORT_OR_AMOUNT_MISMATCH',
      'error', 'Payment cannot be approved because the internship cohort or fee amount is not a verified INR 99 2027 registration.'
    );
  END IF;

  SELECT count(*) INTO v_approved
    FROM public.submissions s
    WHERE s.internship_id = v_payment.internship_id
      AND s.status = 'approved';

  v_required := public.certificate_required_task_count(v_internship.domain_slug, v_internship.duration);
  IF v_required IS NULL OR v_required < 1 THEN
    v_required := 5;
  END IF;

  IF v_approved < v_required THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'TASKS_NOT_APPROVED',
      'error', format(
        'Cannot approve payment: only %s of %s required tasks are approved.',
        v_approved, v_required
      )
    );
  END IF;

  IF v_ent.status <> 'payable' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'ALREADY_SETTLED',
      'error', 'The certificate fee is already settled for this internship. Do not approve a duplicate payment; review for refund instead.'
    );
  END IF;

  IF v_ent.cohort <> '2027'
     OR v_ent.list_amount_paise <> 9900
     OR v_ent.amount_payable_paise <> 9900
     OR v_ent.discount_paise <> 0
     OR v_ent.amount_paid_paise <> 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'NOT_PAYABLE',
      'error', 'The certificate entitlement is not an unpaid INR 99 2027 entitlement.'
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.manual_upi_payments other
    WHERE other.id <> v_payment.id
      AND other.status = 'approved'
      AND other.internship_id = v_payment.internship_id
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'ALREADY_APPROVED',
      'error', 'Another manual UPI payment is already approved for this internship.'
    );
  END IF;

  UPDATE public.manual_upi_payments
    SET status = 'approved',
        reviewed_by = v_uid,
        reviewed_at = v_now,
        review_reason = v_reason,
        updated_at = v_now
    WHERE id = v_payment.id;

  UPDATE public.certificate_entitlements
    SET status = 'settled',
        settlement_source = 'manual_upi_payment',
        settled_at = v_now,
        amount_paid_paise = v_ent.amount_payable_paise,
        payment_reference = v_payment.utr_reference,
        updated_at = v_now
    WHERE id = v_ent.id;

  INSERT INTO public.manual_upi_payment_audit (
    payment_id, internship_id, student_id,
    actor_id, actor_role, action, reason, details, created_at
  )
  VALUES (
    v_payment.id, v_payment.internship_id, v_payment.student_id,
    v_uid, 'admin', 'approved', v_reason,
    jsonb_build_object(
      'amount_paise', v_payment.amount_paise,
      'currency', v_payment.currency,
      'utr_reference', v_payment.utr_reference,
      'bank_credit_confirmed', true
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_payment.id,
    'status', 'approved',
    'entitlement_status', 'settled',
    'settlement_source', 'manual_upi_payment',
    'reviewed_at', v_now
  );
END $$;

REVOKE ALL ON FUNCTION public.admin_review_manual_upi_payment(uuid, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_manual_upi_payment(uuid, text, text, boolean) TO authenticated;

-- -----------------------------------------------------------------------------
-- 13. Admin: fetch private evidence path for short-lived URL minting
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_manual_upi_payment_evidence(p_payment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_payment public.manual_upi_payments;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only admins can view manual UPI payment evidence' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT p.* INTO v_payment
    FROM public.manual_upi_payments p
    WHERE p.id = p_payment_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PAYMENT_NOT_FOUND', 'error', 'Payment submission not found.');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'payment_id', v_payment.id,
    'screenshot_path', v_payment.screenshot_path,
    'screenshot_mime_type', v_payment.screenshot_mime_type
  );
END $$;

REVOKE ALL ON FUNCTION public.admin_get_manual_upi_payment_evidence(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_manual_upi_payment_evidence(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 11. Final-state security & trigger hardening (preserving baseline protections
--     after 20261226090400_certificate_issuance_gate_and_security_hardening)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.protect_profile_registration_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() IN ('authenticated', 'anon')
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.created_at := now();
      NEW.role := 'student'::public.app_role;
      NEW.user_id := auth.uid();
      NEW.internship_id := NULL;
      NEW.must_change_password := false;
      NEW.duration := NULL;
      NEW.selected_domain := NULL;
      NEW.email := lower(COALESCE(NULLIF(btrim(NEW.email), ''), ''));
      RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Students cannot modify id';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Students cannot modify created_at';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Students cannot modify role';
    END IF;
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'Students cannot modify user_id';
    END IF;
    IF NEW.internship_id IS DISTINCT FROM OLD.internship_id THEN
      RAISE EXCEPTION 'Students cannot modify internship_id';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Students cannot modify email';
    END IF;
    IF NEW.duration IS DISTINCT FROM OLD.duration THEN
      RAISE EXCEPTION 'Students cannot modify duration';
    END IF;
    IF NEW.selected_domain IS DISTINCT FROM OLD.selected_domain THEN
      RAISE EXCEPTION 'Students cannot modify selected_domain';
    END IF;
    IF NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
       AND NOT (OLD.must_change_password = true AND NEW.must_change_password = false) THEN
      RAISE EXCEPTION 'Students cannot modify must_change_password';
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.protect_profile_registration_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_profile_registration_fields ON public.profiles;
CREATE TRIGGER protect_profile_registration_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_registration_fields();

CREATE OR REPLACE FUNCTION public.protect_certificate_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allow_progress_recalc boolean :=
    pg_trigger_depth() > 1
    AND current_setting('yrn.internal_progress_recalc', true) = '1';
BEGIN
  IF auth.role() IN ('authenticated', 'anon')
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.created_at := now();
      NEW.batch_id := NULL;
      NEW.status := 'pending'::public.internship_status;
      NEW.progress_percent := 0;
      NEW.offer_letter_code := NULL;
      NEW.offer_issued_at := NULL;
      NEW.started_at := NULL;
      NEW.completed_at := NULL;
      NEW.certificate_code := NULL;
      NEW.certificate_issued_at := NULL;
      NEW.certificate_released_by := NULL;
      NEW.certificate_released_at := NULL;
      NEW.certificate_flow_version := 'legacy';
      NEW.certificate_status := 'none';
      NEW.certificate_revoked_at := NULL;
      NEW.certificate_revoked_by := NULL;
      NEW.certificate_revoke_reason := NULL;
      NEW.offer_letter_email_sent := false;
      NEW.offer_letter_email_sent_at := NULL;
      NEW.offer_letter_email_error := NULL;
      NEW.offer_letter_resend_message_id := NULL;
      NEW.certificate_email_sent := false;
      NEW.certificate_email_sent_at := NULL;
      NEW.certificate_email_error := NULL;
      NEW.certificate_resend_message_id := NULL;
      RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Students cannot modify id';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Students cannot modify created_at';
    END IF;
    IF NEW.internship_code IS DISTINCT FROM OLD.internship_code THEN
      RAISE EXCEPTION 'Students cannot modify internship_code';
    END IF;
    IF NEW.student_id IS DISTINCT FROM OLD.student_id THEN
      RAISE EXCEPTION 'Students cannot modify student_id';
    END IF;
    IF NEW.domain_id IS DISTINCT FROM OLD.domain_id THEN
      RAISE EXCEPTION 'Students cannot modify domain_id';
    END IF;
    IF NEW.batch_id IS DISTINCT FROM OLD.batch_id THEN
      RAISE EXCEPTION 'Students cannot modify batch_id';
    END IF;
    IF NEW.duration IS DISTINCT FROM OLD.duration THEN
      RAISE EXCEPTION 'Students cannot modify duration';
    END IF;
    IF NEW.certificate_cohort IS DISTINCT FROM OLD.certificate_cohort THEN
      RAISE EXCEPTION 'Students cannot modify certificate_cohort';
    END IF;
    IF NEW.offer_letter_code IS DISTINCT FROM OLD.offer_letter_code THEN
      RAISE EXCEPTION 'Students cannot modify offer_letter_code';
    END IF;
    IF NEW.offer_issued_at IS DISTINCT FROM OLD.offer_issued_at THEN
      RAISE EXCEPTION 'Students cannot modify offer_issued_at';
    END IF;
    IF NEW.started_at IS DISTINCT FROM OLD.started_at THEN
      RAISE EXCEPTION 'Students cannot modify started_at';
    END IF;
    IF NOT v_allow_progress_recalc THEN
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'Students cannot modify status';
      END IF;
      IF NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
        RAISE EXCEPTION 'Students cannot modify completed_at';
      END IF;
      IF NEW.progress_percent IS DISTINCT FROM OLD.progress_percent THEN
        RAISE EXCEPTION 'Students cannot modify progress_percent';
      END IF;
    END IF;
    IF NEW.certificate_code IS DISTINCT FROM OLD.certificate_code THEN
      RAISE EXCEPTION 'Students cannot modify certificate_code';
    END IF;
    IF NEW.certificate_issued_at IS DISTINCT FROM OLD.certificate_issued_at THEN
      RAISE EXCEPTION 'Students cannot modify certificate_issued_at';
    END IF;
    IF NEW.certificate_released_by IS DISTINCT FROM OLD.certificate_released_by THEN
      RAISE EXCEPTION 'Students cannot modify certificate_released_by';
    END IF;
    IF NEW.certificate_released_at IS DISTINCT FROM OLD.certificate_released_at THEN
      RAISE EXCEPTION 'Students cannot modify certificate_released_at';
    END IF;
    IF NEW.certificate_flow_version IS DISTINCT FROM OLD.certificate_flow_version THEN
      RAISE EXCEPTION 'Students cannot modify certificate_flow_version';
    END IF;
    IF NEW.certificate_status IS DISTINCT FROM OLD.certificate_status THEN
      RAISE EXCEPTION 'Students cannot modify certificate_status';
    END IF;
    IF NEW.certificate_revoked_at IS DISTINCT FROM OLD.certificate_revoked_at THEN
      RAISE EXCEPTION 'Students cannot modify certificate_revoked_at';
    END IF;
    IF NEW.certificate_revoked_by IS DISTINCT FROM OLD.certificate_revoked_by THEN
      RAISE EXCEPTION 'Students cannot modify certificate_revoked_by';
    END IF;
    IF NEW.certificate_revoke_reason IS DISTINCT FROM OLD.certificate_revoke_reason THEN
      RAISE EXCEPTION 'Students cannot modify certificate_revoke_reason';
    END IF;
    IF NEW.offer_letter_email_sent IS DISTINCT FROM OLD.offer_letter_email_sent
       OR NEW.offer_letter_email_sent_at IS DISTINCT FROM OLD.offer_letter_email_sent_at
       OR NEW.offer_letter_email_error IS DISTINCT FROM OLD.offer_letter_email_error
       OR NEW.offer_letter_resend_message_id IS DISTINCT FROM OLD.offer_letter_resend_message_id THEN
      RAISE EXCEPTION 'Students cannot modify offer_letter_email fields';
    END IF;
    IF NEW.certificate_email_sent IS DISTINCT FROM OLD.certificate_email_sent
       OR NEW.certificate_email_sent_at IS DISTINCT FROM OLD.certificate_email_sent_at
       OR NEW.certificate_email_error IS DISTINCT FROM OLD.certificate_email_error
       OR NEW.certificate_resend_message_id IS DISTINCT FROM OLD.certificate_resend_message_id THEN
      RAISE EXCEPTION 'Students cannot modify certificate_email fields';
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.protect_certificate_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_certificate_fields ON public.internships;
CREATE TRIGGER protect_certificate_fields
  BEFORE INSERT OR UPDATE ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.protect_certificate_fields();

CREATE OR REPLACE FUNCTION public.recalc_internship_progress()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_iid         uuid;
  v_approved    int;
  v_duration    text;
  v_domain_slug text;
  v_required    int;
BEGIN
  v_iid := COALESCE(NEW.internship_id, OLD.internship_id);
  SELECT count(*) INTO v_approved FROM public.submissions WHERE internship_id = v_iid AND status = 'approved';
  SELECT i.duration, d.slug INTO v_duration, v_domain_slug
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = v_iid;

  v_required := COALESCE(public.certificate_required_task_count(v_domain_slug, v_duration), 5);
  PERFORM set_config('yrn.internal_progress_recalc', '1', true);
  BEGIN
    UPDATE public.internships
      SET progress_percent = LEAST(ROUND((v_approved::float / v_required::float) * 100), 100),
          status = CASE
            WHEN v_approved >= v_required AND status <> 'completed' THEN 'completed'::public.internship_status
            ELSE status
          END,
          completed_at = CASE
            WHEN v_approved >= v_required AND completed_at IS NULL THEN now()
            ELSE completed_at
          END
      WHERE id = v_iid;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('yrn.internal_progress_recalc', '0', true);
    RAISE;
  END;
  PERFORM set_config('yrn.internal_progress_recalc', '0', true);
  RETURN COALESCE(NEW, OLD);
END $$;

REVOKE ALL ON FUNCTION public.recalc_internship_progress() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS submissions_recalc ON public.submissions;
CREATE TRIGGER submissions_recalc
  AFTER INSERT OR UPDATE OR DELETE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.recalc_internship_progress();

CREATE OR REPLACE FUNCTION public.protect_submission_review_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() IN ('authenticated', 'anon')
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.status := 'pending_review';
      NEW.feedback := NULL;
      NEW.reviewed_at := NULL;
      NEW.reviewed_by := NULL;
      NEW.submitted_at := now();
      NEW.created_at := now();
      RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Students cannot modify submission id';
    END IF;
    IF NEW.internship_id IS DISTINCT FROM OLD.internship_id THEN
      RAISE EXCEPTION 'Students cannot modify internship_id';
    END IF;
    IF NEW.task_no IS DISTINCT FROM OLD.task_no THEN
      RAISE EXCEPTION 'Students cannot modify task_no';
    END IF;
    IF NEW.feedback IS DISTINCT FROM OLD.feedback THEN
      RAISE EXCEPTION 'Students cannot modify feedback';
    END IF;
    IF NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
      RAISE EXCEPTION 'Students cannot modify reviewed_at';
    END IF;
    IF NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by THEN
      RAISE EXCEPTION 'Students cannot modify reviewed_by';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Students cannot modify created_at';
    END IF;
    NEW.status := 'pending_review';
    NEW.submitted_at := now();
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.protect_submission_review_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_submission_review_fields ON public.submissions;
CREATE TRIGGER protect_submission_review_fields
  BEFORE INSERT OR UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.protect_submission_review_fields();

NOTIFY pgrst, 'reload schema';
