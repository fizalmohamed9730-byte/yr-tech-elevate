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
