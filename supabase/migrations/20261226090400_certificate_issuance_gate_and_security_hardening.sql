-- =============================================================================
-- CERTIFICATE ISSUANCE GATE AND FINANCIAL SECURITY HARDENING
-- DATE: 2026-12-26
-- =============================================================================
-- PURPOSE
--   1. Replace issue_certificate(), revoke_certificate() and
--      reissue_certificate() so a certificate can only be issued/re-issued
--      when:
--        * the caller is an admin,
--        * every domain/duration-aware required task is approved, and
--        * the internship's certificate entitlement is settled (free legacy,
--          zero-payable policy, valid coupon waiver, or verified Cashfree
--          payment). Reissue after revocation NEVER charges again because the
--          settled entitlement is immutable.
--      Revocation is also defined here so the lifecycle is self-contained on
--      databases that predate the legacy revoke/reissue functions.
--      New identifiers use the full 32-hex-character random UUID (122 bits of
--      CSPRNG entropy): YRNT-CERT-<32 hex>. Historical YRN-CERT-XXXXXXXX and
--      YRNT-CERT-XXXXXXXX codes remain valid identifiers and are never
--      rewritten.
--   2. Remove the unsafe authenticated INSERT policy WITH CHECK (true) on
--      certificate_audit_log and revoke direct write access. Issuance RPCs are
--      SECURITY DEFINER and keep writing audit rows server-side.
--   3. Protect certificate lifecycle fields against direct student INSERTs as
--      well as UPDATEs. Browser roles can never create an already-issued or
--      self-chosen certificate row.
--   4. Enforce a unique index on certificate_code when one is not already
--      present (duplicate historical codes abort the migration safely).
--   5. Default-deny lock legacy certificate_payments and app_settings tables
--      when present. No rows are modified or deleted; historical financial
--      records are retained for audit/manual refund handling only.
--
-- PRODUCTION TOLERANCE
--   * Ensures the certificate lifecycle columns, audit table and required-task
--     helper exist before replacing the issuance functions, mirroring the
--     defensive pattern used by earlier migrations.
--   * Objects from the legacy payment system may be absent in production and
--     are handled dynamically with to_regclass checks.
--   * Idempotent and additive. No legacy rows or columns are dropped/rewritten.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Defensive prerequisites for issuance (safe on any database state)
-- -----------------------------------------------------------------------------
ALTER TABLE public.internships
  ADD COLUMN IF NOT EXISTS duration text NOT NULL DEFAULT '1 Month',
  ADD COLUMN IF NOT EXISTS certificate_code text,
  ADD COLUMN IF NOT EXISTS certificate_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_released_by uuid,
  ADD COLUMN IF NOT EXISTS certificate_released_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS certificate_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_revoked_by uuid,
  ADD COLUMN IF NOT EXISTS certificate_revoke_reason text;

-- Refuse to continue if historical rows already collide: a public verifier
-- cannot disambiguate two internships sharing one certificate_code.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.internships
     WHERE certificate_code IS NOT NULL
     GROUP BY certificate_code
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate non-null certificate_code values exist; resolve them before applying';
  END IF;
END $$;

-- Keep the verification identifier unique even on databases that added the
-- column without the original inline UNIQUE constraint.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_index i
      JOIN pg_attribute a
        ON a.attrelid = i.indrelid
       AND a.attnum = i.indkey[0]
     WHERE i.indrelid = 'public.internships'::regclass
       AND i.indisunique
       AND i.indnkeyatts = 1
       AND i.indpred IS NULL
       AND i.indexprs IS NULL
       AND a.attname = 'certificate_code'
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS internships_certificate_code_unique
      ON public.internships (certificate_code);
  END IF;
END $$;

-- Drop the legacy certificate trigger before the system backfill UPDATE below.
-- The legacy function rejected every non-admin caller, including postgres /
-- service-role maintenance, so an already-migrated database would otherwise
-- fail this backfill when certified rows exist. It is recreated below with
-- stronger protections (including domain_id / duration).
DROP TRIGGER IF EXISTS protect_certificate_fields ON public.internships;

UPDATE public.internships
  SET certificate_status = 'issued'
  WHERE certificate_code IS NOT NULL AND certificate_status = 'none';

-- Prevent students from forging or changing any certificate lifecycle field,
-- and from changing the inputs that determine eligibility / required task
-- counts. This applies on INSERT as well as UPDATE: the original RLS INSERT
-- policy lets a student create their own internship row, so an UPDATE-only
-- guard allowed a direct client INSERT with a self-chosen certificate_code,
-- certificate_status='issued' and certificate_issued_at.
--
-- A browser-created internship row is always reset to the clean unissued
-- defaults. service_role and direct database maintenance keep working; admins
-- keep full control.
CREATE OR REPLACE FUNCTION public.protect_certificate_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Only browser-facing roles are restricted. service_role and direct
  -- database maintenance keep working; admins keep full control.
  IF auth.role() IN ('authenticated', 'anon')
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.certificate_code := NULL;
      NEW.certificate_issued_at := NULL;
      NEW.certificate_released_by := NULL;
      NEW.certificate_released_at := NULL;
      NEW.certificate_status := 'none';
      NEW.certificate_revoked_at := NULL;
      NEW.certificate_revoked_by := NULL;
      NEW.certificate_revoke_reason := NULL;
      NEW.progress_percent := 0;
      RETURN NEW;
    END IF;

    IF NEW.student_id IS DISTINCT FROM OLD.student_id THEN
      RAISE EXCEPTION 'Students cannot modify student_id';
    END IF;
    IF NEW.domain_id IS DISTINCT FROM OLD.domain_id THEN
      RAISE EXCEPTION 'Students cannot modify domain_id';
    END IF;
    IF NEW.duration IS DISTINCT FROM OLD.duration THEN
      RAISE EXCEPTION 'Students cannot modify duration';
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
    IF NEW.progress_percent IS DISTINCT FROM OLD.progress_percent THEN
      RAISE EXCEPTION 'Students cannot modify progress_percent';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS protect_certificate_fields ON public.internships;
CREATE TRIGGER protect_certificate_fields
  BEFORE INSERT OR UPDATE ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.protect_certificate_fields();

-- Registration timestamp is used to derive the pricing cohort when an
-- internship exists without one yet (for example, a signup that omitted a
-- domain followed by completeStudentRegistration). Students must never be
-- able to rewrite profiles.created_at to move themselves into the free cohort.
-- On direct client INSERT, force the server clock and the student role.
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
    ELSIF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Students cannot modify created_at';
    ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Students cannot modify role';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS protect_profile_registration_fields ON public.profiles;
CREATE TRIGGER protect_profile_registration_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_registration_fields();

REVOKE ALL ON FUNCTION public.protect_certificate_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_profile_registration_fields() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.certificate_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_id uuid NOT NULL REFERENCES public.internships(id) ON DELETE CASCADE,
  action text NOT NULL,
  admin_id uuid NOT NULL,
  old_certificate_code text,
  new_certificate_code text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_certificate_audit_log_internship
  ON public.certificate_audit_log (internship_id);

ALTER TABLE public.certificate_audit_log ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.certificate_required_task_count(
  p_domain_slug text,
  p_duration text
)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_domain_slug IN ('artificial-intelligence', 'full-stack') AND p_duration = '1 Month' THEN 5
    WHEN p_domain_slug IN ('artificial-intelligence', 'full-stack') AND p_duration = '2 Months' THEN 7
    WHEN p_domain_slug IN ('artificial-intelligence', 'full-stack') AND p_duration = '3 Months' THEN 10
    WHEN p_duration = '1 Month' THEN 3
    WHEN p_duration = '2 Months' THEN 4
    ELSE 5
  END;
$$;

REVOKE ALL ON FUNCTION public.certificate_required_task_count(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.certificate_required_task_count(text, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Entitlement issuance readiness (internal helper)
--    Only a settled entitlement authorizes issuance. A payable entitlement,
--    missing entitlement, coupon row state or legacy payment row can never
--    authorize issuance.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_entitlement_is_issuance_ready(
  p_internship_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT (e.status = 'settled')
      FROM public.certificate_entitlements e
     WHERE e.internship_id = p_internship_id
  ), false);
$$;

REVOKE ALL ON FUNCTION public.certificate_entitlement_is_issuance_ready(uuid) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. issue_certificate(): admin-only, domain-aware, entitlement-gated
-- -----------------------------------------------------------------------------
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
  IF v_admin_id IS NULL OR NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can issue certificates' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT i.*, d.slug AS domain_slug
    INTO v_internship
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = p_internship_id
    FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  IF v_internship.certificate_code IS NOT NULL
     AND v_internship.certificate_status = 'issued' THEN
    RETURN jsonb_build_object('error', 'Certificate already issued: ' || v_internship.certificate_code);
  END IF;

  SELECT count(*) INTO v_approved
    FROM public.submissions
    WHERE internship_id = p_internship_id
      AND status = 'approved';

  v_required := public.certificate_required_task_count(
    v_internship.domain_slug,
    v_internship.duration
  );

  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot issue certificate: % of % required tasks approved', v_approved, v_required;
  END IF;

  PERFORM public.certificate_ensure_entitlement(p_internship_id);

  IF NOT public.certificate_entitlement_is_issuance_ready(p_internship_id) THEN
    RETURN jsonb_build_object(
      'error', 'Certificate fee is not settled. Complete the INR 99 payment or apply a valid coupon before issuing.',
      'error_code', 'CERTIFICATE_FEE_NOT_SETTLED'
    );
  END IF;

  -- Full random UUID (32 hex chars, 122 bits from the server CSPRNG), not a
  -- truncated 8-hex (32-bit) value that could be enumerated. A unique-index
  -- collision retries with a fresh UUID inside the same transaction.
  LOOP
    v_code := 'YRNT-CERT-' || upper(replace(gen_random_uuid()::text, '-', ''));
    BEGIN
      UPDATE public.internships
        SET certificate_code        = v_code,
            certificate_issued_at   = now(),
            certificate_released_by = v_admin_id,
            certificate_released_at = now(),
            certificate_status      = 'issued'
        WHERE id = p_internship_id;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      -- Retry with a newly generated code.
    END;
  END LOOP;

  INSERT INTO public.certificate_audit_log (
    internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason
  )
  VALUES (
    p_internship_id, 'issued', v_admin_id, v_internship.certificate_code, v_code, 'Initial issue'
  );

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE ALL ON FUNCTION public.issue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_certificate(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. revoke_certificate(): admin-only, audited, defined here as well so the
--    lifecycle is complete on databases that predate the legacy revoke RPC.
--    Revocation clears the active code so every public lookup returns
--    "Invalid Certificate"; the old code and reason stay in the audit log.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_certificate(
  p_internship_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_internship record;
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF v_admin_id IS NULL OR NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can revoke certificates' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_reason = '' THEN
    RAISE EXCEPTION 'Revocation reason is required';
  END IF;

  SELECT i.*
    INTO v_internship
    FROM public.internships i
    WHERE i.id = p_internship_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  IF v_internship.certificate_status <> 'issued' THEN
    RETURN jsonb_build_object(
      'error',
      'Certificate is not in issued status (current: ' || v_internship.certificate_status || ')'
    );
  END IF;

  IF v_internship.certificate_code IS NULL THEN
    RETURN jsonb_build_object('error', 'Certificate has no active identifier to revoke');
  END IF;

  UPDATE public.internships
    SET certificate_status      = 'revoked',
        certificate_revoked_at  = now(),
        certificate_revoked_by  = v_admin_id,
        certificate_revoke_reason = v_reason,
        certificate_code        = NULL,
        certificate_issued_at   = NULL,
        certificate_released_by = NULL,
        certificate_released_at = NULL
    WHERE id = p_internship_id;

  INSERT INTO public.certificate_audit_log (
    internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason
  )
  VALUES (
    p_internship_id, 'revoked', v_admin_id, v_internship.certificate_code, NULL, v_reason
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Certificate revoked',
    'revoked_at', now()::text,
    'revoked_by', v_admin_id::text,
    'reason', v_reason
  );
END $$;

REVOKE ALL ON FUNCTION public.revoke_certificate(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_certificate(uuid, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. reissue_certificate(): admin-only, domain-aware, entitlement-gated
--    Once settled, an entitlement stays settled forever, so a revoked
--    certificate can always be re-issued (task approval permitting) without a
--    second payment or coupon.
-- -----------------------------------------------------------------------------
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
  IF v_admin_id IS NULL OR NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can reissue certificates' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT i.*, d.slug AS domain_slug
    INTO v_internship
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = p_internship_id
    FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  IF v_internship.certificate_status <> 'revoked' THEN
    RETURN jsonb_build_object(
      'error',
      'Certificate is not in revoked status (current: ' || v_internship.certificate_status || ')'
    );
  END IF;

  SELECT count(*) INTO v_approved
    FROM public.submissions
    WHERE internship_id = p_internship_id
      AND status = 'approved';

  v_required := public.certificate_required_task_count(
    v_internship.domain_slug,
    v_internship.duration
  );

  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot reissue: only % of % required tasks are approved', v_approved, v_required;
  END IF;

  PERFORM public.certificate_ensure_entitlement(p_internship_id);

  IF NOT public.certificate_entitlement_is_issuance_ready(p_internship_id) THEN
    RETURN jsonb_build_object(
      'error', 'Certificate fee is not settled. Complete the INR 99 payment or apply a valid coupon before re-issuing.',
      'error_code', 'CERTIFICATE_FEE_NOT_SETTLED'
    );
  END IF;

  -- Same 122-bit CSPRNG identifier as issue_certificate; the revoked code is
  -- never reused.
  LOOP
    v_code := 'YRNT-CERT-' || upper(replace(gen_random_uuid()::text, '-', ''));
    BEGIN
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
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      -- Retry with a newly generated code.
    END;
  END LOOP;

  INSERT INTO public.certificate_audit_log (
    internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason
  )
  VALUES (
    p_internship_id, 'reissued', v_admin_id, NULL, v_code, 'Re-issued after revocation'
  );

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE ALL ON FUNCTION public.reissue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reissue_certificate(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. Harden certificate_audit_log
--   * Admin-only SELECT policy remains.
--   * Unsafe INSERT WITH CHECK (true) policy is removed.
--   * Clients lose INSERT/UPDATE/DELETE/TRUNCATE; SECURITY DEFINER issuance
--     RPCs and service_role continue to write audit rows.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins read certificate audit log" ON public.certificate_audit_log;
CREATE POLICY "Admins read certificate audit log" ON public.certificate_audit_log
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Service inserts certificate audit log" ON public.certificate_audit_log;

REVOKE ALL ON TABLE public.certificate_audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.certificate_audit_log TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.certificate_audit_log TO service_role';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 7. Lock legacy financial tables (when present) down to service_role only.
--    All historical rows remain intact and readable by server tooling; no
--    student or admin browser session can read or write them directly.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['certificate_payments', 'app_settings']
  LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_table);
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', v_table);
      END IF;
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF to_regclass('public.certificate_payments') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Students view own payments" ON public.certificate_payments;
    DROP POLICY IF EXISTS "Students submit own payments" ON public.certificate_payments;
    DROP POLICY IF EXISTS "Students retry own rejected payments" ON public.certificate_payments;
    DROP POLICY IF EXISTS "Admins manage certificate payments" ON public.certificate_payments;
  END IF;

  IF to_regclass('public.app_settings') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Anyone can read app settings" ON public.app_settings;
    DROP POLICY IF EXISTS "Admins manage app settings" ON public.app_settings;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
