-- =============================================================================
-- PROTECT THE AUTHORITATIVE INTERNSHIP REGISTRATION TIMESTAMP
-- DATE: 2026-12-30
-- =============================================================================
-- PURPOSE
--   public.internships.created_at is the authoritative original internship
--   registration timestamp used by certificate cohort eligibility:
--     * before 2027-01-01 Asia/Kolkata -> free legacy cohort
--     * 2027-01-01 through 2027-12-31 Asia/Kolkata -> paid 2027 cohort
--     * on/after 2028-01-01 Asia/Kolkata -> free 2028 cohort
--
--   Existing RLS policies let a student update their own internship row and
--   insert their own internship row when signup did not create one. Without
--   this trigger a student could rewrite created_at to choose a free cohort.
--   This migration is intentionally independent of the unapplied certificate
--   payment/pricing migrations (2026122609*) and only protects the timestamp.
--
-- SAFETY
--   * Does not add payment tables, payment RPCs, certificate_cohort columns,
--     or change any student-visible certificate/payment behavior.
--   * Does not rewrite or delete existing data.
--   * Does not change student permissions for fields other than created_at.
--   * Idempotent: safe to re-run.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.protect_internship_registration_timestamp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Browser-facing roles must never choose their own registration time.
    -- Service-role/maintenance inserts keep their explicit or default value.
    IF auth.role() IN ('authenticated', 'anon')
       AND NOT public.has_role(auth.uid(), 'admin') THEN
      NEW.created_at := now();
    ELSIF NEW.created_at IS NULL THEN
      NEW.created_at := now();
    END IF;
    RETURN NEW;
  END IF;

  -- The original registration timestamp is immutable after creation. This
  -- survives profile edits, internship status/progress updates, certificate
  -- issuance, revocation and re-issue (all of which update the same row).
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'internship registration timestamp is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.protect_internship_registration_timestamp()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_internship_registration_timestamp ON public.internships;
CREATE TRIGGER protect_internship_registration_timestamp
  BEFORE INSERT OR UPDATE ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.protect_internship_registration_timestamp();

-- =============================================================================
-- VERIFICATION (run read-only after applying; record output outside prod)
-- =============================================================================
-- 1. Trigger exists, is enabled, and fires BEFORE INSERT OR UPDATE:
--    SELECT tgname, tgenabled, pg_get_triggerdef(oid)
--      FROM pg_trigger
--     WHERE tgrelid = 'public.internships'::regclass
--       AND tgname = 'protect_internship_registration_timestamp';
--
-- 2. Function is SECURITY DEFINER, pins search_path, and browser roles cannot
--    execute it directly:
--    SELECT p.prosecdef, p.proconfig,
--           has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
--           has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
--      FROM pg_proc p
--      JOIN pg_namespace n ON n.oid = p.pronamespace
--     WHERE n.nspname = 'public'
--       AND p.proname = 'protect_internship_registration_timestamp';
--
-- 3. Existing rows were not rewritten. Snapshot before applying and compare:
--    SELECT count(*) AS internships,
--           count(*) FILTER (WHERE created_at IS NULL) AS missing_created_at,
--           min(created_at) AS earliest_created_at,
--           max(created_at) AS latest_created_at,
--           md5(string_agg(id::text || ':' || created_at::text, ',' ORDER BY id)) AS timestamp_fingerprint
--      FROM public.internships;
--
-- 4. Staging behavioral checks (student and admin JWTs via PostgREST):
--    * Student INSERT with an explicit historical created_at stores now().
--    * Student UPDATE of created_at fails with
--      'internship registration timestamp is immutable'.
--    * Student UPDATE of non-timestamp columns still succeeds.
--    * Admin issue/revoke/reissue certificate workflows still succeed.
--
-- ROLLBACK (explicit owner approval only; no row data is changed)
-- =============================================================================
-- Execute either the equivalent statements below or
-- supabase/rollback/20261230000000_protect_internship_registration_timestamp_rollback.sql:
--
--   BEGIN;
--     DROP TRIGGER IF EXISTS protect_internship_registration_timestamp ON public.internships;
--     DROP FUNCTION IF EXISTS public.protect_internship_registration_timestamp();
--   COMMIT;
--   NOTIFY pgrst, 'reload schema';
--
-- Rolling this back reopens direct student UPDATE of internships.created_at
-- through the existing RLS policy. Do not roll back while cohort-gated payment
-- code is deployed unless it is part of an approved incident rollback. If the
-- six 2026122609* payment migrations are also applied, their
-- certificate_set_internship_cohort trigger continues to reject created_at
-- changes; dropping this standalone protection then removes only the
-- Release-A layer.
