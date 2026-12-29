-- =============================================================================
-- PUBLIC CERTIFICATE VERIFICATION (QR)
-- 2026-12-26
-- =============================================================================
-- Adds a read-only, default-safe public verification RPC backing:
--   * /verify (public page linked from each certificate QR code)
--   * GET /api/verify-certificate
--
-- Contract:
--   * Identifier is the unique current certificate_code (never internship_code).
--   * Only the CURRENT code of an issued certificate whose internship is
--     active or completed can verify.
--   * Unknown, malformed, revoked, superseded (old code after reissue) and
--     inactive/expired rows all return the same {"result":"Invalid Certificate"}.
--   * A verified row returns only approved public certificate fields.
--   * Internal lifecycle/revocation columns and audit-log rows are never
--     included in the returned JSON.
--   * No tables, RLS policies, grants or existing functions are modified.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.verify_certificate(p_certificate_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text;
  v_result jsonb;
BEGIN
  v_code := upper(btrim(coalesce(p_certificate_code, '')));

  IF length(v_code) < 4
     OR length(v_code) > 64
     OR v_code !~ '^[A-Z0-9][A-Z0-9-]{3,63}$' THEN
    RETURN jsonb_build_object('result', 'Invalid Certificate');
  END IF;

  SELECT jsonb_build_object(
    'result', 'Certificate Verified',
    'certificate', jsonb_build_object(
      'certificateId', i.certificate_code,
      'internName', coalesce(p.full_name, ''),
      'internshipId', i.internship_code,
      'domain', coalesce(d.name, ''),
      'duration', coalesce(i.duration, ''),
      'issuedAt', coalesce(i.certificate_issued_at, i.certificate_released_at)
    )
  )
  INTO v_result
  FROM public.internships i
  LEFT JOIN public.profiles p ON p.id = i.student_id
  LEFT JOIN public.domains d ON d.id = i.domain_id
  WHERE i.certificate_code = v_code
    AND i.certificate_status = 'issued'
    AND i.status IN ('active', 'completed')
  LIMIT 1;

  RETURN coalesce(
    v_result,
    jsonb_build_object('result', 'Invalid Certificate')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_certificate(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_certificate(text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
