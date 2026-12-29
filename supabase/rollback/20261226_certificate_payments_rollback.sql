-- =============================================================================
-- PRE-LIVE ROLLBACK: CERTIFICATE PRICING / COUPONS / CASHFREE PAYMENTS
-- DATE: 2026-12-26
-- =============================================================================
-- SCOPE
--   Reverts the six 2026-12-26 certificate-payments migrations BEFORE launch.
--   * Refuses to run if any coupon, redemption, payment order, webhook event,
--     paid entitlement or coupon-waived entitlement exists. This protects
--     financial history from accidental deletion.
--   * Derived zero-value legacy/policy-free entitlements are safe to remove
--     because rollback re-creates the pre-launch free-certificate behavior.
--   * Restores the previous payment-free issue_certificate() and
--     reissue_certificate() implementations (domain-aware, task-gated),
--     retaining the baseline certificate_required_task_count() helper they use.
--   * Keeps certificate_audit_log hardened: the unsafe WITH CHECK (true)
--     INSERT policy is intentionally NOT restored.
--   * Keeps legacy certificate_payments / app_settings locked down to
--     service_role (their permissive policies are NOT restored; these tables
--     have been unused since 2026-10-09). All legacy rows are preserved
--     untouched.
--
-- DO NOT RUN AFTER LIVE PAYMENTS OR COUPON ISSUANCE. Never use as a substitute
-- for a data-retention plan; taken financial records must be preserved.
-- =============================================================================

DO $$
DECLARE
  v_exists boolean;
BEGIN
  IF to_regclass('public.certificate_coupons') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.certificate_coupons)' INTO v_exists;
    IF v_exists THEN
      RAISE EXCEPTION 'Rollback aborted: certificate coupons exist. Preserve them and use a reviewed data-retention plan.';
    END IF;
  END IF;

  IF to_regclass('public.certificate_coupon_redemptions') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.certificate_coupon_redemptions)' INTO v_exists;
    IF v_exists THEN
      RAISE EXCEPTION 'Rollback aborted: coupon redemptions exist.';
    END IF;
  END IF;

  IF to_regclass('public.certificate_payment_orders') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.certificate_payment_orders)' INTO v_exists;
    IF v_exists THEN
      RAISE EXCEPTION 'Rollback aborted: Cashfree payment orders exist. Preserve them.';
    END IF;
  END IF;

  IF to_regclass('public.certificate_payment_events') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.certificate_payment_events)' INTO v_exists;
    IF v_exists THEN
      RAISE EXCEPTION 'Rollback aborted: webhook event ledger rows exist. Preserve them.';
    END IF;
  END IF;

  IF to_regclass('public.certificate_entitlements') IS NOT NULL THEN
    EXECUTE $q$
      SELECT EXISTS (
        SELECT 1 FROM public.certificate_entitlements
        WHERE settlement_source NOT IN ('legacy_free', 'policy_free')
           OR amount_paid_paise > 0
           OR coupon_id IS NOT NULL
           OR payment_reference IS NOT NULL
      )
    $q$ INTO v_exists;
    IF v_exists THEN
      RAISE EXCEPTION 'Rollback aborted: coupon-waived or paid entitlements exist. Preserve them.';
    END IF;
  END IF;
END $$;

-- 1. Drop student/admin RPCs introduced on 2026-12-26 -------------------------
DROP FUNCTION IF EXISTS public.admin_remove_student(uuid);
DROP FUNCTION IF EXISTS public.admin_list_certificate_payment_records();
DROP FUNCTION IF EXISTS public.admin_list_certificate_coupons();
DROP FUNCTION IF EXISTS public.admin_update_certificate_coupon(uuid, timestamptz, integer, boolean);
DROP FUNCTION IF EXISTS public.admin_create_certificate_coupon(text, timestamptz, integer, text);
DROP FUNCTION IF EXISTS public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb);
DROP FUNCTION IF EXISTS public.fail_certificate_payment_order_creation(text, text);
DROP FUNCTION IF EXISTS public.attach_certificate_payment_order(text, text, text, timestamptz, text);
DROP FUNCTION IF EXISTS public.prepare_certificate_payment_order(uuid);
DROP FUNCTION IF EXISTS public.apply_certificate_coupon(uuid, text);
DROP FUNCTION IF EXISTS public.get_my_certificate_payment_state(uuid);
DROP FUNCTION IF EXISTS public.certificate_state_json(uuid);
DROP FUNCTION IF EXISTS public.certificate_admin_coupon_json(public.certificate_coupons);
DROP FUNCTION IF EXISTS public.certificate_entitlement_is_issuance_ready(uuid);
-- public.certificate_required_task_count(text, text) is a baseline helper
-- (migration 20261005000000) retained by the restored issue/reissue functions.
-- Do not drop it here.

-- 2. Remove triggers and their functions --------------------------------------
DROP TRIGGER IF EXISTS certificate_create_entitlement ON public.internships;
DROP FUNCTION IF EXISTS public.certificate_create_entitlement_after_internship_insert();
DROP TRIGGER IF EXISTS certificate_set_internship_cohort ON public.internships;
DROP FUNCTION IF EXISTS public.certificate_set_internship_cohort();

DROP TRIGGER IF EXISTS certificate_entitlements_guard ON public.certificate_entitlements;
DROP FUNCTION IF EXISTS public.certificate_entitlements_guard();
DROP TRIGGER IF EXISTS certificate_coupon_redemptions_immutable ON public.certificate_coupon_redemptions;
DROP FUNCTION IF EXISTS public.certificate_coupon_redemptions_immutable();
DROP TRIGGER IF EXISTS certificate_coupons_guard ON public.certificate_coupons;
DROP FUNCTION IF EXISTS public.certificate_coupons_guard();
DROP TRIGGER IF EXISTS certificate_payment_orders_guard ON public.certificate_payment_orders;
DROP FUNCTION IF EXISTS public.certificate_payment_orders_guard();
DROP TRIGGER IF EXISTS certificate_payment_events_immutable ON public.certificate_payment_events;
DROP FUNCTION IF EXISTS public.certificate_payment_events_immutable();

DROP FUNCTION IF EXISTS public.certificate_ensure_entitlement(uuid);
DROP FUNCTION IF EXISTS public.certificate_cohort_for_registration(timestamptz);

-- 3. Remove the server-managed cohort column and constraints ------------------
--    Must happen before dropping certificate_cohorts (internships has a FK to it).
ALTER TABLE public.internships
  DROP CONSTRAINT IF EXISTS internships_certificate_cohort_fkey;
ALTER TABLE public.internships
  DROP CONSTRAINT IF EXISTS internships_certificate_cohort_check;
ALTER TABLE public.internships
  DROP COLUMN IF EXISTS certificate_cohort;

-- 4. Drop new tables in dependency order --------------------------------------
DROP TABLE IF EXISTS public.certificate_payment_events;
DROP TABLE IF EXISTS public.certificate_payment_orders;
DROP TABLE IF EXISTS public.certificate_coupon_redemptions;
DROP TABLE IF EXISTS public.certificate_entitlements;
DROP TABLE IF EXISTS public.certificate_coupons;
DROP TABLE IF EXISTS public.certificate_cohorts;
DROP TABLE IF EXISTS public.certificate_pricing_policies;

-- 5. Restore pre-launch payment-free issuance functions ----------------------
--    (domain-aware task counts; no payment / coupon / entitlement gate)
CREATE OR REPLACE FUNCTION public.issue_certificate(p_internship_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_internship record;
  v_approved integer;
  v_required integer;
  v_code text;
BEGIN
  IF NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can issue certificates';
  END IF;

  SELECT i.*, d.slug AS domain_slug INTO v_internship
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = p_internship_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  IF v_internship.certificate_code IS NOT NULL AND v_internship.certificate_status = 'issued' THEN
    RETURN jsonb_build_object('error', 'Certificate already issued: ' || v_internship.certificate_code);
  END IF;

  SELECT count(*) INTO v_approved
    FROM public.submissions
    WHERE internship_id = p_internship_id AND status = 'approved';

  v_required := public.certificate_required_task_count(v_internship.domain_slug, v_internship.duration);
  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot issue certificate: % of % required tasks approved', v_approved, v_required;
  END IF;

  -- 122-bit CSPRNG identifier; never fall back to the old 8-hex (32-bit) form.
  v_code := 'YRNT-CERT-' || upper(replace(gen_random_uuid()::text, '-', ''));

  UPDATE public.internships
    SET certificate_code        = v_code,
        certificate_issued_at   = now(),
        certificate_released_by = v_admin_id,
        certificate_released_at = now(),
        certificate_status      = 'issued'
    WHERE id = p_internship_id;

  INSERT INTO public.certificate_audit_log (
    internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason
  )
  VALUES (p_internship_id, 'issued', v_admin_id, v_internship.certificate_code, v_code, 'Initial issue');

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE ALL ON FUNCTION public.issue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_certificate(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.reissue_certificate(p_internship_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_internship record;
  v_approved integer;
  v_required integer;
  v_code text;
BEGIN
  IF NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can reissue certificates';
  END IF;

  SELECT i.*, d.slug AS domain_slug INTO v_internship
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = p_internship_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  IF v_internship.certificate_status <> 'revoked' THEN
    RETURN jsonb_build_object('error', 'Certificate is not in revoked status (current: ' || v_internship.certificate_status || ')');
  END IF;

  SELECT count(*) INTO v_approved
    FROM public.submissions
    WHERE internship_id = p_internship_id AND status = 'approved';

  v_required := public.certificate_required_task_count(v_internship.domain_slug, v_internship.duration);
  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot reissue: only % of % required tasks are approved', v_approved, v_required;
  END IF;

  -- 122-bit CSPRNG identifier; never reuse a revoked code or the old 8-hex form.
  v_code := 'YRNT-CERT-' || upper(replace(gen_random_uuid()::text, '-', ''));

  UPDATE public.internships
    SET certificate_code          = v_code,
        certificate_issued_at     = now(),
        certificate_released_by   = v_admin_id,
        certificate_released_at   = now(),
        certificate_status        = 'issued',
        certificate_revoked_at    = NULL,
        certificate_revoked_by    = NULL,
        certificate_revoke_reason = NULL
    WHERE id = p_internship_id;

  INSERT INTO public.certificate_audit_log (
    internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason
  )
  VALUES (p_internship_id, 'reissued', v_admin_id, NULL, v_code, 'Re-issued after revocation');

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE ALL ON FUNCTION public.reissue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reissue_certificate(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
