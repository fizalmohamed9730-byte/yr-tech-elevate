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
