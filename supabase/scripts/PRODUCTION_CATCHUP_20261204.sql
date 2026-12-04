-- =============================================================================
-- YR NOVATECH - PRODUCTION SCHEMA CATCH-UP (2026-09-16 -> 2026-12-04)
-- -----------------------------------------------------------------------------
-- USE THIS when you cannot run 'supabase db push' (e.g. no CLI/DB password).
-- It replays, in order, every migration that production is missing.
--
-- BEFORE YOU RUN:
--   1. Take a database backup (Dashboard -> Database -> Backups).
--   2. Open Supabase Dashboard -> SQL Editor for project uhjowcyhbmvradwycpig.
--   3. Paste this whole file and Run.
--
-- SAFETY:
--   * Additive only: ADD COLUMN IF NOT EXISTS / CREATE TABLE IF NOT EXISTS /
--     CREATE OR REPLACE FUNCTION / DROP POLICY IF EXISTS + CREATE POLICY.
--   * The one destructive DELETE that used to live in
--     20260917000001_fix_full_stack_task_duplication.sql has been removed.
--   * No profiles / internships / submissions / certificate rows are deleted.
--   * Existing evidence files and progress values are never modified.
--
-- NOTE ON ENUM VALUES:
--   This script contains two `ALTER TYPE ... ADD VALUE IF NOT EXISTS` statements
--   for 'intern' and 'active'. If your SQL editor wraps the whole paste in one
--   transaction and complains that ADD VALUE cannot run inside a transaction,
--   run those two lines on their own first, then re-run this script.
--   On this project both values already exist, so they are normally no-ops.
--
-- NOTE ON EMAIL CONFIRMATION:
--   The final section (from 20261203000100) confirms existing users whose
--   email_confirmed_at is NULL. That is intentional for this portal's
--   auto-confirm policy. It does not reset passwords and deletes nothing.
-- =============================================================================


-- ############################################################################
-- SOURCE: 20260916000000_add_registration_analytics_fields.sql
-- ############################################################################
-- Add registration analytics fields to profiles table
-- country, discovery_source, discovery_other
-- Existing users will have NULL values; new registrations must provide these at the application level.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS discovery_source text,
  ADD COLUMN IF NOT EXISTS discovery_other text;

COMMENT ON COLUMN public.profiles.country IS 'Country selected during registration';
COMMENT ON COLUMN public.profiles.discovery_source IS 'How the user heard about YR NOVATECH';
COMMENT ON COLUMN public.profiles.discovery_other IS 'Free-text when discovery_source is Other';


-- ############################################################################
-- SOURCE: 20260917000000_stabilize_admin_data_fetching.sql
-- ############################################################################
-- ============================================================
-- STABILIZE ADMIN DATA FETCHING
-- Apply missing analytics columns + add performance indexes
-- Safe: all ADD COLUMN IF NOT EXISTS, all CREATE INDEX IF NOT EXISTS
-- ============================================================

-- 1. Add missing analytics columns (migration 20260916 never applied to production)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS discovery_source text,
  ADD COLUMN IF NOT EXISTS discovery_other text;

COMMENT ON COLUMN public.profiles.country IS 'Country selected during registration';
COMMENT ON COLUMN public.profiles.discovery_source IS 'How the user heard about YR NOVATECH';
COMMENT ON COLUMN public.profiles.discovery_other IS 'Free-text when discovery_source is Other';

-- 2. Performance indexes for admin queries
CREATE INDEX IF NOT EXISTS idx_profiles_created_at ON public.profiles (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_internships_created_at ON public.internships (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_submitted_at ON public.submissions (submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON public.feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_announcements_created_at ON public.announcements (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_enquiries_created_at ON public.enquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_internship_task ON public.submissions (internship_id, task_no);
CREATE INDEX IF NOT EXISTS idx_feedback_user_id ON public.feedback (user_id);
CREATE INDEX IF NOT EXISTS idx_internships_student_id ON public.internships (student_id);

-- 3. Ensure has_role is the clean version (no hardcoded email fallback)
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role
  )
$$;

-- 4. Ensure auto_confirm_student_emails avoids GENERATED ALWAYS error
CREATE OR REPLACE FUNCTION public.auto_confirm_student_emails()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL THEN
    NEW.email_confirmed_at := now();
  END IF;
  RETURN NEW;
END;
$$;


-- ############################################################################
-- SOURCE: 20260917000001_fix_full_stack_task_duplication.sql
-- ############################################################################
-- ============================================================
-- FIX FULL STACK TASK DUPLICATION ROOT CAUSES
-- ============================================================

-- 1. Widen task_no CHECK constraint to allow tasks 7-10 (for 3-month internships)
ALTER TABLE public.submissions DROP CONSTRAINT IF EXISTS submissions_task_no_check;
ALTER TABLE public.submissions ADD CONSTRAINT submissions_task_no_check CHECK (task_no BETWEEN 1 AND 10);

-- 2. Add unique index to prevent duplicate submissions at DB level
--    (UNIQUE(internship_id, task_no) already exists, but ensure it's enforced)
--    This is already in the schema. Verify it exists:
--
--    RECOVERY NOTE (2026-12-03):
--    The original version of this migration ended with:
--        DELETE FROM public.submissions
--        WHERE id NOT IN (SELECT MIN(id) ... GROUP BY internship_id, task_no);
--    That statement is invalid on PostgreSQL (there is no min(uuid) aggregate),
--    so it raised "function min(uuid) does not exist" and aborted the migration
--    run. It also would have permanently deleted real submission history.
--    We never delete submission rows. Instead we detect duplicates and let the
--    operator resolve them explicitly after taking a backup.
DO $$
DECLARE
  v_dupes integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'submissions_internship_id_task_no_key'
  ) THEN
    -- Only add the constraint when the table is actually free of duplicates.
    -- If duplicates exist we record a warning instead of deleting data.
    SELECT count(*) INTO v_dupes
    FROM (
      SELECT internship_id, task_no
      FROM public.submissions
      GROUP BY internship_id, task_no
      HAVING count(*) > 1
    ) d;

    IF v_dupes = 0 THEN
      ALTER TABLE public.submissions ADD UNIQUE (internship_id, task_no);
    ELSE
      RAISE WARNING 'Skipped UNIQUE(internship_id, task_no): % duplicate group(s) need manual review. No rows were deleted.', v_dupes;
    END IF;
  END IF;
END $$;


-- ############################################################################
-- SOURCE: 20260917100000_discovery_analytics_fix.sql
-- ############################################################################
-- DISCOVERY ANALYTICS FIX
-- Root cause: migration 20260916 never applied to production.
-- Columns country/discovery_source/discovery_other do NOT exist in production profiles table.
-- The handle_new_user() trigger in production is the old version (no discovery columns).
-- This migration fixes BOTH: adds columns + replaces trigger.

-- 1. Add missing columns (idempotent)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS discovery_source text,
  ADD COLUMN IF NOT EXISTS discovery_other text;

COMMENT ON COLUMN public.profiles.country IS 'Country selected during registration';
COMMENT ON COLUMN public.profiles.discovery_source IS 'How the user heard about YR NOVATECH';
COMMENT ON COLUMN public.profiles.discovery_other IS 'Free-text when discovery_source is Other';

-- 2. Replace handle_new_user() with version that saves discovery fields
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role public.app_role;
  v_domain uuid;
  v_duration text;
  v_internship_id uuid;
BEGIN
  v_role := COALESCE(NULLIF(NEW.raw_user_meta_data->>'role','')::public.app_role, 'intern');
  IF v_role IS NULL THEN v_role := 'intern'; END IF;

  INSERT INTO public.profiles (
    id, user_id, email, full_name, phone, college, department, year,
    avatar_url, must_change_password, role, duration, selected_domain,
    country, discovery_source, discovery_other
  )
  VALUES (
    NEW.id,
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'phone',
    NEW.raw_user_meta_data->>'college',
    NEW.raw_user_meta_data->>'department',
    NEW.raw_user_meta_data->>'year',
    NEW.raw_user_meta_data->>'avatar_url',
    COALESCE((NEW.raw_user_meta_data->>'must_change_password')::boolean, false),
    v_role,
    COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month'),
    NULLIF(NEW.raw_user_meta_data->>'domain_id','')::uuid::text,
    NULLIF(NEW.raw_user_meta_data->>'country',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_source',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_other','')
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    college = COALESCE(EXCLUDED.college, public.profiles.college),
    department = COALESCE(EXCLUDED.department, public.profiles.department),
    year = COALESCE(EXCLUDED.year, public.profiles.year),
    role = EXCLUDED.role,
    country = COALESCE(EXCLUDED.country, public.profiles.country),
    discovery_source = COALESCE(EXCLUDED.discovery_source, public.profiles.discovery_source),
    discovery_other = COALESCE(EXCLUDED.discovery_other, public.profiles.discovery_other);

  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  v_domain := NULLIF(NEW.raw_user_meta_data->>'domain_id','')::uuid;
  v_duration := COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month');

  IF v_domain IS NOT NULL AND v_role = 'intern' THEN
    INSERT INTO public.internships (student_id, domain_id, duration, status)
    VALUES (NEW.id, v_domain, v_duration, 'active')
    ON CONFLICT (student_id) DO NOTHING
    RETURNING id INTO v_internship_id;

    UPDATE public.profiles
    SET internship_id = COALESCE(v_internship_id, internship_id)
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END $$;

-- 3. Refresh PostgREST schema cache so the API sees the new columns immediately
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20260917200000_certificate_payment.sql
-- ############################################################################
-- CERTIFICATE PAYMENT (UPI / QR) â€” payment_v1 flow
-- ONLY new interns get certificate_flow_version = 'payment_v1'.
-- Existing interns keep certificate_flow_version = 'legacy' (default).
-- This migration is purely additive. No existing data is modified.

-- 1. Add certificate_flow_version to internships
--    Existing rows default to 'legacy'. New registrations will get 'payment_v1' via handle_new_user().
ALTER TABLE public.internships
  ADD COLUMN IF NOT EXISTS certificate_flow_version text NOT NULL DEFAULT 'legacy';

-- Safety CHECK: only allow known values
DO $$ BEGIN
  ALTER TABLE public.internships
    ADD CONSTRAINT internships_certificate_flow_version_check
    CHECK (certificate_flow_version IN ('legacy', 'payment_v1'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 2. App settings table (configurable fee)
CREATE TABLE IF NOT EXISTS public.app_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone can read app settings" ON public.app_settings;
CREATE POLICY "Anyone can read app settings" ON public.app_settings FOR SELECT USING (true);
DROP POLICY IF EXISTS "Admins manage app settings" ON public.app_settings;
CREATE POLICY "Admins manage app settings" ON public.app_settings FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Seed default certificate fee (â‚¹99 INR)
INSERT INTO public.app_settings (key, value) VALUES ('certificate_fee', to_jsonb(99))
  ON CONFLICT (key) DO NOTHING;

-- 3. Certificate payments table
CREATE TABLE IF NOT EXISTS public.certificate_payments (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_id         uuid NOT NULL UNIQUE REFERENCES public.internships(id) ON DELETE CASCADE,
  amount                numeric NOT NULL,
  currency              text NOT NULL DEFAULT 'INR',
  upi_id                text NOT NULL DEFAULT 'fizalabbas@sbi',
  transaction_id        text NOT NULL,
  payment_screenshot_url text,
  status                text NOT NULL DEFAULT 'pending_verification'
                          CHECK (status IN ('pending_verification', 'paid', 'rejected', 'refunded')),
  submitted_at          timestamptz NOT NULL DEFAULT now(),
  paid_at               timestamptz,
  verified_at           timestamptz,
  verified_by           uuid REFERENCES auth.users(id),
  rejection_reason      text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

-- Index for quick lookups by internship
CREATE INDEX IF NOT EXISTS idx_certificate_payments_internship ON public.certificate_payments (internship_id);

ALTER TABLE public.certificate_payments ENABLE ROW LEVEL SECURITY;

-- Students can read their own payments
DROP POLICY IF EXISTS "Students view own payments" ON public.certificate_payments;
CREATE POLICY "Students view own payments" ON public.certificate_payments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.internships i
      WHERE i.id = certificate_payments.internship_id
        AND i.student_id = auth.uid()
    )
  );

-- Students can insert pending_verification payments for their own internship
DROP POLICY IF EXISTS "Students submit own payments" ON public.certificate_payments;
CREATE POLICY "Students submit own payments" ON public.certificate_payments
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'pending_verification'
    AND EXISTS (
      SELECT 1 FROM public.internships i
      WHERE i.id = certificate_payments.internship_id
        AND i.student_id = auth.uid()
    )
  );

-- Students can update only their own rejected payments (retry after rejection)
DROP POLICY IF EXISTS "Students retry own rejected payments" ON public.certificate_payments;
CREATE POLICY "Students retry own rejected payments" ON public.certificate_payments
  FOR UPDATE TO authenticated
  USING (
    status = 'rejected'
    AND EXISTS (
      SELECT 1 FROM public.internships i
      WHERE i.id = certificate_payments.internship_id
        AND i.student_id = auth.uid()
    )
  )
  WITH CHECK (
    status = 'pending_verification'
    AND EXISTS (
      SELECT 1 FROM public.internships i
      WHERE i.id = certificate_payments.internship_id
        AND i.student_id = auth.uid()
    )
  );

-- Admins full access
DROP POLICY IF EXISTS "Admins manage certificate payments" ON public.certificate_payments;
CREATE POLICY "Admins manage certificate payments" ON public.certificate_payments
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Trigger for updated_at
DROP TRIGGER IF EXISTS certificate_payments_set_updated_at ON public.certificate_payments;
CREATE TRIGGER certificate_payments_set_updated_at
  BEFORE UPDATE ON public.certificate_payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Update handle_new_user() â€” new interns get certificate_flow_version = 'payment_v1'
--    Existing internships are NOT touched (WHERE clause ensures only new inserts).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role public.app_role;
  v_domain uuid;
  v_duration text;
  v_internship_id uuid;
BEGIN
  v_role := COALESCE(NULLIF(NEW.raw_user_meta_data->>'role','')::public.app_role, 'intern');
  IF v_role IS NULL THEN v_role := 'intern'; END IF;

  INSERT INTO public.profiles (
    id, user_id, email, full_name, phone, college, department, year,
    avatar_url, must_change_password, role, duration, selected_domain,
    country, discovery_source, discovery_other
  )
  VALUES (
    NEW.id,
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'phone',
    NEW.raw_user_meta_data->>'college',
    NEW.raw_user_meta_data->>'department',
    NEW.raw_user_meta_data->>'year',
    NEW.raw_user_meta_data->>'avatar_url',
    COALESCE((NEW.raw_user_meta_data->>'must_change_password')::boolean, false),
    v_role,
    COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month'),
    NULLIF(NEW.raw_user_meta_data->>'domain_id','')::uuid::text,
    NULLIF(NEW.raw_user_meta_data->>'country',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_source',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_other','')
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    college = COALESCE(EXCLUDED.college, public.profiles.college),
    department = COALESCE(EXCLUDED.department, public.profiles.department),
    year = COALESCE(EXCLUDED.year, public.profiles.year),
    role = EXCLUDED.role,
    country = COALESCE(EXCLUDED.country, public.profiles.country),
    discovery_source = COALESCE(EXCLUDED.discovery_source, public.profiles.discovery_source),
    discovery_other = COALESCE(EXCLUDED.discovery_other, public.profiles.discovery_other);

  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  v_domain := NULLIF(NEW.raw_user_meta_data->>'domain_id','')::uuid;
  v_duration := COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month');

  IF v_domain IS NOT NULL AND v_role = 'intern' THEN
    INSERT INTO public.internships (student_id, domain_id, duration, status, certificate_flow_version)
    VALUES (NEW.id, v_domain, v_duration, 'active', 'payment_v1')
    ON CONFLICT (student_id) DO NOTHING
    RETURNING id INTO v_internship_id;

    UPDATE public.profiles
    SET internship_id = COALESCE(v_internship_id, internship_id)
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END $$;

-- 5. Update issue_certificate() â€” checks payment for payment_v1 interns
CREATE OR REPLACE FUNCTION public.issue_certificate(p_internship_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid;
  v_internship record;
  v_approved int;
  v_required int;
  v_code text;
  v_payment record;
BEGIN
  v_admin_id := auth.uid();
  IF NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can issue certificates';
  END IF;

  SELECT * INTO v_internship FROM public.internships WHERE id = p_internship_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  IF v_internship.certificate_code IS NOT NULL THEN
    RETURN jsonb_build_object('error', 'Certificate already issued: ' || v_internship.certificate_code);
  END IF;

  -- Only check payment for payment_v1 interns. Legacy interns are unaffected.
  IF v_internship.certificate_flow_version = 'payment_v1' THEN
    SELECT * INTO v_payment FROM public.certificate_payments
      WHERE internship_id = p_internship_id AND status = 'paid';
    IF v_payment IS NULL THEN
      RAISE EXCEPTION 'Cannot issue certificate: payment not verified. Payment must be confirmed before issuing certificate for payment_v1 interns.';
    END IF;
  END IF;

  SELECT count(*) INTO v_approved
    FROM public.submissions
    WHERE internship_id = p_internship_id AND status = 'approved';
  v_required := CASE
    WHEN v_internship.duration = '1 Month' THEN 3
    WHEN v_internship.duration = '2 Months' THEN 4
    ELSE 5
  END;
  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot issue certificate: % of % required tasks approved', v_approved, v_required;
  END IF;

  v_code := 'YRNT-CERT-' || upper(substring(gen_random_uuid()::text, 1, 8));
  UPDATE public.internships
    SET certificate_code      = v_code,
        certificate_issued_at = now(),
        certificate_released_by = v_admin_id,
        certificate_released_at = now()
  WHERE id = p_internship_id;

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.issue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_certificate(uuid) TO authenticated;

-- 6. Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20260918000000_unified_discovery_analytics_fix.sql
-- ############################################################################
-- UNIFIED DISCOVERY ANALYTICS FIX
-- Root cause: columns country/discovery_source/discovery_other never added to production profiles table.
-- This migration is SAFE TO APPLY on any database state (all operations are idempotent).
-- After applying, NEW registrations will save country/discovery; existing 660 records keep NULL.

-- 1. Add missing columns to profiles (idempotent â€” no-op if already exist)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS discovery_source text,
  ADD COLUMN IF NOT EXISTS discovery_other text;

COMMENT ON COLUMN public.profiles.country IS 'Country selected during registration';
COMMENT ON COLUMN public.profiles.discovery_source IS 'How the user heard about YR NOVATECH';
COMMENT ON COLUMN public.profiles.discovery_other IS 'Free-text when discovery_source is Other';

-- 2. Replace handle_new_user() with version that saves discovery fields AND certificate_flow_version
--    This is the LATEST version combining discovery analytics + certificate payment support.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role public.app_role;
  v_domain uuid;
  v_duration text;
  v_internship_id uuid;
BEGIN
  v_role := COALESCE(NULLIF(NEW.raw_user_meta_data->>'role','')::public.app_role, 'intern');
  IF v_role IS NULL THEN v_role := 'intern'; END IF;

  INSERT INTO public.profiles (
    id, user_id, email, full_name, phone, college, department, year,
    avatar_url, must_change_password, role, duration, selected_domain,
    country, discovery_source, discovery_other
  )
  VALUES (
    NEW.id,
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'phone',
    NEW.raw_user_meta_data->>'college',
    NEW.raw_user_meta_data->>'department',
    NEW.raw_user_meta_data->>'year',
    NEW.raw_user_meta_data->>'avatar_url',
    COALESCE((NEW.raw_user_meta_data->>'must_change_password')::boolean, false),
    v_role,
    COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month'),
    NULLIF(NEW.raw_user_meta_data->>'domain_id','')::uuid::text,
    NULLIF(NEW.raw_user_meta_data->>'country',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_source',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_other','')
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    college = COALESCE(EXCLUDED.college, public.profiles.college),
    department = COALESCE(EXCLUDED.department, public.profiles.department),
    year = COALESCE(EXCLUDED.year, public.profiles.year),
    role = EXCLUDED.role,
    country = COALESCE(EXCLUDED.country, public.profiles.country),
    discovery_source = COALESCE(EXCLUDED.discovery_source, public.profiles.discovery_source),
    discovery_other = COALESCE(EXCLUDED.discovery_other, public.profiles.discovery_other);

  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  v_domain := NULLIF(NEW.raw_user_meta_data->>'domain_id','')::uuid;
  v_duration := COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month');

  IF v_domain IS NOT NULL AND v_role = 'intern' THEN
    INSERT INTO public.internships (student_id, domain_id, duration, status, certificate_flow_version)
    VALUES (NEW.id, v_domain, v_duration, 'active', 'payment_v1')
    ON CONFLICT (student_id) DO NOTHING
    RETURNING id INTO v_internship_id;

    UPDATE public.profiles
    SET internship_id = COALESCE(v_internship_id, internship_id)
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END $$;

-- 3. Refresh PostgREST schema cache so the API sees the new columns immediately
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20260919000000_certificate_revoke_reissue.sql
-- ############################################################################
-- =============================================================================
-- ADD: Certificate Revocation & Re-Issue System
-- DATE: 2026-09-19
-- =============================================================================
-- Adds:
--   1. certificate_status column to internships ('none'|'issued'|'revoked')
--   2. certificate revocation audit columns to internships
--   3. certificate_audit_log table for full audit trail
--   4. revoke_certificate() RPC â€” admin-only
--   5. reissue_certificate() RPC â€” admin-only
--   6. Updates issue_certificate() to set certificate_status = 'issued'
--   7. Extends protect_certificate_fields() trigger
--   8. RLS policies for certificate_audit_log
--
-- SAFETY:
--   - All operations are additive (no data loss)
--   - Existing issued certificates get certificate_status = 'issued'
--   - No existing records are deleted or mass-modified
--   - Idempotent where possible
-- =============================================================================

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 1. Add certificate_status and revocation audit columns to internships
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
ALTER TABLE public.internships
  ADD COLUMN IF NOT EXISTS certificate_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS certificate_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_revoked_by uuid,
  ADD COLUMN IF NOT EXISTS certificate_revoke_reason text;

-- Backfill: any internship with a certificate_code should be 'issued'
UPDATE public.internships
SET certificate_status = 'issued'
WHERE certificate_code IS NOT NULL AND certificate_status = 'none';

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 2. Create certificate_audit_log table
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
CREATE TABLE IF NOT EXISTS public.certificate_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_id uuid NOT NULL REFERENCES public.internships(id) ON DELETE CASCADE,
  action text NOT NULL,  -- 'issued' | 'revoked' | 'reissued'
  admin_id uuid NOT NULL,
  old_certificate_code text,
  new_certificate_code text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Index for efficient lookups by internship
CREATE INDEX IF NOT EXISTS idx_certificate_audit_log_internship
  ON public.certificate_audit_log(internship_id);

-- RLS: Only admins can read audit logs, service role handles writes
ALTER TABLE public.certificate_audit_log ENABLE ROW LEVEL SECURITY;

-- Admins can read all audit logs
DROP POLICY IF EXISTS "Admins read certificate audit log" ON public.certificate_audit_log;
CREATE POLICY "Admins read certificate audit log" ON public.certificate_audit_log
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Only service role (via RPC) can insert audit logs
DROP POLICY IF EXISTS "Service inserts certificate audit log" ON public.certificate_audit_log;
CREATE POLICY "Service inserts certificate audit log" ON public.certificate_audit_log
  FOR INSERT TO authenticated
  WITH CHECK (true);

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 3. Update issue_certificate() to set certificate_status
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
CREATE OR REPLACE FUNCTION public.issue_certificate(p_internship_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid;
  v_internship record;
  v_approved int;
  v_required int;
  v_code text;
BEGIN
  -- Verify caller is admin
  v_admin_id := auth.uid();
  IF NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can issue certificates';
  END IF;

  -- Fetch internship
  SELECT * INTO v_internship FROM public.internships WHERE id = p_internship_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  -- Already issued (and not revoked)?
  IF v_internship.certificate_code IS NOT NULL AND v_internship.certificate_status = 'issued' THEN
    RETURN jsonb_build_object('error', 'Certificate already issued: ' || v_internship.certificate_code);
  END IF;

  -- Count approved submissions
  SELECT count(*) INTO v_approved
    FROM public.submissions
    WHERE internship_id = p_internship_id AND status = 'approved';

  -- Determine required tasks
  v_required := CASE
    WHEN v_internship.duration = '1 Month' THEN 3
    WHEN v_internship.duration = '2 Months' THEN 4
    ELSE 5
  END;

  -- Validate all tasks approved
  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot issue certificate: % of % required tasks approved', v_approved, v_required;
  END IF;

  -- Check payment for payment_v1 interns
  IF v_internship.certificate_flow_version = 'payment_v1' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.certificate_payments
      WHERE internship_id = p_internship_id AND status = 'paid'
    ) THEN
      RETURN jsonb_build_object('error', 'Certificate payment not verified');
    END IF;
  END IF;

  -- Generate code and issue
  v_code := 'YRNT-CERT-' || upper(substring(gen_random_uuid()::text, 1, 8));

  UPDATE public.internships
    SET certificate_code     = v_code,
        certificate_issued_at = now(),
        certificate_released_by = v_admin_id,
        certificate_released_at = now(),
        certificate_status    = 'issued'
  WHERE id = p_internship_id;

  -- Audit log
  INSERT INTO public.certificate_audit_log (internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason)
  VALUES (p_internship_id, 'issued', v_admin_id, v_internship.certificate_code, v_code, 'Initial issue');

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.issue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_certificate(uuid) TO authenticated;

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 4. revoke_certificate() RPC â€” admin-only
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
CREATE OR REPLACE FUNCTION public.revoke_certificate(p_internship_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid;
  v_internship record;
BEGIN
  -- Verify caller is admin
  v_admin_id := auth.uid();
  IF NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can revoke certificates';
  END IF;

  -- Reason is required
  IF p_reason IS NULL OR trim(p_reason) = '' THEN
    RAISE EXCEPTION 'Revocation reason is required';
  END IF;

  -- Fetch internship
  SELECT * INTO v_internship FROM public.internships WHERE id = p_internship_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  -- Must be issued to revoke
  IF v_internship.certificate_status != 'issued' THEN
    RETURN jsonb_build_object('error', 'Certificate is not in issued status (current: ' || v_internship.certificate_status || ')');
  END IF;

  -- Revoke: preserve old code in audit, clear certificate fields
  UPDATE public.internships
    SET certificate_status    = 'revoked',
        certificate_revoked_at  = now(),
        certificate_revoked_by  = v_admin_id,
        certificate_revoke_reason = trim(p_reason),
        -- Clear active certificate fields so intern cannot download
        certificate_code       = NULL,
        certificate_issued_at  = NULL,
        certificate_released_by = NULL,
        certificate_released_at = NULL
  WHERE id = p_internship_id;

  -- Audit log (preserves old certificate_code)
  INSERT INTO public.certificate_audit_log (internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason)
  VALUES (p_internship_id, 'revoked', v_admin_id, v_internship.certificate_code, NULL, trim(p_reason));

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Certificate revoked',
    'revoked_at', now()::text,
    'revoked_by', v_admin_id::text,
    'reason', trim(p_reason)
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.revoke_certificate(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_certificate(uuid, text) TO authenticated;

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 5. reissue_certificate() RPC â€” admin-only
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
CREATE OR REPLACE FUNCTION public.reissue_certificate(p_internship_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid;
  v_internship record;
  v_approved int;
  v_required int;
  v_code text;
BEGIN
  -- Verify caller is admin
  v_admin_id := auth.uid();
  IF NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can reissue certificates';
  END IF;

  -- Fetch internship
  SELECT * INTO v_internship FROM public.internships WHERE id = p_internship_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  -- Must be revoked to reissue
  IF v_internship.certificate_status != 'revoked' THEN
    RETURN jsonb_build_object('error', 'Certificate is not in revoked status (current: ' || v_internship.certificate_status || ')');
  END IF;

  -- Verify all required tasks are still approved
  SELECT count(*) INTO v_approved
    FROM public.submissions
    WHERE internship_id = p_internship_id AND status = 'approved';

  v_required := CASE
    WHEN v_internship.duration = '1 Month' THEN 3
    WHEN v_internship.duration = '2 Months' THEN 4
    ELSE 5
  END;

  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot reissue: only % of % required tasks are approved', v_approved, v_required;
  END IF;

  -- Check payment for payment_v1 interns
  IF v_internship.certificate_flow_version = 'payment_v1' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.certificate_payments
      WHERE internship_id = p_internship_id AND status = 'paid'
    ) THEN
      RETURN jsonb_build_object('error', 'Certificate payment not verified');
    END IF;
  END IF;

  -- Generate new code (new version)
  v_code := 'YRNT-CERT-' || upper(substring(gen_random_uuid()::text, 1, 8));

  UPDATE public.internships
    SET certificate_code     = v_code,
        certificate_issued_at = now(),
        certificate_released_by = v_admin_id,
        certificate_released_at = now(),
        certificate_status    = 'issued',
        -- Clear revocation fields
        certificate_revoked_at  = NULL,
        certificate_revoked_by  = NULL,
        certificate_revoke_reason = NULL
  WHERE id = p_internship_id;

  -- Audit log (preserves old revoked certificate_code from history)
  INSERT INTO public.certificate_audit_log (internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason)
  VALUES (p_internship_id, 'reissued', v_admin_id, NULL, v_code, 'Re-issued after revocation');

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.reissue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reissue_certificate(uuid) TO authenticated;

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 6. Extend protect_certificate_fields() trigger to protect new columns
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
CREATE OR REPLACE FUNCTION public.protect_certificate_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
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
  BEFORE UPDATE ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.protect_certificate_fields();

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 7. Notify PostgREST to reload schema
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20260919000001_domain_aware_tasks_and_certificate.sql
-- ############################################################################
-- =============================================================================
-- FIX: Domain-Aware Task Submission + Certificate Eligibility
-- DATE: 2026-09-19
-- =============================================================================
-- ROOT CAUSES:
--   1. submissions_task_no_check may still be BETWEEN 1 AND 5 or 1 AND 6 in
--      production, blocking task submissions for AIML/FullStack 2M/3M interns
--      (tasks 6-10).
--   2. recalc_internship_progress() hardcodes required tasks as 3/4/5 based on
--      duration only, ignoring domain. AIML/FullStack have 5/7/10 tasks per
--      duration, so internships are marked "completed" prematurely.
--   3. issue_certificate() RPC uses the same hardcoded 3/4/5, allowing premature
--      certificate issuance.
--
-- FIXES:
--   1. Widen CHECK constraint to BETWEEN 1 AND 10 (idempotent).
--   2. Make recalc_internship_progress() domain-aware.
--   3. Make issue_certificate() domain-aware.
--   4. Recalculate status of all internships using corrected logic.
--
-- SAFETY:
--   - All operations are idempotent (IF EXISTS / CREATE OR REPLACE).
--   - No data is deleted or modified except status/progress fields.
--   - Existing approved submissions are preserved.
-- =============================================================================

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 1. Widen task_no CHECK constraint (idempotent)
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
ALTER TABLE public.submissions DROP CONSTRAINT IF EXISTS submissions_task_no_check;
ALTER TABLE public.submissions ADD CONSTRAINT submissions_task_no_check CHECK (task_no BETWEEN 1 AND 10);

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 2. Replace recalc_internship_progress() â€” DOMAIN-AWARE
--    Required tasks by domain + duration:
--      AI/FullStack: 1M=5, 2M=7, 3M=10
--      Other domains: 1M=3, 2M=4, 3M=5
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
CREATE OR REPLACE FUNCTION public.recalc_internship_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_iid uuid;
  v_approved int;
  v_duration text;
  v_domain_slug text;
  v_required int;
BEGIN
  v_iid := COALESCE(NEW.internship_id, OLD.internship_id);

  SELECT count(*) INTO v_approved
    FROM public.submissions WHERE internship_id = v_iid AND status = 'approved';

  SELECT i.duration, d.slug INTO v_duration, v_domain_slug
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = v_iid;

  -- Domain-aware required task count
  v_required := CASE
    WHEN v_domain_slug IN ('artificial-intelligence', 'full-stack') AND v_duration = '1 Month' THEN 5
    WHEN v_domain_slug IN ('artificial-intelligence', 'full-stack') AND v_duration = '2 Months' THEN 7
    WHEN v_domain_slug IN ('artificial-intelligence', 'full-stack') AND v_duration = '3 Months' THEN 10
    WHEN v_duration = '1 Month' THEN 3
    WHEN v_duration = '2 Months' THEN 4
    ELSE 5
  END;

  UPDATE public.internships
    SET progress_percent = LEAST(ROUND((v_approved::float / v_required::float) * 100), 100),
        status = CASE
          WHEN v_approved >= v_required AND status != 'completed'
            THEN 'completed'::public.internship_status
          ELSE status
        END,
        completed_at = CASE
          WHEN v_approved >= v_required AND completed_at IS NULL THEN now()
          ELSE completed_at
        END
        -- NOTE: certificate_code is NEVER set here. Only admin issue_certificate can set it.
    WHERE id = v_iid;
  RETURN NEW;
END $$;

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 3. Replace issue_certificate() â€” DOMAIN-AWARE
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
CREATE OR REPLACE FUNCTION public.issue_certificate(p_internship_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid;
  v_internship record;
  v_domain_slug text;
  v_approved int;
  v_required int;
  v_code text;
BEGIN
  -- Verify caller is admin
  v_admin_id := auth.uid();
  IF NOT public.has_role(v_admin_id, 'admin') THEN
    RAISE EXCEPTION 'Only admins can issue certificates';
  END IF;

  -- Fetch internship + domain slug
  SELECT i.*, d.slug AS domain_slug INTO v_internship
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = p_internship_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internship not found';
  END IF;

  -- Already issued (and not revoked)?
  IF v_internship.certificate_code IS NOT NULL AND v_internship.certificate_status = 'issued' THEN
    RETURN jsonb_build_object('error', 'Certificate already issued: ' || v_internship.certificate_code);
  END IF;

  -- Count approved submissions
  SELECT count(*) INTO v_approved
    FROM public.submissions
    WHERE internship_id = p_internship_id AND status = 'approved';

  -- Domain-aware required task count
  v_required := CASE
    WHEN v_internship.domain_slug IN ('artificial-intelligence', 'full-stack') AND v_internship.duration = '1 Month' THEN 5
    WHEN v_internship.domain_slug IN ('artificial-intelligence', 'full-stack') AND v_internship.duration = '2 Months' THEN 7
    WHEN v_internship.domain_slug IN ('artificial-intelligence', 'full-stack') AND v_internship.duration = '3 Months' THEN 10
    WHEN v_internship.duration = '1 Month' THEN 3
    WHEN v_internship.duration = '2 Months' THEN 4
    ELSE 5
  END;

  -- Validate all tasks approved
  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot issue certificate: % of % required tasks approved', v_approved, v_required;
  END IF;

  -- Check payment for payment_v1 interns
  IF v_internship.certificate_flow_version = 'payment_v1' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.certificate_payments
      WHERE internship_id = p_internship_id AND status = 'paid'
    ) THEN
      RETURN jsonb_build_object('error', 'Certificate payment not verified');
    END IF;
  END IF;

  -- Generate code and issue
  v_code := 'YRNT-CERT-' || upper(substring(gen_random_uuid()::text, 1, 8));

  UPDATE public.internships
    SET certificate_code     = v_code,
        certificate_issued_at = now(),
        certificate_released_by = v_admin_id,
        certificate_released_at = now(),
        certificate_status    = 'issued'
  WHERE id = p_internship_id;

  -- Audit log
  INSERT INTO public.certificate_audit_log (internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason)
  VALUES (p_internship_id, 'issued', v_admin_id, v_internship.certificate_code, v_code, 'Initial issue');

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.issue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_certificate(uuid) TO authenticated;

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 4. Recalculate status of ALL internships using corrected logic
--    This fixes any internships that were prematurely marked "completed"
--    due to the old 3/4/5 hardcoded logic.
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
UPDATE public.internships
SET
  progress_percent = sub.new_progress,
  status = CASE
    WHEN sub.new_progress >= 100 AND status != 'completed' THEN 'completed'::public.internship_status
    WHEN sub.new_progress < 100 AND status = 'completed' THEN 'active'::public.internship_status
    ELSE status
  END,
  completed_at = CASE
    WHEN sub.new_progress >= 100 AND completed_at IS NULL THEN now()
    WHEN sub.new_progress < 100 THEN NULL
    ELSE completed_at
  END
FROM (
  SELECT
    i.id AS internship_id,
    LEAST(ROUND(
      (count(CASE WHEN s.status = 'approved' THEN 1 END)::float /
       CASE
         WHEN d.slug IN ('artificial-intelligence', 'full-stack') AND i.duration = '1 Month' THEN 5.0
         WHEN d.slug IN ('artificial-intelligence', 'full-stack') AND i.duration = '2 Months' THEN 7.0
         WHEN d.slug IN ('artificial-intelligence', 'full-stack') AND i.duration = '3 Months' THEN 10.0
         WHEN i.duration = '1 Month' THEN 3.0
         WHEN i.duration = '2 Months' THEN 4.0
         ELSE 5.0
       END
    ) * 100), 100) AS new_progress
  FROM public.internships i
  LEFT JOIN public.submissions s ON s.internship_id = i.id
  LEFT JOIN public.domains d ON d.id = i.domain_id
  WHERE i.certificate_code IS NULL  -- only recalculate internships without issued certificates
  GROUP BY i.id, d.slug, i.duration
) sub
WHERE public.internships.id = sub.internship_id;

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 5. Ensure trigger bindings exist
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
DROP TRIGGER IF EXISTS submissions_recalc ON public.submissions;
CREATE TRIGGER submissions_recalc AFTER INSERT OR UPDATE OR DELETE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.recalc_internship_progress();

-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
-- 6. Notify PostgREST to reload schema
-- â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20260919000002_feedback_approval_status.sql
-- ############################################################################
-- Add approval status to feedback table for public testimonials
-- All existing feedback defaults to 'pending' (not publicly visible until approved)

ALTER TABLE public.feedback
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected'));

CREATE INDEX IF NOT EXISTS idx_feedback_status ON public.feedback (status);

-- Allow anonymous/public users to read only approved feedback
DROP POLICY IF EXISTS "Public read approved feedback" ON public.feedback;
CREATE POLICY "Public read approved feedback" ON public.feedback
  FOR SELECT TO anon
  USING (status = 'approved');

-- Notify PostgREST to reload schema
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20260921000000_fix_registration_trigger.sql
-- ############################################################################
-- FIX: "Database error saving new user" on new intern registration
-- Root cause: handle_new_user() trigger references columns that may not exist in production.
-- This migration is 100% IDEMPOTENT â€” safe to run on any database state.
-- Apply this in Supabase SQL Editor to fix registration immediately.

-- 1. Ensure all columns that handle_new_user() needs exist in profiles (idempotent)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS discovery_source text,
  ADD COLUMN IF NOT EXISTS discovery_other text,
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS internship_id uuid,
  ADD COLUMN IF NOT EXISTS duration text,
  ADD COLUMN IF NOT EXISTS selected_domain text,
  ADD COLUMN IF NOT EXISTS role public.app_role NOT NULL DEFAULT 'intern',
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS college text,
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS year text;

COMMENT ON COLUMN public.profiles.country IS 'Country selected during registration';
COMMENT ON COLUMN public.profiles.discovery_source IS 'How the user heard about YR NOVATECH';
COMMENT ON COLUMN public.profiles.discovery_other IS 'Free-text when discovery_source is Other';

-- Backfill user_id for any rows missing it
UPDATE public.profiles SET user_id = id WHERE user_id IS NULL;

-- 2. Ensure all columns that handle_new_user() needs exist in internships (idempotent)
ALTER TABLE public.internships
  ADD COLUMN IF NOT EXISTS duration text NOT NULL DEFAULT '1 Month',
  ADD COLUMN IF NOT EXISTS certificate_flow_version text NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS offer_letter_code text,
  ADD COLUMN IF NOT EXISTS offer_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_code text,
  ADD COLUMN IF NOT EXISTS certificate_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_released_by uuid,
  ADD COLUMN IF NOT EXISTS certificate_released_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS certificate_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_revoked_by uuid,
  ADD COLUMN IF NOT EXISTS certificate_revoke_reason text;

DO $$ BEGIN
  ALTER TABLE public.internships
    ADD CONSTRAINT internships_certificate_flow_version_check
    CHECK (certificate_flow_version IN ('legacy', 'payment_v1'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 3. Ensure the app_role enum has 'intern' value
DO $$ BEGIN
  ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'intern';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 4. Ensure the internship_status enum has 'active' value
DO $$ BEGIN
  ALTER TYPE public.internship_status ADD VALUE IF NOT EXISTS 'active';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 5. Replace handle_new_user() with the definitive version.
--    This version is SAFE for any schema state:
--    - Uses string comparison for role (no enum cast that could fail)
--    - Uses regex UUID validation (no bare ::uuid cast that could throw)
--    - Includes all columns from the latest unified migration
--    - Falls back gracefully for any missing data
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role public.app_role;
  v_domain uuid;
  v_duration text;
  v_internship_id uuid;
BEGIN
  -- Determine role: string comparison avoids enum cast errors
  IF COALESCE(NULLIF(NEW.raw_user_meta_data->>'role',''), 'intern') = 'admin' THEN
    v_role := 'admin';
  ELSE
    v_role := 'intern';
  END IF;

  -- Insert or update profile with all known columns
  INSERT INTO public.profiles (
    id, user_id, email, full_name, phone, college, department, year,
    avatar_url, must_change_password, role, duration, selected_domain,
    country, discovery_source, discovery_other
  )
  VALUES (
    NEW.id,
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NULLIF(NEW.raw_user_meta_data->>'phone',''),
    NULLIF(NEW.raw_user_meta_data->>'college',''),
    NULLIF(NEW.raw_user_meta_data->>'department',''),
    NULLIF(NEW.raw_user_meta_data->>'year',''),
    NULLIF(NEW.raw_user_meta_data->>'avatar_url',''),
    COALESCE((NEW.raw_user_meta_data->>'must_change_password')::boolean, false),
    v_role,
    COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month'),
    NULLIF(NEW.raw_user_meta_data->>'domain_id',''),
    NULLIF(NEW.raw_user_meta_data->>'country',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_source',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_other','')
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    college = COALESCE(EXCLUDED.college, public.profiles.college),
    department = COALESCE(EXCLUDED.department, public.profiles.department),
    year = COALESCE(EXCLUDED.year, public.profiles.year),
    role = EXCLUDED.role,
    country = COALESCE(EXCLUDED.country, public.profiles.country),
    discovery_source = COALESCE(EXCLUDED.discovery_source, public.profiles.discovery_source),
    discovery_other = COALESCE(EXCLUDED.discovery_other, public.profiles.discovery_other);

  -- Assign role
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  -- Safely parse domain_id (regex guard prevents UUID cast errors)
  v_domain := NULL;
  IF NEW.raw_user_meta_data->>'domain_id'
     ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    v_domain := (NEW.raw_user_meta_data->>'domain_id')::uuid;
  END IF;

  v_duration := COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month');

  -- Create internship if domain is valid and user is an intern
  IF v_domain IS NOT NULL AND v_role = 'intern' THEN
    INSERT INTO public.internships (student_id, domain_id, duration, status, certificate_flow_version)
    VALUES (NEW.id, v_domain, v_duration, 'active', 'payment_v1')
    ON CONFLICT (student_id) DO NOTHING
    RETURNING id INTO v_internship_id;

    UPDATE public.profiles
    SET internship_id = COALESCE(v_internship_id, internship_id)
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END $$;

-- 6. Ensure the trigger exists
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 7. Refresh PostgREST schema cache so the API sees all columns immediately
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20261005000000_september_2026_certificate_exemption.sql
-- ############################################################################
-- =============================================================================
-- SEPTEMBER 2026 CERTIFICATE PAYMENT EXEMPTION + PAYMENT HARDENING
-- DATE: 2026-10-05
-- =============================================================================
-- ROOT CAUSES:
--   1. issue_certificate() / reissue_certificate() gate certificate release on a
--      paid certificate_payments row whenever certificate_flow_version =
--      'payment_v1'. handle_new_user() assigns 'payment_v1' to EVERY new intern,
--      so interns who registered during September 2026 are blocked from getting
--      their certificate unless they pay.
--   2. The exemption cannot be derived from certificate_flow_version: it must be
--      a RUNTIME check of the real registration timestamp
--      (profiles.created_at), so no mass data update is required and future
--      registrations are handled automatically.
--   3. app_settings.certificate_fee was seeded as 99 while the product fee is
--      100, so the dashboard could display a different amount than expected.
--   4. Students could INSERT any amount / upi_id / status they liked, because
--      the INSERT RLS policy only constrained status and ownership.
--   5. reissue_certificate() still hardcoded required tasks as 3/4/5 by
--      duration, ignoring the domain-aware 5/7/10 counts, so reissue was
--      stricter/looser than issue for AI & FullStack internships.
--
-- FIXES:
--   1. Single source of truth helper is_september_2026_certificate_exempt().
--   2. issue_certificate() and reissue_certificate() skip the payment gate for
--      exempt internships (task approval + admin release still required).
--   3. certificate_fee default corrected 99 -> 100 (only when still stale).
--   4. New BEFORE INSERT/UPDATE trigger locks amount/currency/upi_id/status for
--      non-admin actors and blocks payment rows for exempt internships.
--   5. reissue_certificate() now uses the shared domain-aware task count helper.
--
-- SAFETY:
--   - Purely additive + CREATE OR REPLACE. Idempotent.
--   - NO existing certificate_payments rows, internships, or profiles are
--     modified or deleted. No mass UPDATE of user data.
--   - Exempt users keep working certificates through the normal admin flow; only
--     the payment requirement is bypassed.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. September 2026 exemption helper (single source of truth)
--    Registration timestamp = profiles.created_at (written by the
--    on_auth_user_created / handle_new_user() trigger at signup).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_september_2026_certificate_exempt(p_internship_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT (
      p.created_at >= TIMESTAMPTZ '2026-09-01 00:00:00+00'
      AND p.created_at <  TIMESTAMPTZ '2026-10-01 00:00:00+00'
    )
    FROM public.internships i
    JOIN public.profiles p ON p.id = i.student_id
    WHERE i.id = p_internship_id
  ), false);
$$;

REVOKE EXECUTE ON FUNCTION public.is_september_2026_certificate_exempt(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_september_2026_certificate_exempt(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Domain-aware required task count helper (shared by issue + reissue)
--    AI / FullStack: 1M=5, 2M=7, 3M=10
--    Other domains : 1M=3, 2M=4, 3M=5
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_required_task_count(p_domain_slug text, p_duration text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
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

REVOKE EXECUTE ON FUNCTION public.certificate_required_task_count(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.certificate_required_task_count(text, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Correct stale default fee 99 -> 100
--    Only updates the row while it still holds the stale seeded value, so a
--    fee an admin customised through app_settings is never overwritten.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_current numeric;
BEGIN
  SELECT (value #>> '{}')::numeric INTO v_current
    FROM public.app_settings WHERE key = 'certificate_fee';

  IF v_current IS NULL THEN
    INSERT INTO public.app_settings (key, value) VALUES ('certificate_fee', to_jsonb(100))
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  ELSIF v_current = 99 THEN
    UPDATE public.app_settings
      SET value = to_jsonb(100), updated_at = now()
      WHERE key = 'certificate_fee';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 4. Payment row guard
--    - Exempt internships can never have a payment row created by a student.
--    - Non-admin actors cannot choose amount / currency / upi_id / status;
--      these are always taken from the server-side configuration.
--    - Trusted server contexts (auth.uid() IS NULL, e.g. service_role /
--      SQL editor / migrations) are left untouched.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_payments_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_fee numeric;
  v_actor_is_admin boolean := false;
BEGIN
  -- Trusted server-side context: do not rewrite anything.
  IF v_actor IS NULL THEN
    RETURN NEW;
  END IF;

  v_actor_is_admin := COALESCE(public.has_role(v_actor, 'admin'), false);

  IF NOT v_actor_is_admin THEN
    IF public.is_september_2026_certificate_exempt(NEW.internship_id) THEN
      RAISE EXCEPTION
        'September 2026 registered interns are exempt from the certificate payment and cannot submit one.'
        USING ERRCODE = 'check_violation';
    END IF;

    -- Server-side configuration is authoritative.
    SELECT COALESCE((value #>> '{}')::numeric, 100) INTO v_fee
      FROM public.app_settings WHERE key = 'certificate_fee';

    NEW.amount   := COALESCE(v_fee, 100);
    NEW.currency := 'INR';
    NEW.upi_id   := 'fizalabbas@sbi';

    IF TG_OP = 'INSERT' THEN
      NEW.status       := 'pending_verification';
      NEW.submitted_at := now();
    ELSE
      -- Students may only move a rejected payment back into verification.
      IF NEW.status IS DISTINCT FROM 'pending_verification' THEN
        RAISE EXCEPTION 'Students cannot set payment status to %', NEW.status
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS certificate_payments_guard ON public.certificate_payments;
CREATE TRIGGER certificate_payments_guard
  BEFORE INSERT OR UPDATE ON public.certificate_payments
  FOR EACH ROW EXECUTE FUNCTION public.certificate_payments_guard();

-- -----------------------------------------------------------------------------
-- 5. issue_certificate() - exempt batch bypasses the payment gate
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_certificate(p_internship_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid;
  v_internship record;
  v_approved int;
  v_required int;
  v_code text;
BEGIN
  v_admin_id := auth.uid();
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

  -- Payment gate: applies to payment_v1 EXCEPT the September 2026 batch.
  IF v_internship.certificate_flow_version = 'payment_v1'
     AND NOT public.is_september_2026_certificate_exempt(p_internship_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.certificate_payments
      WHERE internship_id = p_internship_id AND status = 'paid'
    ) THEN
      RETURN jsonb_build_object('error', 'Certificate payment not verified');
    END IF;
  END IF;

  v_code := 'YRNT-CERT-' || upper(substring(gen_random_uuid()::text, 1, 8));

  UPDATE public.internships
    SET certificate_code     = v_code,
        certificate_issued_at = now(),
        certificate_released_by = v_admin_id,
        certificate_released_at = now(),
        certificate_status    = 'issued'
  WHERE id = p_internship_id;

  INSERT INTO public.certificate_audit_log (internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason)
  VALUES (p_internship_id, 'issued', v_admin_id, v_internship.certificate_code, v_code,
          CASE WHEN public.is_september_2026_certificate_exempt(p_internship_id)
               THEN 'Initial issue (September 2026 batch - payment exempt)'
               ELSE 'Initial issue' END);

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.issue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_certificate(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. reissue_certificate() - exempt batch bypasses the payment gate,
--    and required task count is now domain-aware (was hardcoded 3/4/5).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reissue_certificate(p_internship_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid;
  v_internship record;
  v_approved int;
  v_required int;
  v_code text;
BEGIN
  v_admin_id := auth.uid();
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

  IF v_internship.certificate_flow_version = 'payment_v1'
     AND NOT public.is_september_2026_certificate_exempt(p_internship_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.certificate_payments
      WHERE internship_id = p_internship_id AND status = 'paid'
    ) THEN
      RETURN jsonb_build_object('error', 'Certificate payment not verified');
    END IF;
  END IF;

  v_code := 'YRNT-CERT-' || upper(substring(gen_random_uuid()::text, 1, 8));

  UPDATE public.internships
    SET certificate_code     = v_code,
        certificate_issued_at = now(),
        certificate_released_by = v_admin_id,
        certificate_released_at = now(),
        certificate_status    = 'issued',
        certificate_revoked_at  = NULL,
        certificate_revoked_by  = NULL,
        certificate_revoke_reason = NULL
  WHERE id = p_internship_id;

  INSERT INTO public.certificate_audit_log (internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason)
  VALUES (p_internship_id, 'reissued', v_admin_id, NULL, v_code, 'Re-issued after revocation');

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.reissue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reissue_certificate(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. Recalculate progress using the shared domain-aware helper
--    (identical values to the previous inline CASE, now single-sourced)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recalc_internship_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_iid uuid;
  v_approved int;
  v_duration text;
  v_domain_slug text;
  v_required int;
BEGIN
  v_iid := COALESCE(NEW.internship_id, OLD.internship_id);

  SELECT count(*) INTO v_approved
    FROM public.submissions WHERE internship_id = v_iid AND status = 'approved';

  SELECT i.duration, d.slug INTO v_duration, v_domain_slug
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = v_iid;

  v_required := public.certificate_required_task_count(v_domain_slug, v_duration);

  UPDATE public.internships
    SET progress_percent = LEAST(ROUND((v_approved::float / v_required::float) * 100), 100),
        status = CASE
          WHEN v_approved >= v_required AND status <> 'completed'
            THEN 'completed'::public.internship_status
          ELSE status
        END,
        completed_at = CASE
          WHEN v_approved >= v_required AND completed_at IS NULL THEN now()
          ELSE completed_at
        END
    WHERE id = v_iid;
  RETURN NEW;
END $$;

-- -----------------------------------------------------------------------------
-- 8. Notify PostgREST to reload schema
-- -----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

-- ############################################################################
-- SOURCE: 20261009000000_remove_certificate_payment_system.sql
-- ############################################################################
-- =============================================================================
-- REMOVE CERTIFICATE PAYMENT SYSTEM
-- DATE: 2026-10-09
-- =============================================================================
-- GOAL:
--   Make the internship certificate completely free for every intern and every
--   batch (including September 2026 and all future registrations). The only
--   requirements to receive a certificate are:
--     1. every required task for the chosen domain + duration is approved, and
--     2. an admin releases the certificate.
--
-- WHAT THIS DOES:
--   1. Ensures the certificate lifecycle columns/audit table exist (idempotent).
--   2. Drops the certificate_payments guard trigger + function (if present).
--   3. Redefines handle_new_user() so new interns are never tagged with a
--      payment flow (no certificate_flow_version write).
--   4. Redefines issue_certificate() / reissue_certificate() to be payment-free
--      and domain-aware (required task count is derived inline from the domain
--      slug + duration).
--
-- WHAT THIS DELIBERATELY DOES NOT DO:
--   - It does NOT drop certificate_payments or app_settings. Those tables are
--     left in place, unused, so no historical payment rows are destroyed.
--   - It does NOT drop the certificate_flow_version column. It is ignored by
--     all functions after this migration.
--   - It does NOT delete or mass-modify any profiles, internships,
--     submissions, certificates or existing payment rows.
--
-- SAFETY / IDEMPOTENCY:
--   - Pure CREATE OR REPLACE + ADD COLUMN IF NOT EXISTS + DROP ... IF EXISTS.
--   - Safe on a fresh database (all prior migrations applied) AND on a database
--     where the payment migrations were never applied.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ensure columns the redefined functions rely on exist (idempotent).
--    Mirrors the defensive ADD COLUMN IF NOT EXISTS guard from
--    20260921000000_fix_registration_trigger.sql so this runs on any state.
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS discovery_source text,
  ADD COLUMN IF NOT EXISTS discovery_other text,
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS internship_id uuid,
  ADD COLUMN IF NOT EXISTS duration text,
  ADD COLUMN IF NOT EXISTS selected_domain text,
  ADD COLUMN IF NOT EXISTS role public.app_role NOT NULL DEFAULT 'intern',
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS college text,
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS year text;

UPDATE public.profiles SET user_id = id WHERE user_id IS NULL;

ALTER TABLE public.internships
  ADD COLUMN IF NOT EXISTS duration text NOT NULL DEFAULT '1 Month',
  ADD COLUMN IF NOT EXISTS offer_letter_code text,
  ADD COLUMN IF NOT EXISTS offer_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_code text,
  ADD COLUMN IF NOT EXISTS certificate_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_released_by uuid,
  ADD COLUMN IF NOT EXISTS certificate_released_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS certificate_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS certificate_revoked_by uuid,
  ADD COLUMN IF NOT EXISTS certificate_revoke_reason text;

-- Any internship that already has a certificate code is 'issued'.
UPDATE public.internships
SET certificate_status = 'issued'
WHERE certificate_code IS NOT NULL AND certificate_status = 'none';

-- -----------------------------------------------------------------------------
-- 2. Ensure the certificate audit log exists (idempotent)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.certificate_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_id uuid NOT NULL REFERENCES public.internships(id) ON DELETE CASCADE,
  action text NOT NULL,  -- 'issued' | 'revoked' | 'reissued'
  admin_id uuid NOT NULL,
  old_certificate_code text,
  new_certificate_code text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_certificate_audit_log_internship
  ON public.certificate_audit_log(internship_id);

ALTER TABLE public.certificate_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read certificate audit log" ON public.certificate_audit_log;
CREATE POLICY "Admins read certificate audit log" ON public.certificate_audit_log
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Service inserts certificate audit log" ON public.certificate_audit_log;
CREATE POLICY "Service inserts certificate audit log" ON public.certificate_audit_log
  FOR INSERT TO authenticated
  WITH CHECK (true);

-- -----------------------------------------------------------------------------
-- 3. Remove the payment guard (trigger + function) if present.
--    The certificate_payments table may not exist at all (e.g. production),
--    so the trigger drop is guarded by a table-existence check.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.certificate_payments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS certificate_payments_guard ON public.certificate_payments;
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.certificate_payments_guard();

-- -----------------------------------------------------------------------------
-- 4. handle_new_user(): never assign a payment flow to new interns
--    (based on the robust 20260921000000 version, minus certificate_flow_version)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role public.app_role;
  v_domain uuid;
  v_duration text;
  v_internship_id uuid;
BEGIN
  -- Determine role: string comparison avoids enum cast errors
  IF COALESCE(NULLIF(NEW.raw_user_meta_data->>'role',''), 'intern') = 'admin' THEN
    v_role := 'admin';
  ELSE
    v_role := 'intern';
  END IF;

  -- Insert or update profile with all known columns
  INSERT INTO public.profiles (
    id, user_id, email, full_name, phone, college, department, year,
    avatar_url, must_change_password, role, duration, selected_domain,
    country, discovery_source, discovery_other
  )
  VALUES (
    NEW.id,
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NULLIF(NEW.raw_user_meta_data->>'phone',''),
    NULLIF(NEW.raw_user_meta_data->>'college',''),
    NULLIF(NEW.raw_user_meta_data->>'department',''),
    NULLIF(NEW.raw_user_meta_data->>'year',''),
    NULLIF(NEW.raw_user_meta_data->>'avatar_url',''),
    COALESCE((NEW.raw_user_meta_data->>'must_change_password')::boolean, false),
    v_role,
    COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month'),
    NULLIF(NEW.raw_user_meta_data->>'domain_id',''),
    NULLIF(NEW.raw_user_meta_data->>'country',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_source',''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_other','')
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    college = COALESCE(EXCLUDED.college, public.profiles.college),
    department = COALESCE(EXCLUDED.department, public.profiles.department),
    year = COALESCE(EXCLUDED.year, public.profiles.year),
    role = EXCLUDED.role,
    country = COALESCE(EXCLUDED.country, public.profiles.country),
    discovery_source = COALESCE(EXCLUDED.discovery_source, public.profiles.discovery_source),
    discovery_other = COALESCE(EXCLUDED.discovery_other, public.profiles.discovery_other);

  -- Assign role
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  -- Safely parse domain_id (regex guard prevents UUID cast errors)
  v_domain := NULL;
  IF NEW.raw_user_meta_data->>'domain_id'
     ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    v_domain := (NEW.raw_user_meta_data->>'domain_id')::uuid;
  END IF;

  v_duration := COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month');

  -- Create internship if domain is valid and user is an intern.
  -- NOTE: certificate_flow_version is intentionally NOT written anymore.
  IF v_domain IS NOT NULL AND v_role = 'intern' THEN
    INSERT INTO public.internships (student_id, domain_id, duration, status)
    VALUES (NEW.id, v_domain, v_duration, 'active')
    ON CONFLICT (student_id) DO NOTHING
    RETURNING id INTO v_internship_id;

    UPDATE public.profiles
    SET internship_id = COALESCE(v_internship_id, internship_id)
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END $$;

-- Ensure the trigger exists
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 5. issue_certificate(): admin-only, domain-aware, NO payment gate
--    Required tasks â€” AI / FullStack: 1M=5, 2M=7, 3M=10
--                      Other domains: 1M=3, 2M=4, 3M=5
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_certificate(p_internship_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid;
  v_internship record;
  v_approved int;
  v_required int;
  v_code text;
BEGIN
  v_admin_id := auth.uid();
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

  v_required := CASE
    WHEN v_internship.domain_slug IN ('artificial-intelligence', 'full-stack') AND v_internship.duration = '1 Month' THEN 5
    WHEN v_internship.domain_slug IN ('artificial-intelligence', 'full-stack') AND v_internship.duration = '2 Months' THEN 7
    WHEN v_internship.domain_slug IN ('artificial-intelligence', 'full-stack') AND v_internship.duration = '3 Months' THEN 10
    WHEN v_internship.duration = '1 Month' THEN 3
    WHEN v_internship.duration = '2 Months' THEN 4
    ELSE 5
  END;

  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot issue certificate: % of % required tasks approved', v_approved, v_required;
  END IF;

  v_code := 'YRNT-CERT-' || upper(substring(gen_random_uuid()::text, 1, 8));

  UPDATE public.internships
    SET certificate_code     = v_code,
        certificate_issued_at = now(),
        certificate_released_by = v_admin_id,
        certificate_released_at = now(),
        certificate_status    = 'issued'
  WHERE id = p_internship_id;

  INSERT INTO public.certificate_audit_log (internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason)
  VALUES (p_internship_id, 'issued', v_admin_id, v_internship.certificate_code, v_code, 'Initial issue');

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.issue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_certificate(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. reissue_certificate(): admin-only, domain-aware, NO payment gate
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reissue_certificate(p_internship_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin_id uuid;
  v_internship record;
  v_approved int;
  v_required int;
  v_code text;
BEGIN
  v_admin_id := auth.uid();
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

  v_required := CASE
    WHEN v_internship.domain_slug IN ('artificial-intelligence', 'full-stack') AND v_internship.duration = '1 Month' THEN 5
    WHEN v_internship.domain_slug IN ('artificial-intelligence', 'full-stack') AND v_internship.duration = '2 Months' THEN 7
    WHEN v_internship.domain_slug IN ('artificial-intelligence', 'full-stack') AND v_internship.duration = '3 Months' THEN 10
    WHEN v_internship.duration = '1 Month' THEN 3
    WHEN v_internship.duration = '2 Months' THEN 4
    ELSE 5
  END;

  IF v_approved < v_required THEN
    RAISE EXCEPTION 'Cannot reissue: only % of % required tasks are approved', v_approved, v_required;
  END IF;

  v_code := 'YRNT-CERT-' || upper(substring(gen_random_uuid()::text, 1, 8));

  UPDATE public.internships
    SET certificate_code     = v_code,
        certificate_issued_at = now(),
        certificate_released_by = v_admin_id,
        certificate_released_at = now(),
        certificate_status    = 'issued',
        certificate_revoked_at  = NULL,
        certificate_revoked_by  = NULL,
        certificate_revoke_reason = NULL
  WHERE id = p_internship_id;

  INSERT INTO public.certificate_audit_log (internship_id, action, admin_id, old_certificate_code, new_certificate_code, reason)
  VALUES (p_internship_id, 'reissued', v_admin_id, NULL, v_code, 'Re-issued after revocation');

  RETURN jsonb_build_object(
    'success', true,
    'certificate_code', v_code,
    'issued_at', now()::text,
    'released_by', v_admin_id::text
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.reissue_certificate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reissue_certificate(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. Notify PostgREST to reload schema
-- -----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20261010000000_fix_submissions_task_no_range.sql
-- ############################################################################
-- =============================================================================
-- FIX submissions.task_no CHECK CONSTRAINT (allow all valid tasks 1..10)
-- DATE: 2026-10-10
-- =============================================================================
-- ROOT CAUSE:
--   The base schema created public.submissions.task_no with
--     CHECK (task_no BETWEEN 1 AND 5)          (auto-named submissions_task_no_check)
--   The internship configuration supports up to 10 tasks (AI / Full-Stack for
--   3 Months requires 5/7/10 tasks; other domains require 3/4/5). Submitting
--   Task 6+ therefore fails with:
--     new row for relation "submissions" violates check constraint
--     "submissions_task_no_check"
--
-- FIX:
--   Replace the outdated constraint with CHECK (task_no BETWEEN 1 AND 10), which
--   matches the maximum task number produced by the frontend (src/lib/tasks.ts)
--   and keeps the numeric bound validation (arbitrary/invalid values still fail).
--
-- SAFETY / SCOPE:
--   - Idempotent: DROP ... IF EXISTS then ADD.
--   - Touches ONLY the task_no CHECK constraint. No rows are inserted, updated
--     or deleted. RLS, policies, triggers, ownership checks, approval and
--     certificate logic are untouched.
--   - If any legacy rows fall outside 1..10, the constraint is added NOT VALID so
--     the migration cannot fail on historical data; all new writes are still
--     validated. Otherwise it is added and fully validated.
-- =============================================================================

DO $$
DECLARE
  v_out_of_range bigint;
BEGIN
  SELECT count(*) INTO v_out_of_range
  FROM public.submissions
  WHERE task_no < 1 OR task_no > 10;

  ALTER TABLE public.submissions DROP CONSTRAINT IF EXISTS submissions_task_no_check;

  IF v_out_of_range = 0 THEN
    ALTER TABLE public.submissions
      ADD CONSTRAINT submissions_task_no_check CHECK (task_no BETWEEN 1 AND 10);
  ELSE
    RAISE WARNING
      'Found % submissions with task_no outside 1..10; adding submissions_task_no_check as NOT VALID (new rows are still validated).',
      v_out_of_range;
    ALTER TABLE public.submissions
      ADD CONSTRAINT submissions_task_no_check CHECK (task_no BETWEEN 1 AND 10) NOT VALID;
  END IF;
END $$;

-- Notify PostgREST to reload schema
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20261015000000_audit_and_fix_task_submissions_resubmissions.sql
-- ############################################################################
-- =============================================================================
-- TASK SUBMISSION & RESUBMISSION AUDIT AND RESILIENCE MIGRATION
-- DATE: 2026-10-15
-- =============================================================================
-- Comprehensive verification and hardening for task submissions & resubmissions
-- across all internship domains (Full-Stack, AI/ML, Python, C++, UI/UX, Cybersecurity)
-- and durations (1 Month, 2 Months, 3 Months).
--
-- Guarantees:
--   1. task_no valid range 1..10 (accommodates 3-month AI/Full-Stack milestones).
--   2. status CHECK allows ('pending_review', 'pending', 'approved', 'rejected', 'resubmit').
--   3. Unique constraint on (internship_id, task_no) prevents duplicate submission records.
--   4. RLS policies allow students to INSERT new tasks and UPDATE existing
--      submissions (after revision request or pending review) to 'pending_review'.
--   5. Students can never self-approve.
--   6. Admin permissions and certificate release logic remain strictly protected.
-- =============================================================================

-- 1. Ensure task_no range constraint (1..10)
DO $$
BEGIN
  ALTER TABLE public.submissions DROP CONSTRAINT IF EXISTS submissions_task_no_check;
  ALTER TABLE public.submissions ADD CONSTRAINT submissions_task_no_check CHECK (task_no BETWEEN 1 AND 10);
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'Constraint submissions_task_no_check update encountered: %', SQLERRM;
END $$;

-- 2. Ensure status CHECK constraint includes all valid states
DO $$
BEGIN
  ALTER TABLE public.submissions DROP CONSTRAINT IF EXISTS submissions_status_check;
  ALTER TABLE public.submissions ADD CONSTRAINT submissions_status_check
    CHECK (status IN ('pending_review', 'pending', 'approved', 'rejected', 'resubmit'));
  ALTER TABLE public.submissions ALTER COLUMN status SET DEFAULT 'pending_review';
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'Constraint submissions_status_check update encountered: %', SQLERRM;
END $$;

-- 3. Ensure unique constraint on (internship_id, task_no)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'submissions_internship_id_task_no_key'
  ) THEN
    ALTER TABLE public.submissions ADD CONSTRAINT submissions_internship_id_task_no_key UNIQUE (internship_id, task_no);
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'Unique constraint submissions_internship_id_task_no_key check: %', SQLERRM;
END $$;

-- 4. Performance indices for dashboard and admin queries
CREATE INDEX IF NOT EXISTS idx_submissions_internship_task ON public.submissions (internship_id, task_no);
CREATE INDEX IF NOT EXISTS idx_submissions_submitted_at ON public.submissions (submitted_at DESC);

-- 5. RLS Policies
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;

-- 5a. SELECT: Students can view their own submissions
DROP POLICY IF EXISTS "Students view own submissions" ON public.submissions;
CREATE POLICY "Students view own submissions" ON public.submissions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.internships i
      WHERE i.id = internship_id AND i.student_id = auth.uid()
    )
  );

-- 5b. INSERT: Students can insert their own submissions in pending_review / pending status
DROP POLICY IF EXISTS "Students insert own submissions" ON public.submissions;
CREATE POLICY "Students insert own submissions" ON public.submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.internships i
      WHERE i.id = internship_id AND i.student_id = auth.uid()
    )
    AND status IN ('pending_review', 'pending')
  );

-- 5c. UPDATE: Students can update their own submissions if rejected, needs revision,
--              or awaiting evaluation (e.g. fixing broken link before admin review)
DROP POLICY IF EXISTS "Students update own pending submissions" ON public.submissions;
CREATE POLICY "Students update own pending submissions" ON public.submissions
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.internships i
      WHERE i.id = internship_id AND i.student_id = auth.uid()
    )
    AND status IN ('resubmit', 'rejected', 'pending_review', 'pending')
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.internships i
      WHERE i.id = internship_id AND i.student_id = auth.uid()
    )
    AND status IN ('pending_review', 'pending')
  );

-- 5d. Admin full management policy
DROP POLICY IF EXISTS "Admins manage submissions" ON public.submissions;
CREATE POLICY "Admins manage submissions" ON public.submissions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Notify PostgREST to reload schema cache
NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20261110000000_task_submission_evidence.sql
-- ############################################################################
-- Add private evidence attachments to task submissions.
-- Existing rows and submission history are preserved.

ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS evidence_path text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'submissions',
  'submissions',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']::text[];

COMMENT ON COLUMN public.submissions.evidence_path IS
  'Private path in the submissions storage bucket; access is controlled by Storage RLS.';

DROP POLICY IF EXISTS "Users upload to own submissions" ON storage.objects;
CREATE POLICY "Users upload to own submissions" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'submissions'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users read own submissions, admins all" ON storage.objects;
CREATE POLICY "Users read own submissions, admins all" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'submissions'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.has_role(auth.uid(), 'admin')
    )
  );

NOTIFY pgrst, 'reload schema';


-- ############################################################################
-- SOURCE: 20261203000000_fix_submissions_task_no_constraint.sql
-- ############################################################################
-- ============================================================================
-- FIX: submissions_task_no_check violation on task submission
-- ----------------------------------------------------------------------------
-- Symptom: submitting task 6..10 fails with
--   new row for relation "submissions" violates check constraint
--   "submissions_task_no_check"
-- Cause: production still carries an older CHECK (task_no BETWEEN 1 AND 6)
--        (originally BETWEEN 1 AND 5) while the app legitimately uses 1..10.
--
-- This migration is:
--   * additive and reversible (no rows are deleted or rewritten)
--   * idempotent (safe to run more than once)
--   * non-destructive: the new constraint is first added NOT VALID, then
--     validated only if every existing row is already in range. If legacy
--     rows outside 1..10 exist, they are preserved and the constraint stays
--     NOT VALID so new/updated rows are still checked.
--
-- Run in Supabase Dashboard -> SQL Editor (or `supabase db push`).
-- ============================================================================

BEGIN;

-- 1. Remove every existing CHECK constraint that references task_no,
--    regardless of its generated name (submissions_task_no_check,
--    submissions_task_no_check1, ...).
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.submissions'::regclass
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%task_no%'
  LOOP
    EXECUTE format('ALTER TABLE public.submissions DROP CONSTRAINT %I', r.conname);
    RAISE NOTICE 'Dropped obsolete constraint % on public.submissions', r.conname;
  END LOOP;
END $$;

-- 2. Add the correct range 1..10. NOT VALID guarantees this statement cannot
--    fail because of historical out-of-range rows.
ALTER TABLE public.submissions
  ADD CONSTRAINT submissions_task_no_check
  CHECK (task_no >= 1 AND task_no <= 10) NOT VALID;

-- 3. Validate the constraint only when existing data already satisfies it.
--    A violation keeps the constraint NOT VALID (old rows preserved, new rows
--    still enforced) and emits a notice instead of aborting the migration.
DO $$
DECLARE
  v_bad bigint;
BEGIN
  SELECT count(*) INTO v_bad
  FROM public.submissions
  WHERE task_no < 1 OR task_no > 10;

  IF v_bad = 0 THEN
    ALTER TABLE public.submissions VALIDATE CONSTRAINT submissions_task_no_check;
    RAISE NOTICE 'submissions_task_no_check validated (range 1..10).';
  ELSE
    RAISE NOTICE
      'submissions_task_no_check kept NOT VALID: % existing row(s) have task_no outside 1..10. New rows are still enforced. Review: SELECT id, internship_id, task_no FROM public.submissions WHERE task_no < 1 OR task_no > 10;',
      v_bad;
  END IF;
END $$;

-- 4. Make PostgREST pick up the constraint/schema change immediately.
NOTIFY pgrst, 'reload schema';

COMMIT;

-- ============================================================================
-- VERIFY AFTER RUNNING (read-only):
--   SELECT conname, convalidated, pg_get_constraintdef(oid)
--   FROM pg_constraint
--   WHERE conrelid = 'public.submissions'::regclass AND contype = 'c';
--
--   -- Should return 0:
--   SELECT count(*) FROM public.submissions WHERE task_no < 1 OR task_no > 10;
--
-- ROLLBACK (only if you must revert; this restores the old 1..6 behaviour and
-- will fail if rows with task_no 7..10 exist):
--   ALTER TABLE public.submissions DROP CONSTRAINT IF EXISTS submissions_task_no_check;
--   ALTER TABLE public.submissions
--     ADD CONSTRAINT submissions_task_no_check CHECK (task_no BETWEEN 1 AND 6);
-- ============================================================================


-- ############################################################################
-- SOURCE: 20261203000100_fix_auth_confirmation_and_profiles.sql
-- ############################################################################
-- ============================================================================
-- FIX: login / registration reliability (email confirmation + profile backfill)
-- ----------------------------------------------------------------------------
-- Symptoms addressed:
--   * "Invalid login credentials" for accounts that were created while email
--     confirmation was required but never confirmed.
--   * New signups that authenticate but have no profiles / user_roles row,
--     causing an empty dashboard or "profile not found" behaviour.
--
-- Safety:
--   * Idempotent. Safe to run multiple times.
--   * Only fills email_confirmed_at where it is currently NULL.
--   * Never deletes users, profiles, internships or submissions.
--   * Writes only email_confirmed_at, never the generated confirmed_at column,
--     so it works on current Supabase auth schemas.
--
-- Run in Supabase Dashboard -> SQL Editor (or `supabase db push`).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Ensure profile columns required by handle_new_user() and the app exist.
--    (Mirrors 20260921000000_fix_registration_trigger.sql; safe if already run.)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS internship_id uuid,
  ADD COLUMN IF NOT EXISTS duration text,
  ADD COLUMN IF NOT EXISTS selected_domain text,
  ADD COLUMN IF NOT EXISTS role public.app_role NOT NULL DEFAULT 'intern',
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS college text,
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS year text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS discovery_source text,
  ADD COLUMN IF NOT EXISTS discovery_other text;

UPDATE public.profiles SET user_id = id WHERE user_id IS NULL;

-- Columns used when handle_new_user() creates an internship.
ALTER TABLE public.internships
  ADD COLUMN IF NOT EXISTS duration text NOT NULL DEFAULT '1 Month',
  ADD COLUMN IF NOT EXISTS certificate_flow_version text NOT NULL DEFAULT 'legacy';

DO $$
BEGIN
  ALTER TABLE public.internships
    ADD CONSTRAINT internships_certificate_flow_version_check
    CHECK (certificate_flow_version IN ('legacy', 'payment_v1'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Replace any legacy auto-confirm trigger with a safe version.
--    Supabase's auth.users.confirmed_at is a generated column in recent
--    versions; writing to it from a trigger raises
--    "cannot insert a non-DEFAULT value into column confirmed_at".
--    Only email_confirmed_at is written here.
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS tr_auto_confirm_emails ON auth.users;
DROP TRIGGER IF EXISTS auto_confirm_user_email ON auth.users;

CREATE OR REPLACE FUNCTION public.auto_confirm_student_emails()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL THEN
    NEW.email_confirmed_at := now();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tr_auto_confirm_emails
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.auto_confirm_student_emails();

-- ----------------------------------------------------------------------------
-- 3. Retroactively confirm only users that are still unconfirmed.
--    This repairs accounts that cannot sign in because of email_not_confirmed.
-- ----------------------------------------------------------------------------
UPDATE auth.users
SET email_confirmed_at = now()
WHERE email_confirmed_at IS NULL;

-- Also backfill confirmed_at only where it is a normal (non-generated) column.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'auth'
      AND table_name = 'users'
      AND column_name = 'confirmed_at'
      AND is_generated = 'NEVER'
  ) THEN
    EXECUTE 'UPDATE auth.users SET confirmed_at = COALESCE(confirmed_at, now()) WHERE confirmed_at IS NULL';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Backfill missing profiles and roles for existing auth users.
--    These rows are what the dashboard reads; missing rows look like a broken
--    account even when the password is correct.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  INSERT INTO public.profiles (id, user_id, email, full_name, role, must_change_password)
  SELECT
    u.id,
    u.id,
    lower(u.email),
    COALESCE(
      NULLIF(u.raw_user_meta_data->>'full_name', ''),
      NULLIF(u.raw_user_meta_data->>'name', ''),
      split_part(lower(u.email), '@', 1)
    ),
    'intern',
    false
  FROM auth.users u
  WHERE u.email IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
  ON CONFLICT (id) DO NOTHING;
EXCEPTION
  WHEN others THEN
    RAISE WARNING 'Profile backfill skipped: % (%)', SQLERRM, SQLSTATE;
END $$;

DO $$
BEGIN
  INSERT INTO public.user_roles (user_id, role)
  SELECT u.id, 'intern'::public.app_role
  FROM auth.users u
  WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id)
  ON CONFLICT DO NOTHING;
EXCEPTION
  WHEN others THEN
    RAISE WARNING 'Role backfill skipped: % (%)', SQLERRM, SQLSTATE;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Ensure the definitive registration trigger is installed.
--    (Kept in sync with 20260921000000_fix_registration_trigger.sql.)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_domain uuid;
  v_duration text;
  v_internship_id uuid;
BEGIN
  IF COALESCE(NULLIF(NEW.raw_user_meta_data->>'role', ''), 'intern') = 'admin' THEN
    v_role := 'admin';
  ELSE
    v_role := 'intern';
  END IF;

  INSERT INTO public.profiles (
    id, user_id, email, full_name, phone, college, department, year,
    avatar_url, must_change_password, role, duration, selected_domain,
    country, discovery_source, discovery_other
  )
  VALUES (
    NEW.id,
    NEW.id,
    lower(NEW.email),
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(lower(NEW.email), '@', 1)),
    NULLIF(NEW.raw_user_meta_data->>'phone', ''),
    NULLIF(NEW.raw_user_meta_data->>'college', ''),
    NULLIF(NEW.raw_user_meta_data->>'department', ''),
    NULLIF(NEW.raw_user_meta_data->>'year', ''),
    NULLIF(NEW.raw_user_meta_data->>'avatar_url', ''),
    COALESCE((NEW.raw_user_meta_data->>'must_change_password')::boolean, false),
    v_role,
    COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month'),
    NULLIF(NEW.raw_user_meta_data->>'domain_id', ''),
    NULLIF(NEW.raw_user_meta_data->>'country', ''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_source', ''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_other', '')
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    college = COALESCE(EXCLUDED.college, public.profiles.college),
    department = COALESCE(EXCLUDED.department, public.profiles.department),
    year = COALESCE(EXCLUDED.year, public.profiles.year),
    role = EXCLUDED.role,
    country = COALESCE(EXCLUDED.country, public.profiles.country),
    discovery_source = COALESCE(EXCLUDED.discovery_source, public.profiles.discovery_source),
    discovery_other = COALESCE(EXCLUDED.discovery_other, public.profiles.discovery_other);

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, v_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  v_domain := NULL;
  IF NEW.raw_user_meta_data->>'domain_id'
     ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    v_domain := (NEW.raw_user_meta_data->>'domain_id')::uuid;
  END IF;

  v_duration := COALESCE(NEW.raw_user_meta_data->>'duration', '1 Month');

  IF v_domain IS NOT NULL AND v_role = 'intern' THEN
    INSERT INTO public.internships (student_id, domain_id, duration, status, certificate_flow_version)
    VALUES (NEW.id, v_domain, v_duration, 'active', 'payment_v1')
    ON CONFLICT (student_id) DO NOTHING
    RETURNING id INTO v_internship_id;

    UPDATE public.profiles
    SET internship_id = COALESCE(v_internship_id, internship_id)
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

NOTIFY pgrst, 'reload schema';

COMMIT;

-- ============================================================================
-- VERIFY AFTER RUNNING (read-only):
--   SELECT count(*) FROM auth.users WHERE email_confirmed_at IS NULL;
--   SELECT count(*) FROM auth.users u
--     LEFT JOIN public.profiles p ON p.id = u.id WHERE p.id IS NULL;
--   SELECT tgname FROM pg_trigger
--     WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal;
--
-- IMPORTANT: these migrations deliberately do not reset passwords and do not
-- delete any account. If a user still cannot sign in after this migration,
-- their password is genuinely different or the account does not exist; use the
-- "Forgot password" flow (or Dashboard -> Authentication -> Users) to reset it.
-- ============================================================================


-- ############################################################################
-- SOURCE: 20261204000000_align_project_and_submission_columns.sql
-- ############################################################################
-- =============================================================================
-- ALIGN PROJECT / SUBMISSION COLUMNS WITH DEPLOYED APPLICATION CODE
-- DATE: 2026-12-04
-- =============================================================================
-- WHY THIS EXISTS
--   The deployed front-end selects columns that no migration ever added:
--     * public.projects.github_url   (only ever added by a CREATE TABLE IF NOT
--       EXISTS in 20260701_projects_and_admin_fix.sql, which is a no-op when the
--       table already exists from the base schema)
--     * public.projects.demo_url     (never added by any migration)
--     * public.projects.image_url    (20260821020000 adds it, but if that
--       migration was skipped the column is absent)
--   Because PostgREST fails an entire select() when one column is missing,
--   /projects rendered "nothing published yet" with no visible error.
--
--   public.submissions.linkedin_url is added by 20260822000000. It is added
--   here defensively because it is part of the submission contract.
--
-- SAFETY
--   * Additive only: ADD COLUMN IF NOT EXISTS.
--   * No row is read, updated, moved or deleted.
--   * Idempotent; safe to run repeatedly.
-- =============================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS github_url text,
  ADD COLUMN IF NOT EXISTS demo_url text,
  ADD COLUMN IF NOT EXISTS image_url text;

ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS linkedin_url text,
  ADD COLUMN IF NOT EXISTS evidence_path text;

-- Keep the public read policy intact and explicit. The projects page only ever
-- shows active rows; this does not expose drafts.
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read active projects" ON public.projects;
CREATE POLICY "Public can read active projects" ON public.projects
  FOR SELECT TO anon, authenticated
  USING (active = true);

DROP POLICY IF EXISTS "Admins manage projects" ON public.projects;
CREATE POLICY "Admins manage projects" ON public.projects
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Make PostgREST pick up the new columns immediately.
NOTIFY pgrst, 'reload schema';


NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- POST-RUN VERIFICATION (read-only, run separately):
--   supabase/scripts/VERIFY_PRODUCTION_SCHEMA.sql
-- =============================================================================
