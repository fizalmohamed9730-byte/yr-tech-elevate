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
