-- =============================================================================
-- BACKFILL CERTIFICATE ENTITLEMENTS FOR EXISTING INTERNSHIPS
-- DATE: 2026-12-26
-- =============================================================================
-- PURPOSE
--   Create exactly one immutable entitlement snapshot for every existing
--   internship that does not have one yet.
--
-- BUSINESS RULES
--   * Every student registered before 2027-01-01 (Asia/Kolkata) is 'legacy' and
--     receives a settled, zero-payable FREE entitlement (legacy_free_v1).
--   * Legacy rows in certificate_payments are historical records only. They are
--     neither read nor rewritten, and they never gate the new entitlement.
--   * If this migration is first applied after a 2027 registration exists, that
--     internship's cohort was classified by registration date in the prior
--     migration and gets the INR 99 payable entitlement. No student registered
--     before 2027 can ever be moved into the paid cohort.
--   * Internships that already have an entitlement are skipped; this migration
--     is idempotent and never updates existing financial snapshots.
--
-- SAFETY
--   * No rows are deleted. Legacy certificate_payments / app_settings /
--     certificate_flow_version objects are untouched.
--   * Calls the internal certificate_ensure_entitlement() helper so the
--     same validation, immutability triggers and pricing snapshots apply.
-- =============================================================================

DO $$
DECLARE
  v_missing record;
  v_created integer := 0;
BEGIN
  FOR v_missing IN
    SELECT i.id
      FROM public.internships i
      LEFT JOIN public.certificate_entitlements e ON e.internship_id = i.id
     WHERE e.id IS NULL
     ORDER BY i.created_at, i.id
  LOOP
    PERFORM public.certificate_ensure_entitlement(v_missing.id);
    v_created := v_created + 1;
  END LOOP;

  RAISE NOTICE 'Certificate entitlement backfill created % row(s).', v_created;
END $$;

-- Sanity check: fail loudly if any internship could not receive exactly one
-- entitlement. This validates data integrity without modifying any row.
DO $$
DECLARE
  v_internships bigint;
  v_entitlements bigint;
  v_missing bigint;
BEGIN
  SELECT count(*) INTO v_internships FROM public.internships;
  SELECT count(*) INTO v_entitlements FROM public.certificate_entitlements;
  SELECT count(*) INTO v_missing
    FROM public.internships i
    LEFT JOIN public.certificate_entitlements e ON e.internship_id = i.id
    WHERE e.id IS NULL;

  IF v_missing > 0 OR v_entitlements < v_internships THEN
    RAISE EXCEPTION
      'Certificate entitlement backfill incomplete: % internships, % entitlements, % missing',
      v_internships, v_entitlements, v_missing;
  END IF;

  -- Pre-2027 internship registrations must all be legacy free snapshots.
  -- The authoritative timestamp is internships.created_at, not profiles.created_at.
  IF EXISTS (
    SELECT 1
      FROM public.internships i
      JOIN public.certificate_entitlements e ON e.internship_id = i.id
     WHERE (i.created_at AT TIME ZONE 'Asia/Kolkata') < TIMESTAMP '2027-01-01 00:00:00'
       AND NOT (e.cohort = 'legacy'
                AND e.status = 'settled'
                AND e.settlement_source = 'legacy_free'
                AND e.amount_payable_paise = 0
                AND e.amount_paid_paise = 0)
  ) THEN
    RAISE EXCEPTION 'A pre-2027 registration was not backfilled as a free legacy entitlement';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
