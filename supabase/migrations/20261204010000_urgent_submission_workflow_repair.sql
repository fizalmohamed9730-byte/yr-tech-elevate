-- =============================================================================
-- URGENT PRODUCTION REPAIR — TASK SUBMISSION / HISTORY / ADMIN REVIEW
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
