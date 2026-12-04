-- =============================================================================
-- URGENT REPAIR VERIFICATION (READ-ONLY) — 2026-12-04
-- Run after URGENT_APPLY_20261204.sql, in Supabase SQL Editor.
-- Every "status" row must be OK. No statement here modifies data.
-- =============================================================================

-- 1. The column that broke submission read/write -------------------------------
SELECT
  CASE WHEN EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='submissions' AND column_name='evidence_path'
  ) THEN 'OK' ELSE 'MISSING' END AS evidence_path_status;

-- 2. Task number range ---------------------------------------------------------
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.submissions'::regclass
  AND contype = 'c'
  AND pg_get_constraintdef(oid) ILIKE '%task_no%';

-- Expected: CHECK (task_no >= 1 AND task_no <= 10)

-- 3. Storage bucket is private -------------------------------------------------
SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'submissions';

-- 4. Storage policies ----------------------------------------------------------
SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
  AND policyname IN (
    'Users upload to own submissions',
    'Users read own submissions, admins all'
  )
ORDER BY policyname;

-- 5. Submission RLS policies (must remain intact) ------------------------------
SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'submissions'
ORDER BY policyname;

-- 6. Data preservation counts --------------------------------------------------
-- Compare with the pre-repair baseline. No count may decrease.
SELECT
  count(*)                                              AS total_submissions,
  count(*) FILTER (WHERE status='approved')             AS approved,
  count(*) FILTER (WHERE status='pending_review')       AS pending_review,
  count(*) FILTER (WHERE status='resubmit')             AS resubmit,
  count(*) FILTER (WHERE evidence_path IS NOT NULL)     AS with_evidence,
  count(DISTINCT internship_id)                         AS students_with_submissions
FROM public.submissions;

SELECT
  (SELECT count(*) FROM auth.users)      AS auth_users,
  (SELECT count(*) FROM public.profiles) AS profiles,
  (SELECT count(*) FROM public.internships) AS internships;

-- 7. Login diagnostics (read-only) --------------------------------------------
-- Confirmed vs unconfirmed. Our migration auto-confirms NEW users only.
SELECT
  count(*) FILTER (WHERE email_confirmed_at IS NULL) AS unconfirmed_users,
  count(*)                                           AS total_users
FROM auth.users;

-- Accounts missing profile or role (cannot render a dashboard cleanly).
SELECT
  (SELECT count(*) FROM auth.users u
     LEFT JOIN public.profiles p ON p.id=u.id WHERE p.id IS NULL) AS users_without_profile,
  (SELECT count(*) FROM auth.users u
     LEFT JOIN public.user_roles r ON r.user_id=u.id WHERE r.user_id IS NULL) AS users_without_role;

-- New-registration role policy (should return the updated function source).
SELECT pg_get_functiondef('public.handle_new_user()'::regprocedure) AS handle_new_user_definition;

-- 8. OPTIONAL — confirm ONE specific student after verifying ownership ---------
-- Never run this for all users. Replace the email, verify the request first.
-- UPDATE auth.users
-- SET email_confirmed_at = now()
-- WHERE lower(email) = lower('student@example.com')
--   AND email_confirmed_at IS NULL;
