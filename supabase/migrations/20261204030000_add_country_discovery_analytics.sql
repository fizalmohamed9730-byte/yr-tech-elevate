-- =============================================================================
-- ADD REGISTRATION ANALYTICS COLUMNS — country / discovery source
-- DATE: 2026-12-04
-- =============================================================================
-- ROOT CAUSE
--   20260916000000_add_registration_analytics_fields.sql (and the 20260917 /
--   20260918 follow-ups) were never applied to production, so
--   public.profiles.country / discovery_source / discovery_other do not exist.
--   The admin analytics query selects those columns and receives
--   PostgREST 42703 / PGRST204, so both charts render their "columns missing"
--   empty state.
--
-- SCOPE
--   * Adds the three columns only. Additive and idempotent.
--   * Does NOT modify auth triggers or functions (handle_new_user stays as-is).
--   * Does NOT touch existing rows (existing users keep NULL until re-saved).
--   * Does NOT change RLS, policies, grants, constraints, or other tables.
--   * Does NOT backfill or bulk-update any student record.
--
-- APPLY ORDER
--   Apply this migration BEFORE deploying the matching frontend change, so the
--   registration upsert can write the new columns without a 400.
-- =============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS discovery_source text,
  ADD COLUMN IF NOT EXISTS discovery_other text;

COMMENT ON COLUMN public.profiles.country IS 'Country selected during registration';
COMMENT ON COLUMN public.profiles.discovery_source IS 'How the user heard about YR NOVATECH';
COMMENT ON COLUMN public.profiles.discovery_other IS 'Free-text when discovery_source is Other';

-- Refresh PostgREST schema cache so the API exposes the columns immediately.
NOTIFY pgrst, 'reload schema';
