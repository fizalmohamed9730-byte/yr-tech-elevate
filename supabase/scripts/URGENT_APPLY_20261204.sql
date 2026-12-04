-- =============================================================================
-- URGENT PRODUCTION APPLY (single paste) - 2026-12-04
-- Run in Supabase SQL Editor, project uhjowcyhbmvradwycpig.
-- Applies: submission evidence column + task_no 1..10 + private storage bucket,
-- then new-registration student role + auto-confirm for NEW users only.
-- Additive; no row is deleted, updated or bulk-confirmed.
-- =============================================================================

-- =============================================================================
-- URGENT PRODUCTION REPAIR â€” TASK SUBMISSION / HISTORY / ADMIN REVIEW
-- DATE: 2026-12-04
-- =============================================================================
-- SCOPE (four production problems only):
--   1. Student cannot submit a task.
--   2. Student cannot fetch previous submissions / statuses / feedback.
--   3. Admin cannot fetch submissions for review.
--   4. Task numbers above 5 are rejected (3-month AI / Full-Stack need 1..10).
--
-- VERIFIED CAUSE
--   The deployed app reads and writes public.submissions.evidence_path, but the
--   production column does not exist. PostgREST rejects the whole query/write
--   with 42703. The production task_no CHECK also allows only 1..5.
--
-- SAFETY
--   * No table is dropped or recreated.
--   * No row is deleted or updated.
--   * evidence_path is nullable, so existing 534 submissions remain valid.
--   * The task_no constraint is widened only after validating all existing rows.
--   * The storage bucket is created only if missing, and forced private.
--   * Idempotent: safe to run more than once.
-- =============================================================================

-- 1. The missing column that breaks every submission read and write ----------
ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS evidence_path text;

COMMENT ON COLUMN public.submissions.evidence_path IS
  'Private path in the submissions storage bucket; access is controlled by Storage RLS.';

-- 2. Allow task numbers 1..10 ------------------------------------------------
-- Drop every existing CHECK constraint that mentions task_no (the production
-- name may differ), then add the correct range without deleting data.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.submissions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%task_no%'
  LOOP
    EXECUTE format('ALTER TABLE public.submissions DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.submissions
  ADD CONSTRAINT submissions_task_no_check
  CHECK (task_no BETWEEN 1 AND 10) NOT VALID;

-- Validates existing rows (currently 1..5). If any legacy row were outside the
-- range this statement fails loudly and changes nothing; no row is deleted.
ALTER TABLE public.submissions VALIDATE CONSTRAINT submissions_task_no_check;

-- 3. Private storage bucket for evidence -------------------------------------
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

-- 4. Refresh PostgREST's schema cache so the new column is visible immediately -
NOTIFY pgrst, 'reload schema';


-- =============================================================================
-- REGISTRATION POLICY â€” NEW SIGNUPS GET 'student', AUTO-CONFIRMED
-- DATE: 2026-12-04
-- =============================================================================
-- SCOPE
--   * Every NEW public registration receives the 'student' role.
--   * Admin can never be assigned from public metadata.
--   * An internship is created only when a domain is selected.
--   * New signups are auto-confirmed (they cannot read a confirmation email
--     because the portal uses password sign-up immediately).
--
-- WHAT THIS DOES NOT DO
--   * Does NOT convert the existing 938 'intern' accounts.
--   * Does NOT modify the existing admin role.
--   * Does NOT confirm existing unconfirmed users (that requires an explicit,
--     per-account operational decision).
--   * Does NOT reset any password.
--
-- SAFETY
--   * CREATE OR REPLACE FUNCTION + trigger recreation only.
--   * Existing profiles/internships are preserved. ON CONFLICT keeps old data.
--   * Idempotent.
-- =============================================================================

-- 1. Auto-confirm only NEW auth users (BEFORE INSERT on auth.users) -----------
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

DROP TRIGGER IF EXISTS tr_auto_confirm_emails ON auth.users;
DROP TRIGGER IF EXISTS auto_confirm_user_email ON auth.users;
CREATE TRIGGER tr_auto_confirm_emails
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.auto_confirm_student_emails();

-- 2. New registrations are students, never admins ----------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role := 'student';
  v_domain uuid;
  v_duration text;
  v_internship_id uuid;
BEGIN
  -- Public metadata is never trusted for privilege. Everyone is a student.
  INSERT INTO public.profiles (
    id, user_id, email, full_name, phone, college, department, year,
    avatar_url, must_change_password, role, duration, selected_domain
  )
  VALUES (
    NEW.id,
    NEW.id,
    lower(NEW.email),
    COALESCE(
      NULLIF(NEW.raw_user_meta_data->>'full_name', ''),
      NULLIF(NEW.raw_user_meta_data->>'name', ''),
      split_part(lower(NEW.email), '@', 1)
    ),
    NULLIF(NEW.raw_user_meta_data->>'phone', ''),
    NULLIF(NEW.raw_user_meta_data->>'college', ''),
    NULLIF(NEW.raw_user_meta_data->>'department', ''),
    NULLIF(NEW.raw_user_meta_data->>'year', ''),
    NULLIF(NEW.raw_user_meta_data->>'avatar_url', ''),
    false,
    v_role,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'duration', ''), '1 Month'),
    NULLIF(NEW.raw_user_meta_data->>'domain_id', '')
  )
  ON CONFLICT (id) DO UPDATE SET
    email      = EXCLUDED.email,
    full_name  = COALESCE(public.profiles.full_name,  EXCLUDED.full_name),
    phone      = COALESCE(public.profiles.phone,      EXCLUDED.phone),
    college    = COALESCE(public.profiles.college,    EXCLUDED.college),
    department = COALESCE(public.profiles.department, EXCLUDED.department),
    year       = COALESCE(public.profiles.year,       EXCLUDED.year);

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, v_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  -- Create an internship only when a valid domain was selected.
  v_domain := NULL;
  IF NEW.raw_user_meta_data->>'domain_id'
     ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    v_domain := (NEW.raw_user_meta_data->>'domain_id')::uuid;
  END IF;

  IF v_domain IS NOT NULL THEN
    v_duration := COALESCE(NULLIF(NEW.raw_user_meta_data->>'duration', ''), '1 Month');

    IF NOT EXISTS (SELECT 1 FROM public.internships WHERE student_id = NEW.id) THEN
      INSERT INTO public.internships (student_id, domain_id, duration, status)
      VALUES (NEW.id, v_domain, v_duration, 'active')
      RETURNING id INTO v_internship_id;
    END IF;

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

-- 3. New profile rows default to student (existing rows unchanged) -----------
ALTER TABLE public.profiles
  ALTER COLUMN role SET DEFAULT 'student';

NOTIFY pgrst, 'reload schema';
