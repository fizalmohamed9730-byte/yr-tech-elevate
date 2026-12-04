-- =============================================================================
-- YR NOVATECH - READ-ONLY PRODUCTION SCHEMA VERIFICATION
-- =============================================================================
-- Run in Supabase Dashboard -> SQL Editor (project uhjowcyhbmvradwycpig).
-- This file only SELECTs from catalogs. It changes nothing.
--
-- Expected result: every row in section 1-3 reports status = 'OK'.
-- Any 'MISSING' row is a real schema gap.
-- =============================================================================

-- 1. Required columns -----------------------------------------------------------
WITH required(table_name, column_name) AS (
  VALUES
    ('profiles','country'),
    ('profiles','discovery_source'),
    ('profiles','discovery_other'),
    ('profiles','user_id'),
    ('profiles','internship_id'),
    ('profiles','duration'),
    ('profiles','selected_domain'),
    ('profiles','must_change_password'),
    ('internships','certificate_status'),
    ('internships','certificate_revoked_at'),
    ('internships','certificate_revoked_by'),
    ('internships','certificate_revoke_reason'),
    ('internships','certificate_flow_version'),
    ('internships','certificate_email_sent'),
    ('internships','certificate_email_sent_at'),
    ('internships','certificate_email_error'),
    ('internships','offer_letter_email_sent'),
    ('internships','offer_letter_email_sent_at'),
    ('internships','offer_letter_email_error'),
    ('submissions','evidence_path'),
    ('submissions','linkedin_url'),
    ('feedback','status'),
    ('projects','github_url'),
    ('projects','demo_url'),
    ('projects','image_url')
)
SELECT r.table_name, r.column_name,
       CASE WHEN c.column_name IS NULL THEN 'MISSING' ELSE 'OK' END AS status
FROM required r
LEFT JOIN information_schema.columns c
  ON c.table_schema = 'public'
 AND c.table_name  = r.table_name
 AND c.column_name = r.column_name
ORDER BY status DESC, r.table_name, r.column_name;

-- 2. Required tables ------------------------------------------------------------
WITH required(table_name) AS (
  VALUES ('profiles'),('internships'),('submissions'),('domains'),('user_roles'),
         ('projects'),('project_domains'),('project_submissions'),('feedback'),
         ('announcements'),('enquiries'),('batches'),('certificate_audit_log'),
         ('app_settings'),('certificate_payments')
)
SELECT r.table_name,
       CASE WHEN t.table_name IS NULL THEN 'MISSING' ELSE 'OK' END AS status
FROM required r
LEFT JOIN information_schema.tables t
  ON t.table_schema = 'public' AND t.table_name = r.table_name
ORDER BY status DESC, r.table_name;

-- 3. Required functions / RPCs ---------------------------------------------------
WITH required(fn) AS (
  VALUES ('handle_new_user'),('has_role'),('issue_certificate'),('revoke_certificate'),
         ('reissue_certificate'),('promote_to_admin'),('recalc_internship_progress'),
         ('certificate_required_task_count'),('is_september_2026_certificate_exempt'),
         ('protect_certificate_fields'),('auto_confirm_student_emails')
)
SELECT r.fn,
       CASE WHEN p.proname IS NULL THEN 'MISSING' ELSE 'OK' END AS status
FROM required r
LEFT JOIN pg_proc p
  ON p.proname = r.fn
 AND p.pronamespace = 'public'::regnamespace
ORDER BY status DESC, r.fn;

-- 4. Submission constraint + RLS sanity ------------------------------------------
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.submissions'::regclass
  AND contype IN ('c','u')
ORDER BY conname;

SELECT tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('submissions','profiles','internships','projects','feedback','certificate_audit_log')
ORDER BY tablename, policyname;

-- 5. Storage bucket for evidence -------------------------------------------------
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'submissions';

-- 6. Profile / submission integrity (read-only counts) ---------------------------
SELECT
  (SELECT count(*) FROM auth.users)                                        AS auth_users,
  (SELECT count(*) FROM public.profiles)                                    AS profiles,
  (SELECT count(*) FROM public.profiles p
     LEFT JOIN auth.users u ON u.id = p.id WHERE u.id IS NULL)              AS orphan_profiles,
  (SELECT count(*) FROM auth.users u
     LEFT JOIN public.profiles p ON p.id = u.id WHERE p.id IS NULL)         AS users_without_profile,
  (SELECT count(*) FROM public.internships)                                 AS internships,
  (SELECT count(*) FROM public.submissions)                                 AS submissions,
  (SELECT count(*) FROM public.submissions WHERE evidence_path IS NOT NULL) AS submissions_with_evidence,
  (SELECT count(*) FROM public.submissions WHERE status = 'approved')       AS approved_submissions;
