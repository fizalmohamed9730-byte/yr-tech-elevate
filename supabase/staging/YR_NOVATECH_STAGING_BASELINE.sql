-- ============================================================================
-- YR NOVATECH — HARDENED STAGING-ONLY BASELINE SCHEMA
-- ============================================================================
-- PURPOSE:
--   Initialize a COMPLETELY EMPTY, ISOLATED Supabase Free-tier STAGING project
--   (e.g., yxuqrrrltgdybnzgooat) with the core application schema required
--   BEFORE running:
--     1. supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql (preflight)
--     2. The six 2026122609* migrations (exact order in migration-order.txt)
--     3. supabase/migrations/20261231090000_manual_upi_certificate_payments.sql
--     4. supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql (post-apply)
--
-- HARDENED CHANGES VS. APPLY_ALL_FRESH_DATABASE.sql:
--   * Removes public.promote_to_admin(text) entirely (no unguarded bootstrap).
--   * Replaces metadata-trusting handle_new_user() with the student-only
--     implementation from 20261204020000 (ignores raw_user_meta_data->>'role').
--   * Sets public.profiles.role default to 'student'.
--   * Removes unsafe certificate_audit_log INSERT policy (WITH CHECK (true)).
--   * Removes hardcoded legacy UPI ID ('fizalabbas@sbi') from certificate_payments.
--   * Locks legacy app_settings & certificate_payments to service_role (no
--     permissive client policies).
--   * Includes post-Oct schema columns directly:
--       - projects.{github_url, demo_url, image_url}
--       - submissions.{linkedin_url, evidence_path} + task_no BETWEEN 1 AND 10
--       - profiles.{country, discovery_source, discovery_other}
--   * Forces private storage buckets (resumes, submissions, offer-letters) to
--     public = false with MIME/size limit on submissions (10 MB).
--   * Removes duplicated legacy sections 21 & 22 (superseded by 2026122609*).
--   * Preserves 2026 free internship, task, offer-letter, and admin workflows.
--
-- DO NOT RUN ON PRODUCTION (uhjowcyhbmvradwycpig).
-- ============================================================================

BEGIN;

-- ------------------------- 1. ENUMS -----------------------------------------
DO $$
BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'student', 'intern');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE public.internship_status AS ENUM ('pending', 'active', 'completed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Ensure legacy unsafe bootstrap RPC cannot exist even on re-run.
DROP FUNCTION IF EXISTS public.promote_to_admin(text);

-- ------------------------- 2. user_roles & has_role() -----------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role       public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  );
$$;

REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users can view their own roles" ON public.user_roles;
DROP POLICY IF EXISTS "Users view own roles" ON public.user_roles;
CREATE POLICY "Users can view their own roles" ON public.user_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can view all roles" ON public.user_roles;
CREATE POLICY "Admins can view all roles" ON public.user_roles
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can manage roles" ON public.user_roles;
CREATE POLICY "Admins can manage roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ------------------------- 3. Helper: updated_at trigger --------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

-- ------------------------- 4. profiles --------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id                   uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  user_id              uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name            text,
  email                text,
  phone                text,
  bio                  text,
  avatar_url           text,
  github_url           text,
  linkedin_url         text,
  portfolio_url        text,
  resume_url           text,
  college              text,
  department           text,
  year                 text,
  must_change_password boolean NOT NULL DEFAULT false,
  internship_id        uuid,
  duration             text,
  selected_domain      text,
  role                 public.app_role NOT NULL DEFAULT 'student',
  country              text,
  discovery_source     text,
  discovery_other      text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own profile" ON public.profiles;
CREATE POLICY "Users view own profile" ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "Admins view all profiles" ON public.profiles;
CREATE POLICY "Admins view all profiles" ON public.profiles
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
CREATE POLICY "Users insert own profile" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Admins manage profiles" ON public.profiles;
CREATE POLICY "Admins manage profiles" ON public.profiles
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP TRIGGER IF EXISTS profiles_set_updated_at ON public.profiles;
CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent students from forging privileged profile fields on INSERT or UPDATE:
--   * Locked on INSERT/UPDATE: id, user_id, role, created_at, internship_id,
--     duration, selected_domain, email (email matches auth.users on signup).
--   * must_change_password: may only transition true -> false (password change).
--   * Preserves student-editable profile fields: full_name, phone, bio,
--     avatar_url, github_url, linkedin_url, portfolio_url, resume_url,
--     college, department, year, country, discovery_source, discovery_other.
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
      NEW.user_id := auth.uid();
      NEW.internship_id := NULL;
      NEW.must_change_password := false;
      NEW.duration := NULL;
      NEW.selected_domain := NULL;
      NEW.email := lower(COALESCE(NULLIF(btrim(NEW.email), ''), ''));
      RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Students cannot modify id';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Students cannot modify created_at';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Students cannot modify role';
    END IF;
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'Students cannot modify user_id';
    END IF;
    IF NEW.internship_id IS DISTINCT FROM OLD.internship_id THEN
      RAISE EXCEPTION 'Students cannot modify internship_id';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Students cannot modify email';
    END IF;
    IF NEW.duration IS DISTINCT FROM OLD.duration THEN
      RAISE EXCEPTION 'Students cannot modify duration';
    END IF;
    IF NEW.selected_domain IS DISTINCT FROM OLD.selected_domain THEN
      RAISE EXCEPTION 'Students cannot modify selected_domain';
    END IF;
    IF NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
       AND NOT (OLD.must_change_password = true AND NEW.must_change_password = false) THEN
      RAISE EXCEPTION 'Students cannot modify must_change_password';
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.protect_profile_registration_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_profile_registration_fields ON public.profiles;
CREATE TRIGGER protect_profile_registration_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_registration_fields();

COMMENT ON COLUMN public.profiles.country IS 'Country selected during registration';
COMMENT ON COLUMN public.profiles.discovery_source IS 'How the user heard about YR NOVATECH';
COMMENT ON COLUMN public.profiles.discovery_other IS 'Free-text when discovery_source is Other';

-- ------------------------- 5. domains ---------------------------------------
CREATE TABLE IF NOT EXISTS public.domains (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text,
  icon        text,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.domains TO anon, authenticated;
GRANT ALL ON public.domains TO service_role;
ALTER TABLE public.domains ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view active domains" ON public.domains;
CREATE POLICY "Anyone can view active domains" ON public.domains
  FOR SELECT USING (active = true);

DROP POLICY IF EXISTS "Admins manage domains" ON public.domains;
CREATE POLICY "Admins manage domains" ON public.domains
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.domains (slug, name, description, icon) VALUES
  ('full-stack',              'Full Stack Development',                      'MERN, Next.js, Postgres, deployments.', 'Code'),
  ('ui-ux',                   'UI/UX Design',                                'Figma, design systems, user research.', 'Palette'),
  ('python',                  'Python Programming',                          'Scripting, automation, backend with FastAPI.', 'Terminal'),
  ('cpp',                     'C++ Programming',                             'DSA, OOP, competitive problem solving.', 'Cpu'),
  ('cyber-security',          'Cyber Security',                              'Ethical hacking, web security, CTF challenges.', 'Shield'),
  ('artificial-intelligence', 'Artificial Intelligence & Machine Learning',  'Data analysis, prediction models, spam email detection, chatbots.', 'Cpu')
ON CONFLICT (slug) DO NOTHING;

-- ------------------------- 6. batches ---------------------------------------
CREATE TABLE IF NOT EXISTS public.batches (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  start_date date NOT NULL,
  end_date   date NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.batches TO authenticated;
GRANT ALL ON public.batches TO service_role;
ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated view batches" ON public.batches;
CREATE POLICY "Authenticated view batches" ON public.batches
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins manage batches" ON public.batches;
CREATE POLICY "Admins manage batches" ON public.batches
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ------------------------- 7. internships -----------------------------------
CREATE TABLE IF NOT EXISTS public.internships (
  id                              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_code                 text NOT NULL UNIQUE,
  student_id                      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  domain_id                       uuid NOT NULL REFERENCES public.domains(id),
  batch_id                        uuid REFERENCES public.batches(id),
  status                          public.internship_status NOT NULL DEFAULT 'pending',
  duration                        text NOT NULL DEFAULT '1 Month'
                                    CHECK (duration IN ('1 Month', '2 Months', '3 Months')),
  progress_percent                int NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  offer_letter_code               text UNIQUE,
  offer_issued_at                 timestamptz,
  certificate_code                text UNIQUE,
  certificate_issued_at           timestamptz,
  certificate_released_by         uuid,
  certificate_released_at         timestamptz,
  certificate_flow_version        text NOT NULL DEFAULT 'legacy'
                                    CHECK (certificate_flow_version IN ('legacy', 'payment_v1')),
  certificate_status              text NOT NULL DEFAULT 'none',
  certificate_revoked_at          timestamptz,
  certificate_revoked_by          uuid,
  certificate_revoke_reason       text,
  offer_letter_email_sent         boolean NOT NULL DEFAULT false,
  offer_letter_email_sent_at      timestamptz,
  offer_letter_email_error        text,
  offer_letter_resend_message_id  text,
  certificate_email_sent          boolean NOT NULL DEFAULT false,
  certificate_email_sent_at       timestamptz,
  certificate_email_error         text,
  certificate_resend_message_id   text,
  started_at                      timestamptz,
  completed_at                    timestamptz,
  created_at                      timestamptz NOT NULL DEFAULT now(),
  updated_at                      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS internships_one_per_student ON public.internships (student_id);

GRANT SELECT, INSERT, UPDATE ON public.internships TO authenticated;
GRANT ALL ON public.internships TO service_role;
ALTER TABLE public.internships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students view own internships" ON public.internships;
CREATE POLICY "Students view own internships" ON public.internships
  FOR SELECT TO authenticated USING (student_id = auth.uid());

DROP POLICY IF EXISTS "Admins view all internships" ON public.internships;
CREATE POLICY "Admins view all internships" ON public.internships
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Students create own internship" ON public.internships;
CREATE POLICY "Students create own internship" ON public.internships
  FOR INSERT TO authenticated WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS "Students update own internship" ON public.internships;
CREATE POLICY "Students update own internship" ON public.internships
  FOR UPDATE TO authenticated
  USING (student_id = auth.uid())
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS "Admins manage internships" ON public.internships;
CREATE POLICY "Admins manage internships" ON public.internships
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP TRIGGER IF EXISTS internships_set_updated_at ON public.internships;
CREATE TRIGGER internships_set_updated_at
  BEFORE UPDATE ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE SEQUENCE IF NOT EXISTS public.internship_code_seq START WITH 1;

CREATE OR REPLACE FUNCTION public.generate_internship_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year text := to_char(now(), 'YYYY');
  v_code text;
BEGIN
  v_code := 'YRN' || v_year || lpad(nextval('public.internship_code_seq')::text, 5, '0');
  WHILE EXISTS (SELECT 1 FROM public.internships WHERE internship_code = v_code) LOOP
    v_code := 'YRN' || v_year || lpad(nextval('public.internship_code_seq')::text, 5, '0');
  END LOOP;
  NEW.internship_code := v_code;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.generate_internship_code() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tr_generate_internship_code ON public.internships;
CREATE TRIGGER tr_generate_internship_code
  BEFORE INSERT ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.generate_internship_code();

CREATE OR REPLACE FUNCTION public.issue_offer_letter()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'active' AND NEW.offer_letter_code IS NULL THEN
    NEW.offer_letter_code := 'YRN-OL-' || upper(substring(gen_random_uuid()::text, 1, 8));
    NEW.offer_issued_at := now();
    IF NEW.started_at IS NULL THEN NEW.started_at := now(); END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.issue_offer_letter() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS internships_issue_offer ON public.internships;
CREATE TRIGGER internships_issue_offer
  BEFORE UPDATE ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.issue_offer_letter();

-- Harden protect_certificate_fields on INSERT AND UPDATE:
--   * Blocks student INSERT forgery of cohort timestamp, identity, status,
--     offer-letter, email-tracking, flow-version, certificate, and progress
--     fields.
--   * Blocks student UPDATE of every server-managed / privileged column in
--     public.internships: id, created_at, internship_code, student_id,
--     domain_id, batch_id, duration, status, progress_percent,
--     offer_letter_code, offer_issued_at, started_at, completed_at,
--     certificate_code, certificate_issued_at, certificate_released_by,
--     certificate_released_at, certificate_flow_version, certificate_status,
--     certificate_revoked_at, certificate_revoked_by,
--     certificate_revoke_reason, offer_letter_email_*, offer_letter_resend_*,
--     certificate_email_*, certificate_resend_*.
--   * Allows ONLY progress_percent / status / completed_at when invoked by the
--     nested recalc_internship_progress() trigger (pg_trigger_depth() > 1 AND
--     transaction-local flag yrn.internal_progress_recalc = '1'), never from a
--     direct client UPDATE.
CREATE OR REPLACE FUNCTION public.protect_certificate_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allow_progress_recalc boolean :=
    pg_trigger_depth() > 1
    AND current_setting('yrn.internal_progress_recalc', true) = '1';
BEGIN
  IF auth.role() IN ('authenticated', 'anon')
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.created_at := now();
      NEW.batch_id := NULL;
      NEW.status := 'pending'::public.internship_status;
      NEW.progress_percent := 0;
      NEW.offer_letter_code := NULL;
      NEW.offer_issued_at := NULL;
      NEW.started_at := NULL;
      NEW.completed_at := NULL;
      NEW.certificate_code := NULL;
      NEW.certificate_issued_at := NULL;
      NEW.certificate_released_by := NULL;
      NEW.certificate_released_at := NULL;
      NEW.certificate_flow_version := 'legacy';
      NEW.certificate_status := 'none';
      NEW.certificate_revoked_at := NULL;
      NEW.certificate_revoked_by := NULL;
      NEW.certificate_revoke_reason := NULL;
      NEW.offer_letter_email_sent := false;
      NEW.offer_letter_email_sent_at := NULL;
      NEW.offer_letter_email_error := NULL;
      NEW.offer_letter_resend_message_id := NULL;
      NEW.certificate_email_sent := false;
      NEW.certificate_email_sent_at := NULL;
      NEW.certificate_email_error := NULL;
      NEW.certificate_resend_message_id := NULL;
      RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Students cannot modify id';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Students cannot modify created_at';
    END IF;
    IF NEW.internship_code IS DISTINCT FROM OLD.internship_code THEN
      RAISE EXCEPTION 'Students cannot modify internship_code';
    END IF;
    IF NEW.student_id IS DISTINCT FROM OLD.student_id THEN
      RAISE EXCEPTION 'Students cannot modify student_id';
    END IF;
    IF NEW.domain_id IS DISTINCT FROM OLD.domain_id THEN
      RAISE EXCEPTION 'Students cannot modify domain_id';
    END IF;
    IF NEW.batch_id IS DISTINCT FROM OLD.batch_id THEN
      RAISE EXCEPTION 'Students cannot modify batch_id';
    END IF;
    IF NEW.duration IS DISTINCT FROM OLD.duration THEN
      RAISE EXCEPTION 'Students cannot modify duration';
    END IF;
    IF NEW.offer_letter_code IS DISTINCT FROM OLD.offer_letter_code THEN
      RAISE EXCEPTION 'Students cannot modify offer_letter_code';
    END IF;
    IF NEW.offer_issued_at IS DISTINCT FROM OLD.offer_issued_at THEN
      RAISE EXCEPTION 'Students cannot modify offer_issued_at';
    END IF;
    IF NEW.started_at IS DISTINCT FROM OLD.started_at THEN
      RAISE EXCEPTION 'Students cannot modify started_at';
    END IF;
    IF NOT v_allow_progress_recalc THEN
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'Students cannot modify status';
      END IF;
      IF NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
        RAISE EXCEPTION 'Students cannot modify completed_at';
      END IF;
      IF NEW.progress_percent IS DISTINCT FROM OLD.progress_percent THEN
        RAISE EXCEPTION 'Students cannot modify progress_percent';
      END IF;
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
    IF NEW.certificate_flow_version IS DISTINCT FROM OLD.certificate_flow_version THEN
      RAISE EXCEPTION 'Students cannot modify certificate_flow_version';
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
    IF NEW.offer_letter_email_sent IS DISTINCT FROM OLD.offer_letter_email_sent
       OR NEW.offer_letter_email_sent_at IS DISTINCT FROM OLD.offer_letter_email_sent_at
       OR NEW.offer_letter_email_error IS DISTINCT FROM OLD.offer_letter_email_error
       OR NEW.offer_letter_resend_message_id IS DISTINCT FROM OLD.offer_letter_resend_message_id THEN
      RAISE EXCEPTION 'Students cannot modify offer_letter_email fields';
    END IF;
    IF NEW.certificate_email_sent IS DISTINCT FROM OLD.certificate_email_sent
       OR NEW.certificate_email_sent_at IS DISTINCT FROM OLD.certificate_email_sent_at
       OR NEW.certificate_email_error IS DISTINCT FROM OLD.certificate_email_error
       OR NEW.certificate_resend_message_id IS DISTINCT FROM OLD.certificate_resend_message_id THEN
      RAISE EXCEPTION 'Students cannot modify certificate_email fields';
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.protect_certificate_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_certificate_fields ON public.internships;
CREATE TRIGGER protect_certificate_fields
  BEFORE INSERT OR UPDATE ON public.internships
  FOR EACH ROW EXECUTE FUNCTION public.protect_certificate_fields();

-- ------------------------- 8. submissions -----------------------------------
CREATE TABLE IF NOT EXISTS public.submissions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_id uuid NOT NULL REFERENCES public.internships(id) ON DELETE CASCADE,
  task_no       int NOT NULL,
  CONSTRAINT submissions_task_no_check CHECK (task_no BETWEEN 1 AND 10),
  github_url    text,
  project_url   text,
  drive_url     text,
  linkedin_url  text,
  evidence_path text,
  notes         text,
  status        text NOT NULL DEFAULT 'pending_review'
                  CHECK (status IN ('pending_review', 'pending', 'approved', 'rejected', 'resubmit')),
  feedback      text,
  submitted_at  timestamptz NOT NULL DEFAULT now(),
  reviewed_at   timestamptz,
  reviewed_by   uuid REFERENCES auth.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (internship_id, task_no)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.submissions TO authenticated;
GRANT ALL ON public.submissions TO service_role;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students view own submissions" ON public.submissions;
CREATE POLICY "Students view own submissions" ON public.submissions
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.internships i WHERE i.id = internship_id AND i.student_id = auth.uid()));

DROP POLICY IF EXISTS "Students insert own submissions" ON public.submissions;
CREATE POLICY "Students insert own submissions" ON public.submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.internships i WHERE i.id = internship_id AND i.student_id = auth.uid())
    AND status = 'pending_review'
  );

DROP POLICY IF EXISTS "Students update own pending submissions" ON public.submissions;
CREATE POLICY "Students update own pending submissions" ON public.submissions
  FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.internships i WHERE i.id = internship_id AND i.student_id = auth.uid())
    AND status IN ('resubmit', 'rejected')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.internships i WHERE i.id = internship_id AND i.student_id = auth.uid())
    AND status = 'pending_review'
  );

DROP POLICY IF EXISTS "Admins manage submissions" ON public.submissions;
CREATE POLICY "Admins manage submissions" ON public.submissions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP TRIGGER IF EXISTS submissions_set_updated_at ON public.submissions;
CREATE TRIGGER submissions_set_updated_at
  BEFORE UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent students from forging review metadata or altering submission identity.
CREATE OR REPLACE FUNCTION public.protect_submission_review_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() IN ('authenticated', 'anon')
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.status := 'pending_review';
      NEW.feedback := NULL;
      NEW.reviewed_at := NULL;
      NEW.reviewed_by := NULL;
      NEW.submitted_at := now();
      NEW.created_at := now();
      RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Students cannot modify submission id';
    END IF;
    IF NEW.internship_id IS DISTINCT FROM OLD.internship_id THEN
      RAISE EXCEPTION 'Students cannot modify internship_id';
    END IF;
    IF NEW.task_no IS DISTINCT FROM OLD.task_no THEN
      RAISE EXCEPTION 'Students cannot modify task_no';
    END IF;
    IF NEW.feedback IS DISTINCT FROM OLD.feedback THEN
      RAISE EXCEPTION 'Students cannot modify feedback';
    END IF;
    IF NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
      RAISE EXCEPTION 'Students cannot modify reviewed_at';
    END IF;
    IF NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by THEN
      RAISE EXCEPTION 'Students cannot modify reviewed_by';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Students cannot modify created_at';
    END IF;
    NEW.status := 'pending_review';
    NEW.submitted_at := now();
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.protect_submission_review_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_submission_review_fields ON public.submissions;
CREATE TRIGGER protect_submission_review_fields
  BEFORE INSERT OR UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.protect_submission_review_fields();

CREATE OR REPLACE FUNCTION public.certificate_required_task_count(p_domain_slug text, p_duration text)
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

CREATE OR REPLACE FUNCTION public.recalc_internship_progress()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_iid         uuid;
  v_approved    int;
  v_duration    text;
  v_domain_slug text;
  v_required    int;
BEGIN
  v_iid := COALESCE(NEW.internship_id, OLD.internship_id);
  SELECT count(*) INTO v_approved FROM public.submissions WHERE internship_id = v_iid AND status = 'approved';
  SELECT i.duration, d.slug INTO v_duration, v_domain_slug
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = v_iid;

  v_required := public.certificate_required_task_count(v_domain_slug, v_duration);
  PERFORM set_config('yrn.internal_progress_recalc', '1', true);
  BEGIN
    UPDATE public.internships
      SET progress_percent = LEAST(ROUND((v_approved::float / v_required::float) * 100), 100),
          status = CASE
            WHEN v_approved >= v_required AND status <> 'completed' THEN 'completed'::public.internship_status
            ELSE status
          END,
          completed_at = CASE
            WHEN v_approved >= v_required AND completed_at IS NULL THEN now()
            ELSE completed_at
          END
      WHERE id = v_iid;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('yrn.internal_progress_recalc', '0', true);
    RAISE;
  END;
  PERFORM set_config('yrn.internal_progress_recalc', '0', true);
  RETURN COALESCE(NEW, OLD);
END $$;

REVOKE ALL ON FUNCTION public.recalc_internship_progress() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS submissions_recalc ON public.submissions;
CREATE TRIGGER submissions_recalc
  AFTER INSERT OR UPDATE OR DELETE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.recalc_internship_progress();

-- ------------------------- 9. Safe auth triggers (from 20261204020000) ------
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

REVOKE ALL ON FUNCTION public.auto_confirm_student_emails() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tr_auto_confirm_emails ON auth.users;
DROP TRIGGER IF EXISTS auto_confirm_user_email ON auth.users;
CREATE TRIGGER tr_auto_confirm_emails
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.auto_confirm_student_emails();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role          public.app_role := 'student';
  v_domain        uuid;
  v_duration      text;
  v_internship_id uuid;
BEGIN
  -- Public metadata is NEVER trusted for privilege. Every new signup is 'student'.
  INSERT INTO public.profiles (
    id, user_id, email, full_name, phone, college, department, year,
    avatar_url, must_change_password, role, duration, selected_domain,
    country, discovery_source, discovery_other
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
    CASE
      WHEN NEW.raw_user_meta_data->>'duration' IN ('1 Month', '2 Months', '3 Months')
        THEN NEW.raw_user_meta_data->>'duration'
      ELSE '1 Month'
    END,
    NULLIF(NEW.raw_user_meta_data->>'domain_id', ''),
    NULLIF(NEW.raw_user_meta_data->>'country', ''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_source', ''),
    NULLIF(NEW.raw_user_meta_data->>'discovery_other', '')
  )
  ON CONFLICT (id) DO UPDATE SET
    email      = EXCLUDED.email,
    full_name  = COALESCE(public.profiles.full_name, EXCLUDED.full_name),
    phone      = COALESCE(public.profiles.phone, EXCLUDED.phone),
    college    = COALESCE(public.profiles.college, EXCLUDED.college),
    department = COALESCE(public.profiles.department, EXCLUDED.department),
    year       = COALESCE(public.profiles.year, EXCLUDED.year);

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, v_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  v_domain := NULL;
  IF NEW.raw_user_meta_data->>'domain_id'
     ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN
    v_domain := (NEW.raw_user_meta_data->>'domain_id')::uuid;
  END IF;

  -- Only create an internship when domain_id references an ACTIVE domain.
  IF v_domain IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.domains d WHERE d.id = v_domain AND d.active = true) THEN
    v_duration := CASE
      WHEN NEW.raw_user_meta_data->>'duration' IN ('1 Month', '2 Months', '3 Months')
        THEN NEW.raw_user_meta_data->>'duration'
      ELSE '1 Month'
    END;
    IF NOT EXISTS (SELECT 1 FROM public.internships WHERE student_id = NEW.id) THEN
      INSERT INTO public.internships (student_id, domain_id, duration, status)
      VALUES (NEW.id, v_domain, v_duration, 'pending')
      RETURNING id INTO v_internship_id;
    END IF;
    UPDATE public.profiles
      SET internship_id = COALESCE(v_internship_id, internship_id)
      WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ------------------------- 10. Projects, enquiries, announcements, feedback -
CREATE TABLE IF NOT EXISTS public.projects (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL,
  description text NOT NULL DEFAULT '',
  file_url    text,
  github_url  text,
  demo_url    text,
  image_url   text,
  deadline    timestamptz,
  difficulty  text NOT NULL DEFAULT 'Intermediate'
                CHECK (difficulty IN ('Beginner', 'Intermediate', 'Advanced')),
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.projects TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.projects TO authenticated;
GRANT ALL ON public.projects TO service_role;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read active projects" ON public.projects;
CREATE POLICY "Public can read active projects" ON public.projects
  FOR SELECT TO anon, authenticated USING (active = true);

DROP POLICY IF EXISTS "Admins manage projects" ON public.projects;
CREATE POLICY "Admins manage projects" ON public.projects
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.project_domains (
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  domain_id  uuid REFERENCES public.domains(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, domain_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_domains TO authenticated;
GRANT ALL ON public.project_domains TO service_role;
ALTER TABLE public.project_domains ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view project_domains" ON public.project_domains;
CREATE POLICY "Authenticated users can view project_domains" ON public.project_domains
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins can manage project_domains" ON public.project_domains;
CREATE POLICY "Admins can manage project_domains" ON public.project_domains
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.project_submissions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  student_id  uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  file_url    text,
  github_url  text,
  notes       text,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  feedback    text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, student_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_submissions TO authenticated;
GRANT ALL ON public.project_submissions TO service_role;
ALTER TABLE public.project_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students view own submissions, admins all" ON public.project_submissions;
CREATE POLICY "Students view own submissions, admins all" ON public.project_submissions
  FOR SELECT TO authenticated USING (student_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Students can insert own submissions" ON public.project_submissions;
CREATE POLICY "Students can insert own submissions" ON public.project_submissions
  FOR INSERT TO authenticated WITH CHECK (student_id = auth.uid() AND status = 'pending');

DROP POLICY IF EXISTS "Students can update own pending submissions" ON public.project_submissions;
CREATE POLICY "Students can update own pending submissions" ON public.project_submissions
  FOR UPDATE TO authenticated
  USING (student_id = auth.uid() AND status = 'pending')
  WITH CHECK (student_id = auth.uid() AND status = 'pending');

DROP POLICY IF EXISTS "Admins can manage submissions" ON public.project_submissions;
CREATE POLICY "Admins can manage submissions" ON public.project_submissions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.enquiries (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  email      text NOT NULL,
  message    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at    timestamptz,
  status     text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'archived'))
);
GRANT INSERT ON public.enquiries TO anon, authenticated;
GRANT SELECT, UPDATE ON public.enquiries TO authenticated;
GRANT ALL ON public.enquiries TO service_role;
ALTER TABLE public.enquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can submit an enquiry" ON public.enquiries;
CREATE POLICY "Anyone can submit an enquiry" ON public.enquiries
  FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Admins view enquiries" ON public.enquiries;
CREATE POLICY "Admins view enquiries" ON public.enquiries
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins manage enquiries" ON public.enquiries;
CREATE POLICY "Admins manage enquiries" ON public.enquiries
  FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.announcements (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title      text NOT NULL,
  body       text NOT NULL DEFAULT '',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.announcements TO authenticated;
GRANT ALL ON public.announcements TO service_role;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Auth users view announcements" ON public.announcements;
CREATE POLICY "Auth users view announcements" ON public.announcements
  FOR SELECT TO authenticated USING (active = true);

DROP POLICY IF EXISTS "Admins manage announcements" ON public.announcements;
CREATE POLICY "Admins manage announcements" ON public.announcements
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.feedback (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating     integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  message    text NOT NULL CHECK (char_length(message) >= 10),
  status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feedback_status ON public.feedback (status);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.feedback TO authenticated;
GRANT SELECT ON public.feedback TO anon;
GRANT ALL ON public.feedback TO service_role;
ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students insert own feedback" ON public.feedback;
CREATE POLICY "Students insert own feedback" ON public.feedback
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND status = 'pending');

DROP POLICY IF EXISTS "Students view own feedback" ON public.feedback;
CREATE POLICY "Students view own feedback" ON public.feedback
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Public read approved feedback" ON public.feedback;
CREATE POLICY "Public read approved feedback" ON public.feedback
  FOR SELECT TO anon USING (status = 'approved');

DROP POLICY IF EXISTS "Admins manage all feedback" ON public.feedback;
CREATE POLICY "Admins manage all feedback" ON public.feedback
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ------------------------- 11. Audit log & locked legacy tables -------------
CREATE TABLE IF NOT EXISTS public.certificate_audit_log (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_id        uuid NOT NULL REFERENCES public.internships(id) ON DELETE CASCADE,
  action               text NOT NULL,
  admin_id             uuid NOT NULL,
  old_certificate_code text,
  new_certificate_code text,
  reason               text,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_certificate_audit_log_internship
  ON public.certificate_audit_log (internship_id);
ALTER TABLE public.certificate_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.certificate_audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.certificate_audit_log TO authenticated;
GRANT ALL ON public.certificate_audit_log TO service_role;

-- Admin-SELECT only; NO permissive WITH CHECK (true) INSERT policy.
DROP POLICY IF EXISTS "Service inserts certificate audit log" ON public.certificate_audit_log;
DROP POLICY IF EXISTS "Admins read certificate audit log" ON public.certificate_audit_log;
CREATE POLICY "Admins read certificate audit log" ON public.certificate_audit_log
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Empty structural placeholders for legacy tables (locked to service_role;
-- zero hardcoded UPI IDs, zero client policies).
CREATE TABLE IF NOT EXISTS public.app_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.app_settings TO service_role;

CREATE TABLE IF NOT EXISTS public.certificate_payments (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  internship_id          uuid NOT NULL UNIQUE REFERENCES public.internships(id) ON DELETE CASCADE,
  amount                 numeric NOT NULL,
  currency               text NOT NULL DEFAULT 'INR',
  upi_id                 text NOT NULL DEFAULT '',
  transaction_id         text NOT NULL,
  payment_screenshot_url text,
  status                 text NOT NULL DEFAULT 'pending_verification'
                           CHECK (status IN ('pending_verification', 'paid', 'rejected', 'refunded')),
  submitted_at           timestamptz NOT NULL DEFAULT now(),
  paid_at                timestamptz,
  verified_at            timestamptz,
  verified_by            uuid REFERENCES auth.users(id),
  rejection_reason       text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.certificate_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.certificate_payments FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.certificate_payments TO service_role;

-- ------------------------- 12. Storage buckets & policies -------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars',       'avatars',       true,  NULL,     NULL),
  ('resumes',       'resumes',       false, NULL,     NULL),
  ('offer-letters', 'offer-letters', false, NULL,     NULL),
  ('submissions',   'submissions',   false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']::text[])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = COALESCE(EXCLUDED.file_size_limit, storage.buckets.file_size_limit),
    allowed_mime_types = COALESCE(EXCLUDED.allowed_mime_types, storage.buckets.allowed_mime_types);

DROP POLICY IF EXISTS "Users upload to own resume folder" ON storage.objects;
CREATE POLICY "Users upload to own resume folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'resumes' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users read own resume" ON storage.objects;
CREATE POLICY "Users read own resume" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'resumes' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.has_role(auth.uid(), 'admin')));

DROP POLICY IF EXISTS "Users upload to own submissions" ON storage.objects;
CREATE POLICY "Users upload to own submissions" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'submissions' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users read own submissions, admins all" ON storage.objects;
CREATE POLICY "Users read own submissions, admins all" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'submissions' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.has_role(auth.uid(), 'admin')));

DROP POLICY IF EXISTS "Avatars are public read" ON storage.objects;
CREATE POLICY "Avatars are public read" ON storage.objects
  FOR SELECT USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "Users upload own avatar" ON storage.objects;
CREATE POLICY "Users upload own avatar" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Admins manage offer letters storage" ON storage.objects;
CREATE POLICY "Admins manage offer letters storage" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'offer-letters' AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (bucket_id = 'offer-letters' AND public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Interns read own offer letter storage" ON storage.objects;
CREATE POLICY "Interns read own offer letter storage" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'offer-letters' AND (storage.foldername(name))[1] = auth.uid()::text);

NOTIFY pgrst, 'reload schema';

COMMIT;

-- ------------------------- 13. Read-only baseline verification --------------
-- Every check returns an explicit boolean or integer (never NULL).
SELECT
  COALESCE(to_regprocedure('public.promote_to_admin(text)') IS NULL, false) AS unsafe_promote_removed,
  COALESCE((
    SELECT NOT (p.prosrc ~* 'raw_user_meta_data.*role.*admin')
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'handle_new_user'
  ), false) AS signup_hardened,
  COALESCE((
    SELECT p.prosrc ~ 'pg_trigger_depth\(\) > 1'
       AND p.prosrc ~ 'yrn\.internal_progress_recalc'
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'protect_certificate_fields'
  ), false) AS progress_guard_scoped,
  (SELECT count(*)::int FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
    WHERE c.relnamespace = 'public'::regnamespace
      AND t.tgname IN (
        'protect_profile_registration_fields',
        'protect_certificate_fields',
        'protect_submission_review_fields',
        'submissions_recalc'
      )
      AND NOT t.tgisinternal
      AND t.tgenabled <> 'D') AS protection_triggers_ok,
  (SELECT count(*)::int FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity) AS tables_without_rls,
  (SELECT count(*)::int FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'certificate_audit_log'
      AND cmd = 'INSERT') AS unsafe_audit_insert_policies,
  (SELECT count(*)::int FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('app_settings', 'certificate_payments')
      AND (has_table_privilege('anon', c.oid, 'SELECT')
           OR has_table_privilege('authenticated', c.oid, 'SELECT')
           OR has_table_privilege('authenticated', c.oid, 'INSERT'))) AS legacy_table_client_grants,
  (SELECT count(*)::int FROM storage.buckets
    WHERE id IN ('resumes', 'offer-letters', 'submissions') AND public = false) AS private_buckets_ok;
-- Expected:
--   unsafe_promote_removed = true
--   signup_hardened = true
--   progress_guard_scoped = true
--   protection_triggers_ok = 4
--   tables_without_rls = 0
--   unsafe_audit_insert_policies = 0
--   legacy_table_client_grants = 0
--   private_buckets_ok = 3

-- ------------------------- 14. Staging-only initial admin bootstrap ---------
-- Execute manually in the staging SQL Editor ONLY as project owner AFTER
-- creating a dedicated staging admin auth user in Supabase Auth Dashboard:
--
--   INSERT INTO public.user_roles (user_id, role)
--   VALUES ('<STAGING_ADMIN_USER_UUID>', 'admin')
--   ON CONFLICT (user_id, role) DO NOTHING;
--   UPDATE public.profiles SET role = 'admin' WHERE id = '<STAGING_ADMIN_USER_UUID>';
