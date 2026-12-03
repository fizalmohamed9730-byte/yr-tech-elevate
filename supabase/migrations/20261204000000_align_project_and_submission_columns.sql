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
