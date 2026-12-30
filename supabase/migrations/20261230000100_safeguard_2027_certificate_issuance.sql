-- =============================================================================
-- JANUARY 2027 CERTIFICATE ISSUANCE SAFEGUARD
-- DATE: 2026-12-30
-- =============================================================================
-- PURPOSE
--   The complete certificate payment system (2026122609*) is not deployed to
--   production yet. Until it is, no NEW certificate may be issued or re-issued
--   for an internship registered during the 2027 calendar year in
--   Asia/Kolkata time.
--
--   This is a temporary, database-enforced safeguard:
--     * Pre-2027 registrations keep the original free issue/reissue workflow.
--     * 2028+ registrations keep the original free workflow.
--     * 2027 registrations can still register, update their internship, submit
--       tasks, and keep any already-issued certificate and its current ID.
--     * Any attempt to set/replace certificate fields on a 2027 registration
--       fails at the public.internships table boundary. This covers the admin
--       issue_certificate()/reissue_certificate() RPCs, direct admin table
--       updates allowed by RLS, service-role writes, and browser INSERTs.
--     * A missing/unusable registration timestamp fails closed with a
--       retryable error instead of granting free certificate access.
--     * Once the complete payment gate function
--       public.certificate_entitlement_is_issuance_ready(uuid) exists, this
--       trigger defers to that function. Coupon-waived and paid settled
--       entitlements can therefore issue/re-issue normally, while unpaid 2027
--       entitlements stay blocked.
--
-- SCHEMA COMPATIBILITY
--   Production's certificate schema may not contain the optional legacy
--   revocation column public.internships.certificate_status (or the related
--   certificate_revoked_* / certificate_audit_log objects). This migration is
--   therefore compatible with BOTH:
--     * production-observed schema: certificate_code, certificate_issued_at,
--       certificate_released_by, certificate_released_at only; and
--     * the full local/legacy schema that also has certificate_status and
--       revocation fields.
--   The trigger reads row fields through to_jsonb(NEW)/to_jsonb(OLD), so a
--   missing optional column is never referenced at runtime and cannot break
--   registration/UPDATE statements. certificate_status is only consulted when
--   that column actually exists; its absence does not weaken the 2027 block
--   because every certificate identity/release field is still guarded.
--
-- DEPENDENCY
--   Apply 20261230000000_protect_internship_registration_timestamp.sql first.
--   This migration refuses to install unless that trigger is present and all
--   columns this guard reads unconditionally exist on public.internships. It
--   fails safely at application time instead of installing a trigger that
--   throws during student registration. On UPDATE the guard also reads
--   OLD.created_at and rejects any timestamp change, so it never classifies
--   from profiles.created_at or browser-supplied dates.
--
-- SAFETY
--   * Does not add payment tables, coupons, entitlements, orders, or Cashfree
--     configuration; it does not enable payments.
--   * Does not add, drop, or require certificate_status or any other schema
--     column. A missing optional status column does not block installation.
--   * Does not rewrite, revoke, or delete existing certificates/internships.
--   * Does not change student, task, submission, or community data.
--   * Idempotent: safe to re-run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Fail-safe dependency checks (application time, before any trigger exists)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_trigger t
     WHERE t.tgrelid = 'public.internships'::regclass
       AND t.tgname = 'protect_internship_registration_timestamp'
       AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION
      'Apply 20261230000000_protect_internship_registration_timestamp.sql before the 2027 certificate safeguard';
  END IF;
END $$;

DO $$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(c.col, ', ' ORDER BY c.col)
    INTO v_missing
  FROM unnest(ARRAY[
    'id',
    'created_at',
    'certificate_code',
    'certificate_issued_at',
    'certificate_released_by',
    'certificate_released_at'
  ]) AS c(col)
  WHERE NOT EXISTS (
    SELECT 1
      FROM pg_attribute a
     WHERE a.attrelid = 'public.internships'::regclass
       AND a.attname = c.col
       AND a.attnum > 0
       AND NOT a.attisdropped
  );

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION
      'Cannot install 2027 certificate safeguard: public.internships is missing required column(s): %. Reconcile the prerequisite schema before applying 20261230000100_safeguard_2027_certificate_issuance.sql.',
      v_missing;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Guard function
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.safeguard_2027_certificate_issuance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_registered_at timestamptz;
  v_is_activation boolean := false;
  v_gate_exists boolean := false;
  v_issuance_ready boolean := false;
  v_new jsonb;
  v_old jsonb;
BEGIN
  v_new := to_jsonb(NEW);

  IF TG_OP = 'INSERT' THEN
    -- Any certificate identity/release field supplied on a fresh row is
    -- treated as issuance. certificate_status is optional and is read only
    -- when the column exists (to_jsonb omits absent columns).
    v_is_activation :=
      COALESCE(v_new->>'certificate_status' = 'issued', false)
      OR v_new->>'certificate_code' IS NOT NULL
      OR v_new->>'certificate_issued_at' IS NOT NULL
      OR v_new->>'certificate_released_by' IS NOT NULL
      OR v_new->>'certificate_released_at' IS NOT NULL;
  ELSE
    v_old := to_jsonb(OLD);

    -- The original registration timestamp is immutable. This duplicates the
    -- standalone timestamp trigger as defense in depth and guarantees the
    -- guard always classifies from the original row's timestamp.
    IF v_new->'created_at' IS DISTINCT FROM v_old->'created_at' THEN
      RAISE EXCEPTION 'internship registration timestamp is immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    -- A new/rotated certificate identifier or a newly populated certificate
    -- lifecycle/release field is issuance. Clearing fields (revocation) is
    -- allowed. Fields are compared through jsonb so absent optional columns
    -- never cause a runtime column error.
    v_is_activation :=
      (v_new->>'certificate_code' IS NOT NULL
       AND v_new->'certificate_code' IS DISTINCT FROM v_old->'certificate_code')
      OR (v_new->>'certificate_issued_at' IS NOT NULL
          AND v_new->'certificate_issued_at' IS DISTINCT FROM v_old->'certificate_issued_at')
      OR (v_new->>'certificate_released_by' IS NOT NULL
          AND v_new->'certificate_released_by' IS DISTINCT FROM v_old->'certificate_released_by')
      OR (v_new->>'certificate_released_at' IS NOT NULL
          AND v_new->'certificate_released_at' IS DISTINCT FROM v_old->'certificate_released_at');

    -- Optional legacy/future revocation schema: an issue/reactivation status
    -- transition is issuance too. The narrow exception is the future
    -- 20261226090400 migration's backfill, which flips status none -> issued
    -- on a row whose pre-existing non-null certificate_code does not change;
    -- that preserves an existing certificate rather than issuing a new one.
    -- When certificate_status is absent this block is skipped entirely.
    IF (v_new ? 'certificate_status') THEN
      IF COALESCE(v_new->>'certificate_status' = 'issued', false)
         AND (v_old->>'certificate_status') IS DISTINCT FROM 'issued' THEN
        IF NOT (
          COALESCE(v_old->>'certificate_status' = 'none', false)
          AND v_new->>'certificate_code' IS NOT NULL
          AND v_old->>'certificate_code' IS NOT NULL
          AND v_new->'certificate_code' IS NOT DISTINCT FROM v_old->'certificate_code'
        ) THEN
          v_is_activation := true;
        END IF;
      END IF;
    END IF;
  END IF;

  -- Registration, task progress, status, offer-letter, email-tracking, and
  -- non-certificate updates are never blocked by this safeguard.
  IF NOT v_is_activation THEN
    RETURN NEW;
  END IF;

  -- Browser clients cannot forge certificate fields on a fresh internship row
  -- or mutate them into a certificate activation on update. Admins and
  -- service-role/database maintenance continue through the cohort check below.
  IF auth.role() IN ('authenticated', 'anon')
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins can issue certificates'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Never infer a registration date. The timestamp trigger has already set
  -- now() for ordinary inserts; if the authoritative timestamp is still
  -- missing/non-finite, fail closed instead of granting either free cohort.
  IF TG_OP = 'INSERT' THEN
    v_registered_at := NEW.created_at;
  ELSE
    v_registered_at := OLD.created_at;
  END IF;

  IF v_registered_at IS NULL OR NOT isfinite(v_registered_at) THEN
    RAISE EXCEPTION
      'CERTIFICATE_COHORT_UNAVAILABLE: We could not verify the internship registration date, so certificate release is paused. Registration, internship tasks, and prior certificates are unaffected. Please retry later.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Pre-2027 and 2028+ registrations remain free under the existing workflow.
  IF (v_registered_at AT TIME ZONE 'Asia/Kolkata') < TIMESTAMP '2027-01-01 00:00:00'
     OR (v_registered_at AT TIME ZONE 'Asia/Kolkata') >= TIMESTAMP '2028-01-01 00:00:00' THEN
    RETURN NEW;
  END IF;

  -- 2027 cohort: only the complete, verified payment gate may authorize a new
  -- certificate/reissue. The function check is dynamic so this migration can
  -- be applied safely before the six 2026122609* migrations exist.
  v_gate_exists :=
    to_regprocedure('public.certificate_entitlement_is_issuance_ready(uuid)') IS NOT NULL;

  IF v_gate_exists THEN
    EXECUTE 'SELECT public.certificate_entitlement_is_issuance_ready($1)'
      INTO v_issuance_ready
      USING NEW.id;

    IF COALESCE(v_issuance_ready, false) THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION
      'CERTIFICATE_FEE_NOT_SETTLED: Certificate fee is not settled. Complete the INR 99 payment or apply a valid coupon before issuing.'
      USING ERRCODE = 'P0001';
  END IF;

  RAISE EXCEPTION
    'CERTIFICATE_2027_PAYMENT_NOT_READY: Certificate release for 2027 registrations is temporarily paused until payment verification is available. Registration, internship tasks, and prior certificates are unaffected. Please retry later.'
    USING ERRCODE = 'P0001';
END $$;

REVOKE ALL ON FUNCTION public.safeguard_2027_certificate_issuance()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS safeguard_2027_certificate_issuance ON public.internships;
CREATE TRIGGER safeguard_2027_certificate_issuance
  BEFORE INSERT OR UPDATE ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.safeguard_2027_certificate_issuance();

NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- VERIFICATION (run read-only after applying; record output outside prod)
-- =============================================================================
-- 1. Trigger exists, is enabled, and fires BEFORE INSERT OR UPDATE:
--    SELECT tgname, tgenabled, pg_get_triggerdef(oid)
--      FROM pg_trigger
--     WHERE tgrelid = 'public.internships'::regclass
--       AND tgname = 'safeguard_2027_certificate_issuance';
--
-- 2. Guard function is SECURITY DEFINER, pins search_path, and browser roles
--    cannot execute it directly:
--    SELECT p.prosecdef, p.proconfig,
--           has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
--           has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
--      FROM pg_proc p
--      JOIN pg_namespace n ON n.oid = p.pronamespace
--     WHERE n.nspname = 'public'
--       AND p.proname = 'safeguard_2027_certificate_issuance';
--
-- 3. No existing certificate was rewritten. Snapshot before applying and compare:
--    SELECT count(*) AS internships,
--           count(*) FILTER (WHERE certificate_code IS NOT NULL) AS issued_certificates,
--           md5(string_agg(
--             id::text || ':' || coalesce(created_at::text, '') || ':' ||
--             coalesce(certificate_code, '') || ':' || coalesce(certificate_issued_at::text, '') || ':' ||
--             coalesce(certificate_released_by::text, '') || ':' || coalesce(certificate_released_at::text, ''),
--             ',' ORDER BY id
--           )) AS certificate_fingerprint
--      FROM public.internships;
--
-- 4. Staging behavioral checks (student/admin JWTs and service role):
--    * Existing 2026/earlier certificate downloads, IDs, and admin issue/reissue
--      still succeed.
--    * 2027 student registration, task submissions, and non-certificate
--      internship updates still succeed.
--    * Admin issue_certificate() / reissue_certificate() for 2027 fails with
--      CERTIFICATE_2027_PAYMENT_NOT_READY before the payment gate exists.
--    * Direct admin UPDATE of certificate_code/certificate_issued_at/
--      certificate_released_by/certificate_released_at for a 2027 row fails
--      with the same recoverable error; if certificate_status exists, an
--      issue/reactivation transition fails too.
--    * Student/service INSERT with certificate fields on a 2027 row is blocked;
--      a plain registration INSERT is allowed.
--    * A 2027 row with created_at IS NULL cannot activate a certificate and
--      fails with CERTIFICATE_COHORT_UNAVAILABLE.
--    * 2028+ admin issue/reissue remains free and succeeds.
--    * After applying all six 2026122609* migrations, a settled paid/coupon
--      entitlement allows issue/reissue, while an unsettled 2027 entitlement
--      fails with CERTIFICATE_FEE_NOT_SETTLED.
--
-- ROLLBACK (explicit owner approval only; no row data is changed)
-- =============================================================================
-- Execute either the equivalent statements below or
-- supabase/rollback/20261230000100_safeguard_2027_certificate_issuance_rollback.sql:
--
--   BEGIN;
--     DROP TRIGGER IF EXISTS safeguard_2027_certificate_issuance ON public.internships;
--     DROP FUNCTION IF EXISTS public.safeguard_2027_certificate_issuance();
--   COMMIT;
--   NOTIFY pgrst, 'reload schema';
--
-- Removing this safeguard reopens new 2027 certificate issuance through direct
-- table writes. Only remove it after the complete payment gate is deployed and
-- independently verified, or during an explicitly approved incident rollback.
-- Keeping it after the final gate is deployed is safe: it defers to
-- certificate_entitlement_is_issuance_ready(uuid) and adds table-level
-- enforcement for direct admin/service-role updates.
