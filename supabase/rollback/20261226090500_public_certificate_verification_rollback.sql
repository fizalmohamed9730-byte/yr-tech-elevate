-- =============================================================================
-- PRE-LIVE ROLLBACK: PUBLIC CERTIFICATE VERIFICATION (QR)
-- DATE: 2026-12-26
-- =============================================================================
-- Reverts 20261226090500_public_certificate_verification.sql.
--
--   * Drops only the public verification RPC. No table, column or row is
--     touched, so certificate lifecycle records and audit history are intact.
--   * Revert the application code changes (public /verify page/API and QR
--     payload) together with this rollback before launch.
-- =============================================================================

DROP FUNCTION IF EXISTS public.verify_certificate(text);
