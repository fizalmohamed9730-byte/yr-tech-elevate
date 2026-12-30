-- =============================================================================
-- ROLLBACK: JANUARY 2027 CERTIFICATE ISSUANCE SAFEGUARD
-- DATE: 2026-12-30
-- =============================================================================
-- SAFETY
--   Drops only the safeguard trigger and its guard function.
--   Does NOT modify, revoke, reissue, or delete any certificate, internship,
--   audit log, submission, profile, or payment/community record.
--
-- WARNING
--   After this rollback, new 2027 certificates can be issued/re-issued through
--   direct table writes again until the complete payment gate is deployed.
--   Execute only with explicit owner approval after verifying the complete
--   six-migration payment gate (or during an approved incident rollback).
-- =============================================================================

BEGIN;

DROP TRIGGER IF EXISTS safeguard_2027_certificate_issuance ON public.internships;
DROP FUNCTION IF EXISTS public.safeguard_2027_certificate_issuance();

COMMIT;

NOTIFY pgrst, 'reload schema';
