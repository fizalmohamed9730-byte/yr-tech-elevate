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
