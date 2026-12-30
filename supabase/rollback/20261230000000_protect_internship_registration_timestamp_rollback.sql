-- =============================================================================
-- ROLLBACK: PROTECT THE AUTHORITATIVE INTERNSHIP REGISTRATION TIMESTAMP
-- DATE: 2026-12-30
-- =============================================================================
-- Reverts only supabase/migrations/20261230000000_protect_internship_registration_timestamp.sql.
--
-- SAFETY
--   * Drops the trigger and its function only.
--   * Does not update, delete, or rewrite any internship, profile or submission
--     row; all recorded created_at values remain as stored.
--   * Does not touch the six certificate-payment migrations or any payment
--     table, RPC, column or entitlement.
--
-- WARNING
--   * After rollback, the existing student RLS UPDATE policy can change
--     internships.created_at again. Run only with explicit owner approval and
--     not while cohort-gated payment/eligibility code depends on this guard.
--   * If the 2026122609* payment migrations are applied, their
--     certificate_set_internship_cohort trigger still rejects created_at
--     changes. This rollback removes only the standalone Release-A protection.
-- =============================================================================

BEGIN;

DROP TRIGGER IF EXISTS protect_internship_registration_timestamp ON public.internships;
DROP FUNCTION IF EXISTS public.protect_internship_registration_timestamp();

COMMIT;

NOTIFY pgrst, 'reload schema';
