-- =============================================================================
-- CERTIFICATE PAYMENTS / ISSUANCE / PUBLIC VERIFICATION - READ-ONLY PREFLIGHT
-- =============================================================================
-- Scope: the six migrations dated 2026-12-26:
--   20261226090000_certificate_pricing_and_entitlements.sql
--   20261226090100_certificate_payment_orders_and_events.sql
--   20261226090200_certificate_coupon_and_payment_rpcs.sql
--   20261226090300_certificate_backfill_legacy_entitlements.sql
--   20261226090400_certificate_issuance_gate_and_security_hardening.sql
--   20261226090500_public_certificate_verification.sql
--
-- SAFETY: every statement in this file is read-only (SELECT / WITH only).
-- There is NO DDL, DML, NOTIFY, or function call that mutates data. Catalog
-- checks read pg_catalog/information_schema. Data checks use query_to_xml()
-- only for read-only SELECT counts and are skipped when a table is absent.
--
-- HOW TO USE (run the whole file in Supabase SQL Editor as project owner):
--   * BEFORE applying migrations: sections 1-4 show baseline/data/history/drift
--     and section 9 reports PRE_APPLY_GATE = 'GO' only when it is safe to apply.
--   * Apply the six migrations in filename order on staging first.
--   * AFTER applying: re-run the whole file. Section 9 reports
--     POST_APPLY_GATE = 'PASS' only when every post-apply check passes.
--   * Never apply migrations based only on section 9; inspect every FAIL row.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. BASELINE PREREQUISITES (must PASS before applying on any database)
-- -----------------------------------------------------------------------------
WITH required_tables(table_name) AS (
  VALUES ('profiles'), ('internships'), ('submissions'), ('domains'), ('user_roles')
),
required_columns(table_name, column_name) AS (
  VALUES
    ('profiles', 'id'), ('profiles', 'full_name'), ('profiles', 'created_at'), ('profiles', 'role'),
    ('internships', 'id'), ('internships', 'student_id'), ('internships', 'domain_id'),
    ('internships', 'status'), ('internships', 'created_at'), ('internships', 'internship_code'),
    ('submissions', 'id'), ('submissions', 'internship_id'), ('submissions', 'task_no'), ('submissions', 'status'),
    ('domains', 'id'), ('domains', 'slug'), ('domains', 'name'),
    ('user_roles', 'user_id'), ('user_roles', 'role')
),
required_functions(fn_label, signature) AS (
  VALUES
    ('public.has_role(uuid, public.app_role)', 'public.has_role(uuid, public.app_role)'),
    ('auth.uid()', 'auth.uid()'),
    ('auth.role()', 'auth.role()')
)
SELECT '1_BASELINE' AS section, 'table' AS object_type, rt.table_name AS object_name,
       CASE WHEN to_regclass('public.' || rt.table_name) IS NOT NULL THEN 'PASS' ELSE 'FAIL' END AS status,
       'Required baseline table' AS detail
FROM required_tables rt
UNION ALL
SELECT '1_BASELINE', 'column', rc.table_name || '.' || rc.column_name,
       CASE WHEN EXISTS (
         SELECT 1 FROM information_schema.columns c
          WHERE c.table_schema = 'public' AND c.table_name = rc.table_name AND c.column_name = rc.column_name
       ) THEN 'PASS' ELSE 'FAIL' END,
       'Required baseline column'
FROM required_columns rc
UNION ALL
SELECT '1_BASELINE', 'function', rf.fn_label,
       CASE WHEN to_regprocedure(rf.signature) IS NOT NULL THEN 'PASS' ELSE 'FAIL' END,
       'Required baseline function'
FROM required_functions rf
ORDER BY section, status DESC, object_type, object_name;

-- -----------------------------------------------------------------------------
-- 2. HISTORICAL CERTIFICATE DATA INVENTORY (read-only)
--    Uses to_jsonb(i)->>'certificate_code' so this runs even when the column
--    is absent; sections 5/6 verify it exists after migration 90400.
-- -----------------------------------------------------------------------------
WITH code_rows AS (
  SELECT to_jsonb(i) ->> 'certificate_code' AS raw_code
    FROM public.internships i
),
dup AS (
  SELECT count(*)::bigint AS duplicate_groups,
         COALESCE(sum(n - 1), 0)::bigint AS duplicate_rows
    FROM (
      SELECT raw_code, count(*) AS n
        FROM code_rows
       WHERE raw_code IS NOT NULL
       GROUP BY raw_code
      HAVING count(*) > 1
    ) d
),
stats AS (
  SELECT
    count(*) FILTER (WHERE raw_code IS NOT NULL) AS non_null,
    count(*) FILTER (WHERE raw_code IS NOT NULL
                       AND raw_code !~ '^[A-Z0-9][A-Z0-9-]{3,63}$') AS nonconforming,
    count(*) FILTER (WHERE raw_code ~ '^YRN-CERT-[A-Z0-9]{8}$') AS legacy_yrn_8,
    count(*) FILTER (WHERE raw_code ~ '^YRNT-CERT-[A-Z0-9]{8}$') AS legacy_yrnt_8,
    count(*) FILTER (WHERE raw_code ~ '^YRNT-CERT-[0-9A-F]{32}$') AS new_122bit,
    count(*) FILTER (WHERE raw_code IS NOT NULL
                       AND raw_code !~ '^YRN-CERT-[A-Z0-9]{8}$'
                       AND raw_code !~ '^YRNT-CERT-[A-Z0-9]{8}$'
                       AND raw_code !~ '^YRNT-CERT-[0-9A-F]{32}$') AS other_format
  FROM code_rows
),
unique_idx AS (
  SELECT count(*)::int AS n
    FROM pg_index i
    JOIN pg_attribute a
      ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
   WHERE i.indrelid = 'public.internships'::regclass
     AND i.indisunique
     AND i.indnkeyatts = 1
     AND i.indpred IS NULL
     AND i.indexprs IS NULL
     AND a.attname = 'certificate_code'
),
legacy AS (
  SELECT
    CASE WHEN to_regclass('public.certificate_payments') IS NOT NULL THEN
      ((xpath('/row/c/text()', query_to_xml($q$SELECT count(*) AS c FROM public.certificate_payments$q$, false, true, '')))[1]::text)::bigint
    END AS legacy_payment_rows,
    CASE WHEN to_regclass('public.app_settings') IS NOT NULL THEN
      ((xpath('/row/c/text()', query_to_xml($q$SELECT count(*) AS c FROM public.app_settings$q$, false, true, '')))[1]::text)::bigint
    END AS app_settings_rows
)
SELECT '2_DATA' AS section, 'duplicate_non_null_certificate_code' AS check_name,
       CASE WHEN d.duplicate_rows = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
       format('%s duplicate row(s) across %s code(s); migration 90400 aborts on duplicates and cannot add a unique index until resolved.',
              d.duplicate_rows, d.duplicate_groups) AS detail
FROM dup d
UNION ALL
SELECT '2_DATA', 'historical_code_format_compatibility',
       CASE WHEN s.nonconforming = 0 THEN 'PASS' ELSE 'WARN' END,
       format('non_null=%s; legacy YRN-CERT-8hex=%s; legacy YRNT-CERT-8hex=%s; new 32hex=%s; other=%s. Codes outside ^[A-Z0-9][A-Z0-9-]{3,63}$ (or not uppercase) are NOT accepted by the public verifier and need owner review/reissue.',
              s.non_null, s.legacy_yrn_8, s.legacy_yrnt_8, s.new_122bit, s.other_format)
FROM stats s
UNION ALL
SELECT '2_DATA', 'unique_index_on_certificate_code',
       CASE WHEN u.n = 0 THEN 'WARN' ELSE 'PASS' END,
       CASE WHEN u.n = 0
            THEN 'Absent now; migration 90400 creates a single-column unique index only if no duplicates exist.'
            ELSE 'Existing single-column non-partial unique index covers certificate_code.' END
FROM unique_idx u
UNION ALL
SELECT '2_DATA', 'legacy_financial_tables_present',
       'INFO',
       format('certificate_payments rows=%s (table %s); app_settings rows=%s (table %s). Historical rows are preserved; 90400 only locks direct client access.',
              COALESCE(l.legacy_payment_rows::text, 'n/a'),
              CASE WHEN to_regclass('public.certificate_payments') IS NULL THEN 'absent' ELSE 'present' END,
              COALESCE(l.app_settings_rows::text, 'n/a'),
              CASE WHEN to_regclass('public.app_settings') IS NULL THEN 'absent' ELSE 'present' END)
FROM legacy l;

-- -----------------------------------------------------------------------------
-- 3. MIGRATION HISTORY STATE for the six new versions
--    Expected before applying: all NOT_APPLIED. After applying: all APPLIED.
-- -----------------------------------------------------------------------------
WITH versions(version, name) AS (
  VALUES
    ('20261226090000', 'certificate_pricing_and_entitlements'),
    ('20261226090100', 'certificate_payment_orders_and_events'),
    ('20261226090200', 'certificate_coupon_and_payment_rpcs'),
    ('20261226090300', 'certificate_backfill_legacy_entitlements'),
    ('20261226090400', 'certificate_issuance_gate_and_security_hardening'),
    ('20261226090500', 'public_certificate_verification')
)
SELECT '3_MIGRATION_HISTORY' AS section, v.version, v.name,
       CASE
         WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN 'HISTORY_TABLE_MISSING'
         WHEN ((xpath('/row/c/text()',
                query_to_xml(format('SELECT count(*) AS c FROM supabase_migrations.schema_migrations WHERE version = %L', v.version),
                             false, true, '')))[1]::text)::int > 0
           THEN 'APPLIED'
         ELSE 'NOT_APPLIED'
       END AS state,
       'Expected: NOT_APPLIED before rollout; APPLIED after migration.' AS detail
FROM versions v
ORDER BY v.version;

-- -----------------------------------------------------------------------------
-- 4. NEW-ONLY OBJECTS EXPECTED ABSENT BEFORE THE FIRST APPLY
--    Any PRESENT row when migration history is empty means schema drift or a
--    partial manual rollout: stop and review before applying anything.
-- -----------------------------------------------------------------------------
WITH objects(object_type, object_name, present) AS (
  SELECT 'table', t, to_regclass('public.' || t) IS NOT NULL
    FROM unnest(ARRAY[
      'certificate_pricing_policies', 'certificate_cohorts', 'certificate_coupons',
      'certificate_entitlements', 'certificate_coupon_redemptions',
      'certificate_payment_orders', 'certificate_payment_events'
    ]) AS t
  UNION ALL
  SELECT 'column', 'internships.certificate_cohort',
         EXISTS (
           SELECT 1 FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.table_name = 'internships' AND c.column_name = 'certificate_cohort'
         )
  UNION ALL
  SELECT 'function', sig, to_regprocedure(sig) IS NOT NULL
    FROM unnest(ARRAY[
      'public.certificate_cohort_for_registration(timestamptz)',
      'public.certificate_coupons_guard()',
      'public.certificate_coupon_redemptions_immutable()',
      'public.certificate_entitlements_guard()',
      'public.certificate_ensure_entitlement(uuid)',
      'public.certificate_set_internship_cohort()',
      'public.certificate_create_entitlement_after_internship_insert()',
      'public.certificate_payment_orders_guard()',
      'public.certificate_payment_events_immutable()',
      'public.certificate_state_json(uuid)',
      'public.get_my_certificate_payment_state(uuid)',
      'public.apply_certificate_coupon(uuid, text)',
      'public.prepare_certificate_payment_order(uuid)',
      'public.attach_certificate_payment_order(text, text, text, timestamptz, text)',
      'public.fail_certificate_payment_order_creation(text, text)',
      'public.certificate_admin_coupon_json(public.certificate_coupons)',
      'public.admin_create_certificate_coupon(text, timestamptz, integer, text)',
      'public.admin_update_certificate_coupon(uuid, timestamptz, integer, boolean)',
      'public.admin_list_certificate_coupons()',
      'public.admin_list_certificate_payment_records()',
      'public.admin_remove_student(uuid)',
      'public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)',
      'public.protect_profile_registration_fields()',
      'public.certificate_entitlement_is_issuance_ready(uuid)',
      'public.verify_certificate(text)'
    ]) AS sig
)
SELECT '4_PRE_APPLY_DRIFT' AS section, object_type, object_name,
       CASE WHEN present THEN 'PRESENT' ELSE 'ABSENT' END AS state,
       'ABSENT is expected before applying the six migrations.' AS detail
FROM objects
ORDER BY present DESC, object_type, object_name;

-- -----------------------------------------------------------------------------
-- 5. POST-APPLY: EXPECTED TABLES AND COLUMNS
--    PASS = complete; PENDING = migrations not applied yet; FAIL = drift.
-- -----------------------------------------------------------------------------
WITH applied AS (
  SELECT CASE
    WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN 0
    ELSE ((xpath('/row/c/text()', query_to_xml(
      $q$SELECT count(*) AS c FROM supabase_migrations.schema_migrations
         WHERE version IN ('20261226090000','20261226090100','20261226090200',
                           '20261226090300','20261226090400','20261226090500')$q$,
      false, true, '')))[1]::text)::int
  END AS applied_count
),
expected(table_name, expected_columns) AS (
  VALUES
    ('certificate_pricing_policies', ARRAY['id','amount_paise','currency','description','active','created_at']::text[]),
    ('certificate_cohorts', ARRAY['code','pricing_policy_id','description','created_at']::text[]),
    ('certificate_coupons', ARRAY['id','code','description','waiver_percent','max_redemptions','redemption_count','valid_from','expires_at','disabled','disabled_at','created_by','created_at','updated_at']::text[]),
    ('certificate_entitlements', ARRAY['id','internship_id','student_id','pricing_policy_id','cohort','list_amount_paise','discount_paise','amount_payable_paise','amount_paid_paise','currency','status','settlement_source','settled_at','coupon_id','coupon_code_snapshot','coupon_redeemed_at','payment_reference','created_at','updated_at']::text[]),
    ('certificate_coupon_redemptions', ARRAY['id','coupon_id','entitlement_id','internship_id','student_id','coupon_code_snapshot','discount_paise','redeemed_at']::text[]),
    ('certificate_payment_orders', ARRAY['id','entitlement_id','internship_id','student_id','merchant_order_id','cf_order_id','payment_session_id','amount_paise','currency','status','provider_status','failure_code','failure_reason','cf_payment_id','paid_amount_paise','created_at','updated_at','expires_at','paid_at']::text[]),
    ('certificate_payment_events', ARRAY['id','dedupe_key','event_type','order_id','merchant_order_id','cf_order_id','cf_payment_id','payment_status','amount_paise','currency','outcome','detail','payload','received_at','processed_at']::text[]),
    ('certificate_audit_log', ARRAY['id','internship_id','action','admin_id','old_certificate_code','new_certificate_code','reason','created_at']::text[]),
    ('internships', ARRAY['certificate_cohort','duration','certificate_code','certificate_issued_at','certificate_released_by','certificate_released_at','certificate_status','certificate_revoked_at','certificate_revoked_by','certificate_revoke_reason']::text[])
),
evaluated AS (
  SELECT e.table_name, e.expected_columns,
         to_regclass('public.' || e.table_name) IS NOT NULL AS table_present,
         ARRAY(
           SELECT c FROM unnest(e.expected_columns) AS c
            WHERE NOT EXISTS (
              SELECT 1 FROM information_schema.columns ic
               WHERE ic.table_schema = 'public' AND ic.table_name = e.table_name AND ic.column_name = c
            )
         ) AS missing_columns
    FROM expected e
)
SELECT '5_POST_APPLY_TABLES' AS section, ev.table_name AS object_name,
       CASE
         WHEN ev.table_present AND cardinality(ev.missing_columns) = 0 THEN 'PASS'
         WHEN a.applied_count = 0 THEN 'PENDING'
         ELSE 'FAIL'
       END AS status,
       CASE
         WHEN NOT ev.table_present THEN 'table missing'
         WHEN cardinality(ev.missing_columns) > 0 THEN 'missing columns: ' || array_to_string(ev.missing_columns, ', ')
         ELSE format('complete (%s expected columns)', cardinality(ev.expected_columns))
       END AS detail
FROM evaluated ev CROSS JOIN applied a
ORDER BY ev.table_name;

-- -----------------------------------------------------------------------------
-- 6. POST-APPLY: EXPECTED FUNCTIONS, SECURITY DEFINER, SEARCH_PATH AND GRANTS
--    auth/anon/service columns are the EXPECTED EXECUTE privilege for each role.
-- -----------------------------------------------------------------------------
WITH applied AS (
  SELECT CASE
    WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN 0
    ELSE ((xpath('/row/c/text()', query_to_xml(
      $q$SELECT count(*) AS c FROM supabase_migrations.schema_migrations
         WHERE version IN ('20261226090000','20261226090100','20261226090200',
                           '20261226090300','20261226090400','20261226090500')$q$,
      false, true, '')))[1]::text)::int
  END AS applied_count
),
expected(signature, expect_secdef, expect_search_path, auth_exec, anon_exec, service_exec) AS (
  VALUES
    ('public.certificate_cohort_for_registration(timestamptz)', false, true, false, false, false),
    ('public.certificate_coupons_guard()', true, true, false, false, false),
    ('public.certificate_coupon_redemptions_immutable()', true, true, false, false, false),
    ('public.certificate_entitlements_guard()', true, true, false, false, false),
    ('public.certificate_ensure_entitlement(uuid)', true, true, false, false, false),
    ('public.certificate_set_internship_cohort()', true, true, false, false, false),
    ('public.certificate_create_entitlement_after_internship_insert()', true, true, false, false, false),
    ('public.certificate_payment_orders_guard()', true, true, false, false, false),
    ('public.certificate_payment_events_immutable()', true, true, false, false, false),
    ('public.certificate_state_json(uuid)', true, true, false, false, false),
    ('public.get_my_certificate_payment_state(uuid)', true, true, true, false, false),
    ('public.apply_certificate_coupon(uuid, text)', true, true, true, false, false),
    ('public.prepare_certificate_payment_order(uuid)', true, true, true, false, false),
    ('public.attach_certificate_payment_order(text, text, text, timestamptz, text)', true, true, false, false, true),
    ('public.fail_certificate_payment_order_creation(text, text)', true, true, false, false, true),
    ('public.certificate_admin_coupon_json(public.certificate_coupons)', true, true, false, false, false),
    ('public.admin_create_certificate_coupon(text, timestamptz, integer, text)', true, true, true, false, false),
    ('public.admin_update_certificate_coupon(uuid, timestamptz, integer, boolean)', true, true, true, false, false),
    ('public.admin_list_certificate_coupons()', true, true, true, false, false),
    ('public.admin_list_certificate_payment_records()', true, true, true, false, false),
    ('public.admin_remove_student(uuid)', true, true, true, false, false),
    ('public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)', true, true, false, false, true),
    ('public.protect_certificate_fields()', true, true, false, false, false),
    ('public.protect_profile_registration_fields()', true, true, false, false, false),
    ('public.certificate_required_task_count(text, text)', false, true, true, false, false),
    ('public.certificate_entitlement_is_issuance_ready(uuid)', true, true, false, false, false),
    ('public.issue_certificate(uuid)', true, true, true, false, false),
    ('public.revoke_certificate(uuid, text)', true, true, true, false, false),
    ('public.reissue_certificate(uuid)', true, true, true, false, false),
    ('public.verify_certificate(text)', true, true, true, true, true)
),
evaluated AS (
  SELECT e.*, p.oid,
         CASE WHEN p.oid IS NULL THEN NULL
              WHEN p.prosecdef IS DISTINCT FROM e.expect_secdef THEN 'SECURITY DEFINER mismatch'
              WHEN e.expect_search_path AND COALESCE(array_to_string(p.proconfig, ' '), '') NOT LIKE '%search_path=public%' THEN 'search_path mismatch'
              WHEN has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM e.auth_exec THEN 'authenticated EXECUTE mismatch'
              WHEN has_function_privilege('anon', p.oid, 'EXECUTE') IS DISTINCT FROM e.anon_exec THEN 'anon EXECUTE mismatch'
              WHEN has_function_privilege('service_role', p.oid, 'EXECUTE') IS DISTINCT FROM e.service_exec THEN 'service_role EXECUTE mismatch'
         END AS problem
    FROM expected e
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(e.signature)
)
SELECT '6_POST_APPLY_FUNCTIONS' AS section, ev.signature AS object_name,
       CASE
         WHEN ev.oid IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN ev.problem IS NULL THEN 'PASS'
         WHEN a.applied_count = 0 THEN 'PENDING'
         ELSE 'FAIL'
       END AS status,
       CASE
         WHEN ev.oid IS NULL THEN 'function missing'
         WHEN ev.problem IS NULL THEN format('secdef=%s; search_path=%s; exec auth=%s anon=%s service=%s',
                                             ev.expect_secdef, ev.expect_search_path, ev.auth_exec, ev.anon_exec, ev.service_exec)
         WHEN a.applied_count = 0 THEN 'pre-apply baseline: ' || ev.problem
         ELSE ev.problem
       END AS detail
FROM evaluated ev CROSS JOIN applied a
ORDER BY ev.signature;

-- -----------------------------------------------------------------------------
-- 7. POST-APPLY: TRIGGERS, RLS, POLICIES, GRANTS, INDEXES AND CODE HARDENING
-- -----------------------------------------------------------------------------
WITH applied AS (
  SELECT CASE
    WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN 0
    ELSE ((xpath('/row/c/text()', query_to_xml(
      $q$SELECT count(*) AS c FROM supabase_migrations.schema_migrations
         WHERE version IN ('20261226090000','20261226090100','20261226090200',
                           '20261226090300','20261226090400','20261226090500')$q$,
      false, true, '')))[1]::text)::int
  END AS applied_count
),
new_fin_tables(t) AS (
  VALUES ('certificate_pricing_policies'), ('certificate_cohorts'), ('certificate_coupons'),
         ('certificate_entitlements'), ('certificate_coupon_redemptions'),
         ('certificate_payment_orders'), ('certificate_payment_events')
),
triggers(table_name, trigger_name, function_name) AS (
  VALUES
    ('internships', 'protect_certificate_fields', 'protect_certificate_fields'),
    ('internships', 'certificate_set_internship_cohort', 'certificate_set_internship_cohort'),
    ('internships', 'certificate_create_entitlement', 'certificate_create_entitlement_after_internship_insert'),
    ('profiles', 'protect_profile_registration_fields', 'protect_profile_registration_fields'),
    ('certificate_coupons', 'certificate_coupons_guard', 'certificate_coupons_guard'),
    ('certificate_coupon_redemptions', 'certificate_coupon_redemptions_immutable', 'certificate_coupon_redemptions_immutable'),
    ('certificate_entitlements', 'certificate_entitlements_guard', 'certificate_entitlements_guard'),
    ('certificate_payment_orders', 'certificate_payment_orders_guard', 'certificate_payment_orders_guard'),
    ('certificate_payment_events', 'certificate_payment_events_immutable', 'certificate_payment_events_immutable')
),
trigger_eval AS (
  SELECT e.table_name, e.trigger_name, e.function_name,
         t.tgenabled, p.proname AS actual_function
    FROM triggers e
    LEFT JOIN pg_class c ON c.relnamespace = 'public'::regnamespace AND c.relname = e.table_name
    LEFT JOIN pg_trigger t ON t.tgrelid = c.oid AND t.tgname = e.trigger_name AND NOT t.tgisinternal
    LEFT JOIN pg_proc p ON p.oid = t.tgfoid
),
constraints(conname) AS (
  VALUES
    ('certificate_coupons_code_unique'),
    ('certificate_coupons_window_check'),
    ('certificate_entitlements_internship_unique'),
    ('certificate_coupon_redemptions_entitlement_unique'),
    ('certificate_coupon_redemptions_once_per_coupon'),
    ('certificate_payment_orders_merchant_order_unique'),
    ('certificate_payment_orders_cf_order_unique'),
    ('certificate_payment_events_dedupe_unique'),
    ('internships_certificate_cohort_check'),
    ('internships_certificate_cohort_fkey')
),
source AS (
  SELECT
    (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.verify_certificate(text)')) AS verify_src,
    (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.issue_certificate(uuid)')) AS issue_src,
    (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.reissue_certificate(uuid)')) AS reissue_src,
    (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.protect_certificate_fields()')) AS protect_src,
    (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.certificate_state_json(uuid)')) AS state_src,
    (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.prepare_certificate_payment_order(uuid)')) AS prepare_src,
    (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)')) AS record_event_src,
    (SELECT pg_get_triggerdef(t.oid) FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'internships'
       AND t.tgname = 'protect_certificate_fields' AND NOT t.tgisinternal) AS protect_trigger_def,
    (SELECT pg_get_constraintdef(con.oid) FROM pg_constraint con
      WHERE con.conrelid = 'public.internships'::regclass AND con.conname = 'internships_certificate_cohort_check') AS cohort_check_def
)
SELECT '7_POST_APPLY_HARDENING' AS section, 'trigger:' || te.trigger_name AS object_name,
       CASE WHEN te.tgenabled IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
            WHEN te.tgenabled = 'D' OR te.actual_function IS DISTINCT FROM te.function_name THEN 'FAIL'
            ELSE 'PASS' END,
       CASE WHEN te.tgenabled IS NULL THEN 'trigger missing'
            WHEN te.tgenabled = 'D' THEN 'trigger disabled'
            WHEN te.actual_function IS DISTINCT FROM te.function_name THEN 'trigger calls ' || COALESCE(te.actual_function, 'unknown')
            ELSE 'enabled on ' || te.table_name || ' -> ' || te.actual_function || '()' END
FROM trigger_eval te CROSS JOIN applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'rls_and_no_policies:' || t,
       CASE
         WHEN c.oid IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN NOT c.relrowsecurity THEN 'FAIL'
         WHEN EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t) THEN 'FAIL'
         ELSE 'PASS'
       END,
       CASE WHEN c.oid IS NULL THEN 'table missing'
            WHEN NOT c.relrowsecurity THEN 'RLS disabled'
            WHEN EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t) THEN 'client policies exist on a default-deny financial table'
            ELSE 'RLS enabled; 0 policies' END
FROM new_fin_tables nf CROSS JOIN applied a
LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || nf.t)
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'grants_denied_to_clients:' || t,
       CASE
         WHEN c.oid IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('anon', c.oid, 'INSERT')
           OR has_table_privilege('anon', c.oid, 'UPDATE') OR has_table_privilege('anon', c.oid, 'DELETE')
           OR has_table_privilege('authenticated', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'INSERT')
           OR has_table_privilege('authenticated', c.oid, 'UPDATE') OR has_table_privilege('authenticated', c.oid, 'DELETE')
           THEN 'FAIL'
         WHEN NOT (has_table_privilege('service_role', c.oid, 'SELECT') AND has_table_privilege('service_role', c.oid, 'INSERT')
                   AND has_table_privilege('service_role', c.oid, 'UPDATE') AND has_table_privilege('service_role', c.oid, 'DELETE'))
           THEN 'FAIL'
         ELSE 'PASS'
       END,
       CASE WHEN c.oid IS NULL THEN 'table missing'
            ELSE 'expected SELECT/INSERT/UPDATE/DELETE for service_role only' END
FROM new_fin_tables nf CROSS JOIN applied a
LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || nf.t)
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'audit_log_rls_and_admin_select_policy',
       CASE
         WHEN c.oid IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN NOT c.relrowsecurity THEN 'FAIL'
         WHEN (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'certificate_audit_log') <> 1 THEN 'FAIL'
         WHEN NOT EXISTS (
           SELECT 1 FROM pg_policies p
            WHERE p.schemaname = 'public' AND p.tablename = 'certificate_audit_log'
              AND p.policyname = 'Admins read certificate audit log'
              AND p.cmd = 'SELECT'
              AND p.roles = ARRAY['authenticated']::name[]
              AND COALESCE(p.qual, '') LIKE '%has_role%'
         ) THEN 'FAIL'
         ELSE 'PASS'
       END,
       'exactly one authenticated SELECT policy using has_role(admin); no INSERT policy'
FROM applied a LEFT JOIN pg_class c ON c.oid = to_regclass('public.certificate_audit_log')
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'audit_log_grants',
       CASE
         WHEN c.oid IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN has_table_privilege('authenticated', c.oid, 'SELECT')
          AND NOT has_table_privilege('authenticated', c.oid, 'INSERT')
          AND NOT has_table_privilege('authenticated', c.oid, 'UPDATE')
          AND NOT has_table_privilege('authenticated', c.oid, 'DELETE')
          AND NOT has_table_privilege('anon', c.oid, 'SELECT')
          AND NOT has_table_privilege('anon', c.oid, 'INSERT')
          AND NOT has_table_privilege('anon', c.oid, 'UPDATE')
          AND NOT has_table_privilege('anon', c.oid, 'DELETE')
          AND has_table_privilege('service_role', c.oid, 'SELECT')
          AND has_table_privilege('service_role', c.oid, 'INSERT')
          AND has_table_privilege('service_role', c.oid, 'UPDATE')
          AND has_table_privilege('service_role', c.oid, 'DELETE')
           THEN 'PASS'
         ELSE 'FAIL'
       END,
       'authenticated SELECT only; anon none; service_role full write for SECURITY DEFINER audit writes'
FROM applied a LEFT JOIN pg_class c ON c.oid = to_regclass('public.certificate_audit_log')
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'legacy_tables_locked:' || lt.t,
       CASE
         WHEN c.oid IS NULL THEN 'PASS'
         WHEN NOT c.relrowsecurity THEN 'FAIL'
         WHEN EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = lt.t) THEN 'FAIL'
         WHEN has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT')
           OR has_table_privilege('anon', c.oid, 'INSERT') OR has_table_privilege('authenticated', c.oid, 'INSERT')
           OR has_table_privilege('anon', c.oid, 'UPDATE') OR has_table_privilege('authenticated', c.oid, 'UPDATE')
           OR has_table_privilege('anon', c.oid, 'DELETE') OR has_table_privilege('authenticated', c.oid, 'DELETE')
           THEN 'FAIL'
         ELSE 'PASS'
       END,
       CASE WHEN c.oid IS NULL THEN 'table absent (nothing to lock; handled by 90400)'
            ELSE 'RLS enabled, no policies, no anon/authenticated grants; rows preserved' END
FROM (VALUES ('certificate_payments'), ('app_settings')) AS lt(t)
CROSS JOIN applied a
LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || lt.t)
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'unique_partial_index:certificate_payment_orders_one_open_per_entitlement',
       CASE
         WHEN i.indexrelid IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN i.indisunique AND i.indpred IS NOT NULL THEN 'PASS' ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       'one open (creating/pending) payment order per entitlement'
FROM applied a
LEFT JOIN pg_index i ON i.indexrelid = to_regclass('public.certificate_payment_orders_one_open_per_entitlement')
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'constraint:' || co.conname,
       CASE WHEN con.oid IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END ELSE 'PASS' END,
       CASE WHEN con.oid IS NULL THEN 'constraint missing' ELSE pg_get_constraintdef(con.oid) END
FROM constraints co CROSS JOIN applied a
LEFT JOIN pg_constraint con ON con.conname = co.conname AND con.connamespace = 'public'::regnamespace
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'function_body:verify_certificate_safe_contract',
       CASE
         WHEN s.verify_src IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN s.verify_src LIKE '%Certificate Verified%'
          AND s.verify_src LIKE '%Invalid Certificate%'
          AND s.verify_src LIKE '%i.certificate_code = v_code%'
          AND s.verify_src LIKE '%i.certificate_status = ''issued''%'
          AND s.verify_src LIKE '%i.status IN (''active'', ''completed'')%'
          AND s.verify_src !~* '(certificate_revoke_reason|certificate_revoked_at|certificate_revoked_by|certificate_audit_log)'
          AND s.verify_src !~* '\m(insert|update|delete)\M'
           THEN 'PASS' ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       'verified lookup only by current code + issued + active/completed; allow-listed fields; no revocation/audit references or writes'
FROM source s CROSS JOIN applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'function_body:issue_certificate_122bit_retry',
       CASE
         WHEN s.issue_src IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN s.issue_src LIKE '%replace(gen_random_uuid()::text, ''-'', '''')%'
          AND s.issue_src LIKE '%YRNT-CERT-%'
          AND s.issue_src LIKE '%EXCEPTION WHEN unique_violation%'
          AND s.issue_src ~* 'LOOP'
          AND s.issue_src !~* 'substring\s*\(\s*gen_random_uuid\(\)::text\s*,\s*1\s*,\s*8\s*\)'
           THEN 'PASS' ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       'full 32-hex UUID (122-bit) identifier in a unique-violation retry loop; no truncated 8-hex generator'
FROM source s CROSS JOIN applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'function_body:reissue_certificate_122bit_retry',
       CASE
         WHEN s.reissue_src IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN s.reissue_src LIKE '%replace(gen_random_uuid()::text, ''-'', '''')%'
          AND s.reissue_src LIKE '%YRNT-CERT-%'
          AND s.reissue_src LIKE '%EXCEPTION WHEN unique_violation%'
          AND s.reissue_src ~* 'LOOP'
          AND s.reissue_src !~* 'substring\s*\(\s*gen_random_uuid\(\)::text\s*,\s*1\s*,\s*8\s*\)'
           THEN 'PASS' ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       'full 32-hex UUID (122-bit) identifier in a unique-violation retry loop; no truncated 8-hex generator'
FROM source s CROSS JOIN applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'function_body:protect_certificate_fields_blocks_insert_forgery',
       CASE
         WHEN s.protect_src IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN s.protect_src LIKE '%TG_OP = ''INSERT''%'
          AND s.protect_src LIKE '%NEW.certificate_status := ''none''%'
          AND s.protect_src LIKE '%NEW.certificate_code := NULL%'
          AND COALESCE(s.protect_trigger_def, '') ~* 'BEFORE INSERT OR UPDATE ON public\.internships'
          AND COALESCE(s.protect_trigger_def, '') ~* 'protect_certificate_fields\(\)'
           THEN 'PASS' ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       'BEFORE INSERT OR UPDATE trigger resets forged certificate fields on browser-created rows'
FROM source s CROSS JOIN applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'cohort_check_constraint_definition',
       CASE
         WHEN s.cohort_check_def IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN s.cohort_check_def LIKE '%legacy%' AND s.cohort_check_def LIKE '%2027%' THEN 'PASS' ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       COALESCE(s.cohort_check_def, 'missing')
FROM source s CROSS JOIN applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'coupon_expires_at_optional',
       CASE
         WHEN NOT EXISTS (
           SELECT 1 FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.table_name = 'certificate_coupons' AND c.column_name = 'expires_at'
         ) THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN EXISTS (
           SELECT 1 FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.table_name = 'certificate_coupons' AND c.column_name = 'expires_at'
              AND c.is_nullable = 'YES'
         ) THEN 'PASS'
         ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       'certificate_coupons.expires_at must be nullable so coupon expiry is optional'
FROM applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'coupon_window_check_allows_no_expiry',
       CASE
         WHEN s.coupon_window_def IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN s.coupon_window_def ~* 'expires_at IS NULL.*OR.*expires_at > valid_from' THEN 'PASS'
         ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       COALESCE(s.coupon_window_def, 'constraint missing')
FROM (SELECT (SELECT pg_get_constraintdef(con.oid) FROM pg_constraint con
               WHERE con.conrelid = to_regclass('public.certificate_coupons')
                 AND con.conname = 'certificate_coupons_window_check') AS coupon_window_def) s
CROSS JOIN applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'function_body:state_json_payment_task_gate',
       CASE
         WHEN s.state_src IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN s.state_src ~* 'tasks_approved' AND s.state_src ~* 'tasks_required'
          AND s.state_src ~* 'tasks_remaining' AND s.state_src ~* 'tasks_complete'
          AND s.state_src ~* 'payment_allowed' AND s.state_src ~* 'v_approved >= v_required'
           THEN 'PASS' ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       'student state exposes approved/required/remaining task counts and payment_allowed'
FROM source s CROSS JOIN applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'function_body:prepare_requires_task_completion',
       CASE
         WHEN s.prepare_src IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN s.prepare_src ~* 'TASKS_INCOMPLETE' AND s.prepare_src ~* 'v_approved < v_required'
           THEN 'PASS' ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       'prepare_certificate_payment_order refuses payment initiation until all required tasks are approved'
FROM source s CROSS JOIN applied a
UNION ALL
SELECT '7_POST_APPLY_HARDENING', 'function_body:record_event_reconciliation_type',
       CASE
         WHEN s.record_event_src IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
         WHEN s.record_event_src ~* 'PAYMENT_SUCCESS_RECONCILIATION'
          AND s.record_event_src ~* 'PAYMENT_SUCCESS_WEBHOOK'
           THEN 'PASS' ELSE CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
       END,
       'record_certificate_payment_event accepts both signed webhook and server-reconciled success events'
FROM source s CROSS JOIN applied a;

-- -----------------------------------------------------------------------------
-- 8. POST-APPLY: DATA INVARIANTS
-- -----------------------------------------------------------------------------
WITH applied AS (
  SELECT CASE
    WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN 0
    ELSE ((xpath('/row/c/text()', query_to_xml(
      $q$SELECT count(*) AS c FROM supabase_migrations.schema_migrations
         WHERE version IN ('20261226090000','20261226090100','20261226090200',
                           '20261226090300','20261226090400','20261226090500')$q$,
      false, true, '')))[1]::text)::int
  END AS applied_count
),
counts AS (
  SELECT
    CASE WHEN to_regclass('public.certificate_entitlements') IS NOT NULL THEN
      ((xpath('/row/c/text()', query_to_xml(
        $q$SELECT count(*) AS c FROM public.internships i
             LEFT JOIN public.certificate_entitlements e ON e.internship_id = i.id
            WHERE e.id IS NULL$q$, false, true, '')))[1]::text)::bigint
    END AS missing_entitlements,
    CASE WHEN to_regclass('public.certificate_entitlements') IS NOT NULL THEN
      ((xpath('/row/c/text()', query_to_xml(
        $q$SELECT count(*) AS c FROM public.internships i
             JOIN public.certificate_entitlements e ON e.internship_id = i.id
            WHERE ((i.created_at AT TIME ZONE 'Asia/Kolkata') < TIMESTAMP '2027-01-01 00:00:00'
                   OR (i.created_at AT TIME ZONE 'Asia/Kolkata') >= TIMESTAMP '2028-01-01 00:00:00')
              AND NOT (e.cohort = 'legacy' AND e.status = 'settled'
                       AND e.settlement_source = 'legacy_free'
                       AND e.amount_payable_paise = 0 AND e.amount_paid_paise = 0)$q$,
        false, true, '')))[1]::text)::bigint
    END AS bad_legacy_entitlements,
    CASE WHEN to_regclass('public.certificate_entitlements') IS NOT NULL THEN
      ((xpath('/row/c/text()', query_to_xml(
        $q$SELECT count(*) AS c FROM public.internships i
             JOIN public.certificate_entitlements e ON e.internship_id = i.id
            WHERE (i.created_at AT TIME ZONE 'Asia/Kolkata') >= TIMESTAMP '2027-01-01 00:00:00'
              AND (i.created_at AT TIME ZONE 'Asia/Kolkata') <  TIMESTAMP '2028-01-01 00:00:00'
              AND NOT (i.certificate_cohort = '2027' AND e.cohort = '2027')$q$,
        false, true, '')))[1]::text)::bigint
    END AS bad_2027_cohort_entitlements,
    CASE WHEN to_regclass('public.certificate_pricing_policies') IS NOT NULL
           AND to_regclass('public.certificate_cohorts') IS NOT NULL THEN
      ((xpath('/row/c/text()', query_to_xml(
        $q$SELECT (
             (SELECT count(*) FROM (VALUES ('legacy_free_v1', 0, 'INR', true), ('paid_99_v1', 9900, 'INR', true)) AS v(id, amt, cur, active)
               LEFT JOIN public.certificate_pricing_policies p ON p.id = v.id
               WHERE p.id IS NULL OR p.amount_paise <> v.amt OR p.currency <> v.cur OR p.active <> v.active)
             +
             (SELECT count(*) FROM (VALUES ('legacy', 'legacy_free_v1'), ('2027', 'paid_99_v1')) AS v(code, policy_id)
               LEFT JOIN public.certificate_cohorts c ON c.code = v.code
               WHERE c.code IS NULL OR c.pricing_policy_id <> v.policy_id)
           ) AS c$q$, false, true, '')))[1]::text)::bigint
    END AS bad_pricing_seeds
)
SELECT '8_POST_APPLY_DATA' AS section, 'every_internship_has_exactly_one_entitlement' AS check_name,
       CASE WHEN c.missing_entitlements IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
            WHEN c.missing_entitlements = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
       COALESCE('missing=' || c.missing_entitlements::text, 'not checked (table absent)') AS detail
FROM counts c CROSS JOIN applied a
UNION ALL
SELECT '8_POST_APPLY_DATA', 'non_2027_registrations_are_settled_legacy_free',
       CASE WHEN c.bad_legacy_entitlements IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
            WHEN c.bad_legacy_entitlements = 0 THEN 'PASS' ELSE 'FAIL' END,
       COALESCE('violations=' || c.bad_legacy_entitlements::text, 'not checked (table absent)')
FROM counts c CROSS JOIN applied a
UNION ALL
SELECT '8_POST_APPLY_DATA', '2027_registrations_are_in_2027_cohort',
       CASE WHEN c.bad_2027_cohort_entitlements IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
            WHEN c.bad_2027_cohort_entitlements = 0 THEN 'PASS' ELSE 'FAIL' END,
       COALESCE('violations=' || c.bad_2027_cohort_entitlements::text, 'not checked (table absent)')
FROM counts c CROSS JOIN applied a
UNION ALL
SELECT '8_POST_APPLY_DATA', 'pricing_and_cohort_seeds_exact',
       CASE WHEN c.bad_pricing_seeds IS NULL THEN CASE WHEN a.applied_count = 0 THEN 'PENDING' ELSE 'FAIL' END
            WHEN c.bad_pricing_seeds = 0 THEN 'PASS' ELSE 'FAIL' END,
       COALESCE('mismatches=' || c.bad_pricing_seeds::text, 'not checked (table absent)')
FROM counts c CROSS JOIN applied a;

-- -----------------------------------------------------------------------------
-- 9. GATES SUMMARY
--    PRE_APPLY_GATE  = GO only when baseline passes, no duplicate codes, none of
--                      the six versions applied, and no new-only objects exist.
--    POST_APPLY_GATE = PASS only when all six versions are applied and the
--                      post-apply catalog/data gates below pass.
--    Any HOLD/NO_GO/FAIL requires owner review. This script changes nothing.
-- -----------------------------------------------------------------------------
WITH applied AS (
  SELECT
    CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN NULL
         ELSE ((xpath('/row/c/text()', query_to_xml(
           $q$SELECT count(*) AS c FROM supabase_migrations.schema_migrations
              WHERE version IN ('20261226090000','20261226090100','20261226090200',
                                '20261226090300','20261226090400','20261226090500')$q$,
           false, true, '')))[1]::text)::int
    END AS applied_count
),
baseline AS (
  SELECT
    (SELECT count(*) FROM (VALUES ('profiles'),('internships'),('submissions'),('domains'),('user_roles')) AS rt(t)
      WHERE to_regclass('public.' || rt.t) IS NULL) AS missing_tables,
    (SELECT count(*) FROM (VALUES
       ('profiles','id'),('profiles','full_name'),('profiles','created_at'),('profiles','role'),
       ('internships','id'),('internships','student_id'),('internships','domain_id'),
       ('internships','status'),('internships','created_at'),('internships','internship_code'),
       ('submissions','id'),('submissions','internship_id'),('submissions','task_no'),('submissions','status'),
       ('domains','id'),('domains','slug'),('domains','name'),
       ('user_roles','user_id'),('user_roles','role')
     ) AS rc(t, c)
      WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.columns ic
         WHERE ic.table_schema = 'public' AND ic.table_name = rc.t AND ic.column_name = rc.c
      )) AS missing_columns,
    (SELECT count(*) FROM (VALUES
       ('public.has_role(uuid, public.app_role)'),('auth.uid()'),('auth.role()')
     ) AS rf(sig)
      WHERE to_regprocedure(rf.sig) IS NULL) AS missing_functions
),
data AS (
  SELECT count(*)::bigint AS duplicate_groups
    FROM (
      SELECT to_jsonb(i) ->> 'certificate_code' AS code
        FROM public.internships i
       WHERE to_jsonb(i) ->> 'certificate_code' IS NOT NULL
       GROUP BY 1
      HAVING count(*) > 1
    ) x
),
present_new AS (
  SELECT
    (SELECT count(*) FROM unnest(ARRAY[
       'certificate_pricing_policies','certificate_cohorts','certificate_coupons',
       'certificate_entitlements','certificate_coupon_redemptions',
       'certificate_payment_orders','certificate_payment_events'
     ]) AS t WHERE to_regclass('public.' || t) IS NOT NULL)
    +
    (SELECT count(*) FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = 'internships' AND c.column_name = 'certificate_cohort')
    +
    (SELECT count(*) FROM unnest(ARRAY[
       'public.certificate_cohort_for_registration(timestamptz)',
       'public.certificate_coupons_guard()','public.certificate_coupon_redemptions_immutable()',
       'public.certificate_entitlements_guard()','public.certificate_ensure_entitlement(uuid)',
       'public.certificate_set_internship_cohort()',
       'public.certificate_create_entitlement_after_internship_insert()',
       'public.certificate_payment_orders_guard()','public.certificate_payment_events_immutable()',
       'public.certificate_state_json(uuid)','public.get_my_certificate_payment_state(uuid)',
       'public.apply_certificate_coupon(uuid, text)','public.prepare_certificate_payment_order(uuid)',
       'public.attach_certificate_payment_order(text, text, text, timestamptz, text)',
       'public.fail_certificate_payment_order_creation(text, text)',
       'public.certificate_admin_coupon_json(public.certificate_coupons)',
       'public.admin_create_certificate_coupon(text, timestamptz, integer, text)',
       'public.admin_update_certificate_coupon(uuid, timestamptz, integer, boolean)',
       'public.admin_list_certificate_coupons()','public.admin_list_certificate_payment_records()',
       'public.admin_remove_student(uuid)',
       'public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)',
       'public.protect_profile_registration_fields()',
       'public.certificate_entitlement_is_issuance_ready(uuid)',
       'public.verify_certificate(text)'
     ]) AS sig WHERE to_regprocedure(sig) IS NOT NULL) AS present_new_only_objects
),
extra_checks AS (
  SELECT
    -- Section 5: every expected table and column exists.
    (
      SELECT count(*)
        FROM (VALUES
          ('certificate_pricing_policies', ARRAY['id','amount_paise','currency','description','active','created_at']::text[]),
          ('certificate_cohorts', ARRAY['code','pricing_policy_id','description','created_at']::text[]),
          ('certificate_coupons', ARRAY['id','code','description','waiver_percent','max_redemptions','redemption_count','valid_from','expires_at','disabled','disabled_at','created_by','created_at','updated_at']::text[]),
          ('certificate_entitlements', ARRAY['id','internship_id','student_id','pricing_policy_id','cohort','list_amount_paise','discount_paise','amount_payable_paise','amount_paid_paise','currency','status','settlement_source','settled_at','coupon_id','coupon_code_snapshot','coupon_redeemed_at','payment_reference','created_at','updated_at']::text[]),
          ('certificate_coupon_redemptions', ARRAY['id','coupon_id','entitlement_id','internship_id','student_id','coupon_code_snapshot','discount_paise','redeemed_at']::text[]),
          ('certificate_payment_orders', ARRAY['id','entitlement_id','internship_id','student_id','merchant_order_id','cf_order_id','payment_session_id','amount_paise','currency','status','provider_status','failure_code','failure_reason','cf_payment_id','paid_amount_paise','created_at','updated_at','expires_at','paid_at']::text[]),
          ('certificate_payment_events', ARRAY['id','dedupe_key','event_type','order_id','merchant_order_id','cf_order_id','cf_payment_id','payment_status','amount_paise','currency','outcome','detail','payload','received_at','processed_at']::text[]),
          ('certificate_audit_log', ARRAY['id','internship_id','action','admin_id','old_certificate_code','new_certificate_code','reason','created_at']::text[]),
          ('internships', ARRAY['certificate_cohort','duration','certificate_code','certificate_issued_at','certificate_released_by','certificate_released_at','certificate_status','certificate_revoked_at','certificate_revoked_by','certificate_revoke_reason']::text[])
        ) AS e(table_name, expected_columns)
       WHERE to_regclass('public.' || e.table_name) IS NULL
          OR EXISTS (
            SELECT 1 FROM unnest(e.expected_columns) AS c
             WHERE NOT EXISTS (
               SELECT 1 FROM information_schema.columns ic
                WHERE ic.table_schema = 'public' AND ic.table_name = e.table_name AND ic.column_name = c
             )
          )
    ) AS table_problems,
    -- Section 6: every expected function exists with the exact security contract and grants.
    (
      SELECT count(*)
        FROM (VALUES
          ('public.certificate_cohort_for_registration(timestamptz)', false, true, false, false, false),
          ('public.certificate_coupons_guard()', true, true, false, false, false),
          ('public.certificate_coupon_redemptions_immutable()', true, true, false, false, false),
          ('public.certificate_entitlements_guard()', true, true, false, false, false),
          ('public.certificate_ensure_entitlement(uuid)', true, true, false, false, false),
          ('public.certificate_set_internship_cohort()', true, true, false, false, false),
          ('public.certificate_create_entitlement_after_internship_insert()', true, true, false, false, false),
          ('public.certificate_payment_orders_guard()', true, true, false, false, false),
          ('public.certificate_payment_events_immutable()', true, true, false, false, false),
          ('public.certificate_state_json(uuid)', true, true, false, false, false),
          ('public.get_my_certificate_payment_state(uuid)', true, true, true, false, false),
          ('public.apply_certificate_coupon(uuid, text)', true, true, true, false, false),
          ('public.prepare_certificate_payment_order(uuid)', true, true, true, false, false),
          ('public.attach_certificate_payment_order(text, text, text, timestamptz, text)', true, true, false, false, true),
          ('public.fail_certificate_payment_order_creation(text, text)', true, true, false, false, true),
          ('public.certificate_admin_coupon_json(public.certificate_coupons)', true, true, false, false, false),
          ('public.admin_create_certificate_coupon(text, timestamptz, integer, text)', true, true, true, false, false),
          ('public.admin_update_certificate_coupon(uuid, timestamptz, integer, boolean)', true, true, true, false, false),
          ('public.admin_list_certificate_coupons()', true, true, true, false, false),
          ('public.admin_list_certificate_payment_records()', true, true, true, false, false),
          ('public.admin_remove_student(uuid)', true, true, true, false, false),
          ('public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)', true, true, false, false, true),
          ('public.protect_certificate_fields()', true, true, false, false, false),
          ('public.protect_profile_registration_fields()', true, true, false, false, false),
          ('public.certificate_required_task_count(text, text)', false, true, true, false, false),
          ('public.certificate_entitlement_is_issuance_ready(uuid)', true, true, false, false, false),
          ('public.issue_certificate(uuid)', true, true, true, false, false),
          ('public.revoke_certificate(uuid, text)', true, true, true, false, false),
          ('public.reissue_certificate(uuid)', true, true, true, false, false),
          ('public.verify_certificate(text)', true, true, true, true, true)
        ) AS e(signature, expect_secdef, expect_search_path, auth_exec, anon_exec, service_exec)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(e.signature)
       WHERE p.oid IS NULL
          OR p.prosecdef IS DISTINCT FROM e.expect_secdef
          OR (e.expect_search_path AND COALESCE(array_to_string(p.proconfig, ' '), '') NOT LIKE '%search_path=public%')
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM e.auth_exec
          OR has_function_privilege('anon', p.oid, 'EXECUTE') IS DISTINCT FROM e.anon_exec
          OR has_function_privilege('service_role', p.oid, 'EXECUTE') IS DISTINCT FROM e.service_exec
    ) AS function_problems,
    -- Section 7: every expected trigger is enabled and calls the expected function.
    (
      SELECT count(*)
        FROM (VALUES
          ('internships', 'protect_certificate_fields', 'protect_certificate_fields'),
          ('internships', 'certificate_set_internship_cohort', 'certificate_set_internship_cohort'),
          ('internships', 'certificate_create_entitlement', 'certificate_create_entitlement_after_internship_insert'),
          ('profiles', 'protect_profile_registration_fields', 'protect_profile_registration_fields'),
          ('certificate_coupons', 'certificate_coupons_guard', 'certificate_coupons_guard'),
          ('certificate_coupon_redemptions', 'certificate_coupon_redemptions_immutable', 'certificate_coupon_redemptions_immutable'),
          ('certificate_entitlements', 'certificate_entitlements_guard', 'certificate_entitlements_guard'),
          ('certificate_payment_orders', 'certificate_payment_orders_guard', 'certificate_payment_orders_guard'),
          ('certificate_payment_events', 'certificate_payment_events_immutable', 'certificate_payment_events_immutable')
        ) AS e(table_name, trigger_name, function_name)
        LEFT JOIN pg_class c ON c.relnamespace = 'public'::regnamespace AND c.relname = e.table_name
        LEFT JOIN pg_trigger t ON t.tgrelid = c.oid AND t.tgname = e.trigger_name AND NOT t.tgisinternal
        LEFT JOIN pg_proc p ON p.oid = t.tgfoid
       WHERE t.tgenabled IS NULL OR t.tgenabled = 'D' OR p.proname IS DISTINCT FROM e.function_name
    ) AS trigger_problems,
    -- Section 7: every new financial table has RLS enabled, zero client policies, and service_role-only grants.
    (
      SELECT count(*)
        FROM unnest(ARRAY[
          'certificate_pricing_policies','certificate_cohorts','certificate_coupons',
          'certificate_entitlements','certificate_coupon_redemptions',
          'certificate_payment_orders','certificate_payment_events'
        ]) AS t
        LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t)
       WHERE c.oid IS NULL
          OR NOT c.relrowsecurity
          OR EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t)
          OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('anon', c.oid, 'INSERT')
          OR has_table_privilege('anon', c.oid, 'UPDATE') OR has_table_privilege('anon', c.oid, 'DELETE')
          OR has_table_privilege('authenticated', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'INSERT')
          OR has_table_privilege('authenticated', c.oid, 'UPDATE') OR has_table_privilege('authenticated', c.oid, 'DELETE')
          OR NOT (
            has_table_privilege('service_role', c.oid, 'SELECT') AND has_table_privilege('service_role', c.oid, 'INSERT')
            AND has_table_privilege('service_role', c.oid, 'UPDATE') AND has_table_privilege('service_role', c.oid, 'DELETE')
          )
    ) AS financial_table_problems,
    -- Section 7: audit log RLS, policy and grants.
    (CASE
      WHEN to_regclass('public.certificate_audit_log') IS NULL THEN 1
      WHEN NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.certificate_audit_log'::regclass) THEN 1
      WHEN (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificate_audit_log') <> 1 THEN 1
      WHEN NOT EXISTS (
        SELECT 1 FROM pg_policies p
         WHERE p.schemaname = 'public' AND p.tablename = 'certificate_audit_log'
           AND p.policyname = 'Admins read certificate audit log'
           AND p.cmd = 'SELECT'
           AND p.roles = ARRAY['authenticated']::name[]
           AND COALESCE(p.qual, '') LIKE '%has_role%'
      ) THEN 1
      WHEN NOT has_table_privilege('authenticated', 'public.certificate_audit_log', 'SELECT')
        OR has_table_privilege('authenticated', 'public.certificate_audit_log', 'INSERT')
        OR has_table_privilege('authenticated', 'public.certificate_audit_log', 'UPDATE')
        OR has_table_privilege('authenticated', 'public.certificate_audit_log', 'DELETE')
        OR has_table_privilege('anon', 'public.certificate_audit_log', 'SELECT')
        OR has_table_privilege('anon', 'public.certificate_audit_log', 'INSERT')
        OR has_table_privilege('anon', 'public.certificate_audit_log', 'UPDATE')
        OR has_table_privilege('anon', 'public.certificate_audit_log', 'DELETE')
        OR NOT has_table_privilege('service_role', 'public.certificate_audit_log', 'SELECT')
        OR NOT has_table_privilege('service_role', 'public.certificate_audit_log', 'INSERT')
        OR NOT has_table_privilege('service_role', 'public.certificate_audit_log', 'UPDATE')
        OR NOT has_table_privilege('service_role', 'public.certificate_audit_log', 'DELETE')
      THEN 1
      ELSE 0
    END) AS audit_problems,
    -- Section 7: legacy financial tables remain locked and untouched.
    (
      SELECT count(*)
        FROM (VALUES ('certificate_payments'), ('app_settings')) AS lt(t)
        LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || lt.t)
       WHERE c.oid IS NOT NULL AND (
         NOT c.relrowsecurity
         OR EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = lt.t)
         OR has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT')
         OR has_table_privilege('anon', c.oid, 'INSERT') OR has_table_privilege('authenticated', c.oid, 'INSERT')
         OR has_table_privilege('anon', c.oid, 'UPDATE') OR has_table_privilege('authenticated', c.oid, 'UPDATE')
         OR has_table_privilege('anon', c.oid, 'DELETE') OR has_table_privilege('authenticated', c.oid, 'DELETE')
       )
    ) AS legacy_lock_problems,
    -- Section 7: one open payment order per entitlement partial unique index.
    (CASE WHEN EXISTS (
      SELECT 1 FROM pg_index i
       WHERE i.indexrelid = to_regclass('public.certificate_payment_orders_one_open_per_entitlement')
         AND i.indisunique AND i.indpred IS NOT NULL
    ) THEN 0 ELSE 1 END) AS partial_index_problems,
    -- Section 7: every named constraint exists.
    (
      SELECT count(*)
        FROM (VALUES
          ('certificate_coupons_code_unique'),
          ('certificate_coupons_window_check'),
          ('certificate_entitlements_internship_unique'),
          ('certificate_coupon_redemptions_entitlement_unique'),
          ('certificate_coupon_redemptions_once_per_coupon'),
          ('certificate_payment_orders_merchant_order_unique'),
          ('certificate_payment_orders_cf_order_unique'),
          ('certificate_payment_events_dedupe_unique'),
          ('internships_certificate_cohort_check'),
          ('internships_certificate_cohort_fkey')
        ) AS co(conname)
       WHERE NOT EXISTS (
         SELECT 1 FROM pg_constraint con
          WHERE con.conname = co.conname AND con.connamespace = 'public'::regnamespace
       )
    ) AS constraint_problems,
    -- Section 7: exact function-body / trigger / constraint-definition contracts.
    (
      CASE WHEN to_regprocedure('public.verify_certificate(text)') IS NULL THEN 1
           WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.verify_certificate(text)')) LIKE '%Certificate Verified%'
            AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.verify_certificate(text)')) LIKE '%Invalid Certificate%'
            AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.verify_certificate(text)')) LIKE '%i.certificate_code = v_code%'
            AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.verify_certificate(text)')) LIKE '%i.certificate_status = ''issued''%'
            AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.verify_certificate(text)')) LIKE '%i.status IN (''active'', ''completed'')%'
            AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.verify_certificate(text)')) !~* '(certificate_revoke_reason|certificate_revoked_at|certificate_revoked_by|certificate_audit_log)'
            AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.verify_certificate(text)')) !~* '\m(insert|update|delete)\M'
           THEN 0 ELSE 1 END
      + CASE WHEN to_regprocedure('public.issue_certificate(uuid)') IS NULL THEN 1
             WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.issue_certificate(uuid)')) LIKE '%replace(gen_random_uuid()::text, ''-'', '''')%'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.issue_certificate(uuid)')) LIKE '%YRNT-CERT-%'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.issue_certificate(uuid)')) LIKE '%EXCEPTION WHEN unique_violation%'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.issue_certificate(uuid)')) ~* 'LOOP'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.issue_certificate(uuid)')) !~* 'substring\s*\(\s*gen_random_uuid\(\)::text\s*,\s*1\s*,\s*8\s*\)'
             THEN 0 ELSE 1 END
      + CASE WHEN to_regprocedure('public.reissue_certificate(uuid)') IS NULL THEN 1
             WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.reissue_certificate(uuid)')) LIKE '%replace(gen_random_uuid()::text, ''-'', '''')%'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.reissue_certificate(uuid)')) LIKE '%YRNT-CERT-%'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.reissue_certificate(uuid)')) LIKE '%EXCEPTION WHEN unique_violation%'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.reissue_certificate(uuid)')) ~* 'LOOP'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.reissue_certificate(uuid)')) !~* 'substring\s*\(\s*gen_random_uuid\(\)::text\s*,\s*1\s*,\s*8\s*\)'
             THEN 0 ELSE 1 END
      + CASE WHEN to_regprocedure('public.protect_certificate_fields()') IS NULL THEN 1
             WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.protect_certificate_fields()')) LIKE '%TG_OP = ''INSERT''%'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.protect_certificate_fields()')) LIKE '%NEW.certificate_status := ''none''%'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.protect_certificate_fields()')) LIKE '%NEW.certificate_code := NULL%'
              AND COALESCE((
                SELECT pg_get_triggerdef(t.oid) FROM pg_trigger t
                  JOIN pg_class c ON c.oid = t.tgrelid
                 WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'internships'
                   AND t.tgname = 'protect_certificate_fields' AND NOT t.tgisinternal
              ), '') ~* 'BEFORE INSERT OR UPDATE ON public\.internships'
              AND COALESCE((
                SELECT pg_get_triggerdef(t.oid) FROM pg_trigger t
                  JOIN pg_class c ON c.oid = t.tgrelid
                 WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'internships'
                   AND t.tgname = 'protect_certificate_fields' AND NOT t.tgisinternal
              ), '') ~* 'protect_certificate_fields\(\)'
             THEN 0 ELSE 1 END
      + CASE WHEN to_regprocedure('public.certificate_state_json(uuid)') IS NULL THEN 1
             WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.certificate_state_json(uuid)')) ~* 'tasks_approved'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.certificate_state_json(uuid)')) ~* 'tasks_required'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.certificate_state_json(uuid)')) ~* 'tasks_remaining'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.certificate_state_json(uuid)')) ~* 'tasks_complete'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.certificate_state_json(uuid)')) ~* 'payment_allowed'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.certificate_state_json(uuid)')) ~* 'v_approved >= v_required'
             THEN 0 ELSE 1 END
      + CASE WHEN to_regprocedure('public.prepare_certificate_payment_order(uuid)') IS NULL THEN 1
             WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.prepare_certificate_payment_order(uuid)')) ~* 'TASKS_INCOMPLETE'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.prepare_certificate_payment_order(uuid)')) ~* 'v_approved < v_required'
             THEN 0 ELSE 1 END
      + CASE WHEN to_regprocedure('public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)') IS NULL THEN 1
             WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)')) ~* 'PAYMENT_SUCCESS_RECONCILIATION'
              AND (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)')) ~* 'PAYMENT_SUCCESS_WEBHOOK'
             THEN 0 ELSE 1 END
    ) AS function_body_problems,
    -- Section 7: cohort check constraint + optional coupon expiry + window constraint.
    (CASE
      WHEN to_regclass('public.internships') IS NULL THEN 1
      WHEN EXISTS (
        SELECT 1 FROM pg_constraint con
         WHERE con.conrelid = 'public.internships'::regclass
           AND con.conname = 'internships_certificate_cohort_check'
           AND pg_get_constraintdef(con.oid) LIKE '%legacy%'
           AND pg_get_constraintdef(con.oid) LIKE '%2027%'
      ) THEN 0 ELSE 1
    END)
    + (CASE WHEN EXISTS (
        SELECT 1 FROM information_schema.columns c
         WHERE c.table_schema = 'public' AND c.table_name = 'certificate_coupons'
           AND c.column_name = 'expires_at' AND c.is_nullable = 'YES'
      ) THEN 0 ELSE 1 END)
    + (CASE WHEN EXISTS (
        SELECT 1 FROM pg_constraint con
         WHERE con.conrelid = to_regclass('public.certificate_coupons')
           AND con.conname = 'certificate_coupons_window_check'
           AND pg_get_constraintdef(con.oid) ~* 'expires_at IS NULL.*OR.*expires_at > valid_from'
      ) THEN 0 ELSE 1 END) AS schema_definition_problems,
    -- Section 8: every post-apply data invariant.
    (
      CASE WHEN to_regclass('public.certificate_entitlements') IS NULL THEN 1
           ELSE ((xpath('/row/c/text()', query_to_xml(
             $q$SELECT count(*) AS c FROM public.internships i
                  LEFT JOIN public.certificate_entitlements e ON e.internship_id = i.id
                 WHERE e.id IS NULL$q$, false, true, '')))[1]::text)::int
      END
      + CASE WHEN to_regclass('public.certificate_entitlements') IS NULL THEN 1
             ELSE ((xpath('/row/c/text()', query_to_xml(
               $q$SELECT count(*) AS c FROM public.internships i
                    JOIN public.certificate_entitlements e ON e.internship_id = i.id
                   WHERE ((i.created_at AT TIME ZONE 'Asia/Kolkata') < TIMESTAMP '2027-01-01 00:00:00'
                          OR (i.created_at AT TIME ZONE 'Asia/Kolkata') >= TIMESTAMP '2028-01-01 00:00:00')
                     AND NOT (e.cohort = 'legacy' AND e.status = 'settled'
                              AND e.settlement_source = 'legacy_free'
                              AND e.amount_payable_paise = 0 AND e.amount_paid_paise = 0)$q$,
               false, true, '')))[1]::text)::int
      END
      + CASE WHEN to_regclass('public.certificate_entitlements') IS NULL THEN 1
             ELSE ((xpath('/row/c/text()', query_to_xml(
               $q$SELECT count(*) AS c FROM public.internships i
                    JOIN public.certificate_entitlements e ON e.internship_id = i.id
                   WHERE (i.created_at AT TIME ZONE 'Asia/Kolkata') >= TIMESTAMP '2027-01-01 00:00:00'
                     AND (i.created_at AT TIME ZONE 'Asia/Kolkata') <  TIMESTAMP '2028-01-01 00:00:00'
                     AND NOT (i.certificate_cohort = '2027' AND e.cohort = '2027')$q$,
               false, true, '')))[1]::text)::int
      END
      + CASE WHEN to_regclass('public.certificate_pricing_policies') IS NULL
               OR to_regclass('public.certificate_cohorts') IS NULL THEN 1
             ELSE ((xpath('/row/c/text()', query_to_xml(
               $q$SELECT (
                    (SELECT count(*) FROM (VALUES ('legacy_free_v1', 0, 'INR', true), ('paid_99_v1', 9900, 'INR', true)) AS v(id, amt, cur, active)
                      LEFT JOIN public.certificate_pricing_policies p ON p.id = v.id
                      WHERE p.id IS NULL OR p.amount_paise <> v.amt OR p.currency <> v.cur OR p.active <> v.active)
                    +
                    (SELECT count(*) FROM (VALUES ('legacy', 'legacy_free_v1'), ('2027', 'paid_99_v1')) AS v(code, policy_id)
                      LEFT JOIN public.certificate_cohorts c ON c.code = v.code
                      WHERE c.code IS NULL OR c.pricing_policy_id <> v.policy_id)
                  ) AS c$q$, false, true, '')))[1]::text)::int
      END
    ) AS post_data_problems,
    -- Sections 2/5-7: certificate-code format and unique index readiness.
    (CASE WHEN to_regclass('public.internships') IS NULL THEN 1
          ELSE ((xpath('/row/c/text()', query_to_xml(
            $q$SELECT count(*) AS c FROM public.internships i
               WHERE to_jsonb(i) ->> 'certificate_code' IS NOT NULL
                 AND (to_jsonb(i) ->> 'certificate_code') !~ '^[A-Z0-9][A-Z0-9-]{3,63}$'$q$,
            false, true, '')))[1]::text)::int
     END) AS historical_format_problems,
    (CASE WHEN to_regclass('public.internships') IS NULL THEN 1
          WHEN EXISTS (
            SELECT 1 FROM pg_index i
              JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
             WHERE i.indrelid = 'public.internships'::regclass
               AND i.indisunique AND i.indnkeyatts = 1
               AND i.indpred IS NULL AND i.indexprs IS NULL
               AND a.attname = 'certificate_code'
          ) THEN 0 ELSE 1
     END) AS certificate_code_index_problems
),
extra_gate AS (
  SELECT ec.*,
         (ec.table_problems + ec.function_problems + ec.trigger_problems
          + ec.financial_table_problems + ec.audit_problems + ec.legacy_lock_problems
          + ec.partial_index_problems + ec.constraint_problems
          + ec.function_body_problems + ec.schema_definition_problems
          + ec.post_data_problems + ec.historical_format_problems
          + ec.certificate_code_index_problems) AS total_problems
    FROM extra_checks ec
),
post_catalog AS (
  SELECT
    (SELECT count(*) FROM unnest(ARRAY[
      'certificate_pricing_policies','certificate_cohorts','certificate_coupons',
      'certificate_entitlements','certificate_coupon_redemptions',
      'certificate_payment_orders','certificate_payment_events','certificate_audit_log'
    ]) AS t WHERE to_regclass('public.' || t) IS NULL)
    +
    (SELECT count(*) FROM unnest(ARRAY[
      'public.certificate_cohort_for_registration(timestamptz)','public.certificate_coupons_guard()',
      'public.certificate_coupon_redemptions_immutable()','public.certificate_entitlements_guard()',
      'public.certificate_ensure_entitlement(uuid)','public.certificate_set_internship_cohort()',
      'public.certificate_create_entitlement_after_internship_insert()',
      'public.certificate_payment_orders_guard()','public.certificate_payment_events_immutable()',
      'public.certificate_state_json(uuid)','public.get_my_certificate_payment_state(uuid)',
      'public.apply_certificate_coupon(uuid, text)','public.prepare_certificate_payment_order(uuid)',
      'public.attach_certificate_payment_order(text, text, text, timestamptz, text)',
      'public.fail_certificate_payment_order_creation(text, text)',
      'public.certificate_admin_coupon_json(public.certificate_coupons)',
      'public.admin_create_certificate_coupon(text, timestamptz, integer, text)',
      'public.admin_update_certificate_coupon(uuid, timestamptz, integer, boolean)',
      'public.admin_list_certificate_coupons()','public.admin_list_certificate_payment_records()',
      'public.admin_remove_student(uuid)',
      'public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)',
      'public.protect_certificate_fields()','public.protect_profile_registration_fields()',
      'public.certificate_required_task_count(text, text)',
      'public.certificate_entitlement_is_issuance_ready(uuid)',
      'public.issue_certificate(uuid)','public.revoke_certificate(uuid, text)',
      'public.reissue_certificate(uuid)','public.verify_certificate(text)'
    ]) AS sig WHERE to_regprocedure(sig) IS NULL)
    AS missing_catalog_objects,
    (SELECT count(*) FROM unnest(ARRAY[
      'certificate_pricing_policies','certificate_cohorts','certificate_coupons',
      'certificate_entitlements','certificate_coupon_redemptions',
      'certificate_payment_orders','certificate_payment_events'
    ]) AS t
     LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t)
     WHERE c.oid IS NULL OR NOT c.relrowsecurity
        OR EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t)
    ) AS rls_policy_problems,
    (SELECT CASE
       WHEN to_regclass('public.certificate_audit_log') IS NULL THEN 1
       WHEN NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.certificate_audit_log'::regclass) THEN 1
       WHEN (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificate_audit_log') <> 1 THEN 1
       WHEN has_table_privilege('authenticated', 'public.certificate_audit_log', 'INSERT') THEN 1
       WHEN has_table_privilege('anon', 'public.certificate_audit_log', 'SELECT') THEN 1
       ELSE 0 END) AS audit_problems,
    CASE WHEN to_regprocedure('public.verify_certificate(text)') IS NULL THEN 1
         WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.verify_certificate(text)'))
              ~* '(certificate_revoke_reason|certificate_revoked_at|certificate_revoked_by|certificate_audit_log)' THEN 1
         ELSE 0 END AS verify_body_problem,
    CASE WHEN to_regprocedure('public.issue_certificate(uuid)') IS NULL THEN 1
         WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.issue_certificate(uuid)'))
              !~* 'replace\(gen_random_uuid\(\)::text' THEN 1
         WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.issue_certificate(uuid)'))
              ~* 'substring\s*\(\s*gen_random_uuid\(\)::text\s*,\s*1\s*,\s*8\s*\)' THEN 1
         ELSE 0 END
    +
    CASE WHEN to_regprocedure('public.reissue_certificate(uuid)') IS NULL THEN 1
         WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.reissue_certificate(uuid)'))
              !~* 'replace\(gen_random_uuid\(\)::text' THEN 1
         WHEN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.reissue_certificate(uuid)'))
              ~* 'substring\s*\(\s*gen_random_uuid\(\)::text\s*,\s*1\s*,\s*8\s*\)' THEN 1
         ELSE 0 END AS cert_id_generator_problems,
    CASE WHEN to_regclass('public.certificate_coupons') IS NULL THEN 1
         WHEN NOT EXISTS (
           SELECT 1 FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.table_name = 'certificate_coupons'
              AND c.column_name = 'expires_at' AND c.is_nullable = 'YES'
         ) THEN 1
         WHEN NOT EXISTS (
           SELECT 1 FROM pg_constraint con
            WHERE con.conrelid = to_regclass('public.certificate_coupons')
              AND con.conname = 'certificate_coupons_window_check'
              AND pg_get_constraintdef(con.oid) ~* 'expires_at IS NULL.*OR.*expires_at > valid_from'
         ) THEN 1
         WHEN to_regprocedure('public.certificate_state_json(uuid)') IS NULL
           OR (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.certificate_state_json(uuid)')) !~* 'payment_allowed' THEN 1
         WHEN to_regprocedure('public.prepare_certificate_payment_order(uuid)') IS NULL
           OR (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.prepare_certificate_payment_order(uuid)')) !~* 'TASKS_INCOMPLETE' THEN 1
         WHEN to_regprocedure('public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)') IS NULL
           OR (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)')) !~* 'PAYMENT_SUCCESS_RECONCILIATION' THEN 1
         ELSE 0 END AS payment_fix_problems
),
post_data AS (
  SELECT
    CASE WHEN to_regclass('public.certificate_entitlements') IS NULL THEN 1
         ELSE ((xpath('/row/c/text()', query_to_xml(
           $q$SELECT count(*) AS c FROM public.internships i
                LEFT JOIN public.certificate_entitlements e ON e.internship_id = i.id
               WHERE e.id IS NULL$q$, false, true, '')))[1]::text)::int
    END
    +
    CASE WHEN to_regclass('public.certificate_entitlements') IS NULL THEN 1
         ELSE ((xpath('/row/c/text()', query_to_xml(
           $q$SELECT count(*) AS c FROM public.internships i
                JOIN public.certificate_entitlements e ON e.internship_id = i.id
               WHERE ((i.created_at AT TIME ZONE 'Asia/Kolkata') < TIMESTAMP '2027-01-01 00:00:00'
                      OR (i.created_at AT TIME ZONE 'Asia/Kolkata') >= TIMESTAMP '2028-01-01 00:00:00')
                 AND NOT (e.cohort = 'legacy' AND e.status = 'settled'
                          AND e.settlement_source = 'legacy_free'
                          AND e.amount_payable_paise = 0 AND e.amount_paid_paise = 0)$q$,
           false, true, '')))[1]::text)::int
    END
    +
    CASE WHEN to_regclass('public.certificate_entitlements') IS NULL THEN 1
         ELSE ((xpath('/row/c/text()', query_to_xml(
           $q$SELECT count(*) AS c FROM public.internships i
                JOIN public.certificate_entitlements e ON e.internship_id = i.id
               WHERE (i.created_at AT TIME ZONE 'Asia/Kolkata') >= TIMESTAMP '2027-01-01 00:00:00'
                 AND (i.created_at AT TIME ZONE 'Asia/Kolkata') <  TIMESTAMP '2028-01-01 00:00:00'
                 AND NOT (i.certificate_cohort = '2027' AND e.cohort = '2027')$q$,
           false, true, '')))[1]::text)::int
    END
    +
    CASE WHEN to_regclass('public.certificate_pricing_policies') IS NULL
           OR to_regclass('public.certificate_cohorts') IS NULL THEN 1
         ELSE ((xpath('/row/c/text()', query_to_xml(
           $q$SELECT (
                (SELECT count(*) FROM (VALUES ('legacy_free_v1', 0, 'INR', true), ('paid_99_v1', 9900, 'INR', true)) AS v(id, amt, cur, active)
                  LEFT JOIN public.certificate_pricing_policies p ON p.id = v.id
                  WHERE p.id IS NULL OR p.amount_paise <> v.amt OR p.currency <> v.cur OR p.active <> v.active)
                +
                (SELECT count(*) FROM (VALUES ('legacy', 'legacy_free_v1'), ('2027', 'paid_99_v1')) AS v(code, policy_id)
                  LEFT JOIN public.certificate_cohorts c ON c.code = v.code
                  WHERE c.code IS NULL OR c.pricing_policy_id <> v.policy_id)
              ) AS c$q$, false, true, '')))[1]::text)::int
    END AS post_data_problems
)
SELECT '9_GATES_SUMMARY' AS section,
       format('PRE_APPLY_GATE=%s',
         CASE
           WHEN a.applied_count IS NULL THEN 'NO_GO_HISTORY_TABLE_MISSING'
           WHEN b.missing_tables + b.missing_columns + b.missing_functions > 0
             OR d.duplicate_groups > 0 THEN 'NO_GO_BASELINE_OR_DATA_BLOCKERS'
           WHEN a.applied_count > 0 AND a.applied_count < 6 THEN 'NO_GO_PARTIAL_MIGRATION_HISTORY'
           WHEN a.applied_count = 6 THEN 'HOLD_ALREADY_APPLIED_CHECK_POST_APPLY_GATE'
           WHEN p.present_new_only_objects > 0 THEN 'NO_GO_SCHEMA_DRIFT_OR_ALREADY_PRESENT'
           ELSE 'GO'
         END) AS check_name,
       CASE
         WHEN a.applied_count IS NULL THEN 'UNKNOWN'
         WHEN b.missing_tables + b.missing_columns + b.missing_functions > 0 OR d.duplicate_groups > 0 THEN 'NO_GO'
         WHEN a.applied_count > 0 AND a.applied_count < 6 THEN 'NO_GO'
         WHEN a.applied_count = 6 THEN 'HOLD'
         WHEN p.present_new_only_objects > 0 THEN 'NO_GO'
         ELSE 'GO'
       END AS status,
       format('applied=%s; missing_baseline=%s; duplicate_code_groups=%s; new_only_objects_present=%s; post_catalog_missing=%s; rls_policy_problems=%s; audit_problems=%s; verify_body_problem=%s; cert_id_generator_problems=%s; payment_fix_problems=%s; post_data_problems=%s; extra_post_problems=%s [tables=%s functions=%s triggers=%s financial=%s audit=%s legacy=%s index=%s constraints=%s bodies=%s schema=%s data=%s format=%s code_index=%s]',
              COALESCE(a.applied_count::text, 'unknown'),
              b.missing_tables + b.missing_columns + b.missing_functions,
              d.duplicate_groups, p.present_new_only_objects,
              pc.missing_catalog_objects, pc.rls_policy_problems, pc.audit_problems,
              pc.verify_body_problem, pc.cert_id_generator_problems, pc.payment_fix_problems, pd.post_data_problems,
              ec.total_problems, ec.table_problems, ec.function_problems, ec.trigger_problems,
              ec.financial_table_problems, ec.audit_problems, ec.legacy_lock_problems,
              ec.partial_index_problems, ec.constraint_problems, ec.function_body_problems,
              ec.schema_definition_problems, ec.post_data_problems, ec.historical_format_problems,
              ec.certificate_code_index_problems) AS detail
FROM applied a CROSS JOIN baseline b CROSS JOIN data d CROSS JOIN present_new p
CROSS JOIN post_catalog pc CROSS JOIN post_data pd CROSS JOIN extra_gate ec
UNION ALL
SELECT '9_GATES_SUMMARY',
       format('POST_APPLY_GATE=%s',
         CASE
           WHEN a.applied_count IS NULL OR a.applied_count = 0 THEN 'NOT_APPLIED'
           WHEN a.applied_count < 6 THEN 'FAIL_INCOMPLETE_MIGRATION_HISTORY'
           WHEN pc.missing_catalog_objects > 0 OR pc.rls_policy_problems > 0
             OR pc.audit_problems > 0 OR pc.verify_body_problem > 0
             OR pc.cert_id_generator_problems > 0 OR pc.payment_fix_problems > 0
             OR pd.post_data_problems > 0 OR ec.total_problems > 0
             OR d.duplicate_groups > 0 OR b.missing_tables + b.missing_columns + b.missing_functions > 0
             THEN 'FAIL_SEE_SECTIONS_5_TO_8'
           ELSE 'PASS'
         END) AS check_name,
       CASE
         WHEN a.applied_count IS NULL OR a.applied_count = 0 THEN 'PENDING'
         WHEN a.applied_count < 6 THEN 'FAIL'
         WHEN pc.missing_catalog_objects > 0 OR pc.rls_policy_problems > 0
           OR pc.audit_problems > 0 OR pc.verify_body_problem > 0
           OR pc.cert_id_generator_problems > 0 OR pc.payment_fix_problems > 0
           OR pd.post_data_problems > 0 OR ec.total_problems > 0
           OR d.duplicate_groups > 0 OR b.missing_tables + b.missing_columns + b.missing_functions > 0
           THEN 'FAIL'
         ELSE 'PASS'
       END AS status,
       format('applied=%s/6; missing_baseline=%s; duplicate_code_groups=%s; post_catalog_missing=%s; rls_policy_problems=%s; audit_problems=%s; verify_body_problem=%s; cert_id_generator_problems=%s; payment_fix_problems=%s; post_data_problems=%s; extra_post_problems=%s [tables=%s functions=%s triggers=%s financial=%s audit=%s legacy=%s index=%s constraints=%s bodies=%s schema=%s data=%s format=%s code_index=%s]',
              COALESCE(a.applied_count::text, 'unknown'),
              b.missing_tables + b.missing_columns + b.missing_functions,
              d.duplicate_groups, pc.missing_catalog_objects,
              pc.rls_policy_problems, pc.audit_problems, pc.verify_body_problem,
              pc.cert_id_generator_problems, pc.payment_fix_problems, pd.post_data_problems,
              ec.total_problems, ec.table_problems, ec.function_problems, ec.trigger_problems,
              ec.financial_table_problems, ec.audit_problems, ec.legacy_lock_problems,
              ec.partial_index_problems, ec.constraint_problems, ec.function_body_problems,
              ec.schema_definition_problems, ec.post_data_problems, ec.historical_format_problems,
              ec.certificate_code_index_problems) AS detail
FROM applied a CROSS JOIN baseline b CROSS JOIN data d CROSS JOIN present_new p
CROSS JOIN post_catalog pc CROSS JOIN post_data pd CROSS JOIN extra_gate ec;

-- -----------------------------------------------------------------------------
-- 10. MANUAL UPI (2027 TEMPORARY WORKFLOW) — READ-ONLY POST-APPLY CHECK
--     Verifies tables, default-deny RLS, zero client policies, RPC security,
--     private storage buckets, amount/UTR constraints, and audit immutability.
--     Returns PENDING when 20261231090000 is not yet applied.
-- -----------------------------------------------------------------------------
WITH manual_present AS (
  SELECT to_regclass('public.manual_upi_payments') IS NOT NULL AS applied
),
expected_tables(table_name) AS (
  VALUES
    ('manual_upi_payment_settings'),
    ('manual_upi_payments'),
    ('manual_upi_payment_audit')
),
table_checks AS (
  SELECT '10_MANUAL_UPI_CHECK' AS section,
         'table_rls' AS check_group,
         et.table_name AS object_name,
         CASE
           WHEN NOT mp.applied THEN 'PENDING'
           WHEN c.oid IS NULL THEN 'FAIL'
           WHEN NOT c.relrowsecurity THEN 'FAIL'
           WHEN EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = et.table_name) THEN 'FAIL'
           WHEN has_table_privilege('anon', c.oid, 'SELECT')
             OR has_table_privilege('anon', c.oid, 'INSERT')
             OR has_table_privilege('anon', c.oid, 'UPDATE')
             OR has_table_privilege('anon', c.oid, 'DELETE')
             OR has_table_privilege('authenticated', c.oid, 'SELECT')
             OR has_table_privilege('authenticated', c.oid, 'INSERT')
             OR has_table_privilege('authenticated', c.oid, 'UPDATE')
             OR has_table_privilege('authenticated', c.oid, 'DELETE') THEN 'FAIL'
           ELSE 'PASS'
         END AS status,
         'Default-deny RLS enabled, zero client policies, no anon/authenticated grants' AS detail
    FROM expected_tables et
    CROSS JOIN manual_present mp
    LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || et.table_name)
),
expected_fns(sig, auth_exec, anon_exec) AS (
  VALUES
    ('public.manual_upi_payment_guard()', false, false),
    ('public.manual_upi_payment_audit_immutable()', false, false),
    ('public.manual_upi_payment_settings_touch()', false, false),
    ('public.get_my_manual_upi_payment_state(uuid)', true, false),
    ('public.submit_manual_upi_payment(uuid, text, text, text)', true, false),
    ('public.admin_set_manual_upi_qr(text, text)', true, false),
    ('public.admin_list_manual_upi_payments()', true, false),
    ('public.admin_review_manual_upi_payment(uuid, text, text, boolean)', true, false),
    ('public.admin_get_manual_upi_payment_evidence(uuid)', true, false)
),
fn_checks AS (
  SELECT '10_MANUAL_UPI_CHECK' AS section,
         'function_security' AS check_group,
         ef.sig AS object_name,
         CASE
           WHEN NOT mp.applied THEN 'PENDING'
           WHEN p.oid IS NULL THEN 'FAIL'
           WHEN NOT p.prosecdef THEN 'FAIL'
           WHEN COALESCE(array_to_string(p.proconfig, ' '), '') NOT LIKE '%search_path=public%' THEN 'FAIL'
           WHEN has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM ef.auth_exec THEN 'FAIL'
           WHEN has_function_privilege('anon', p.oid, 'EXECUTE') IS DISTINCT FROM ef.anon_exec THEN 'FAIL'
           ELSE 'PASS'
         END AS status,
         'SECURITY DEFINER, search_path=public, least-privilege EXECUTE grants' AS detail
    FROM expected_fns ef
    CROSS JOIN manual_present mp
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(ef.sig)
),
constraint_checks AS (
  SELECT '10_MANUAL_UPI_CHECK' AS section,
         'constraint_trigger' AS check_group,
         chk.object_name,
         CASE
           WHEN NOT mp.applied THEN 'PENDING'
           WHEN chk.ok THEN 'PASS'
           ELSE 'FAIL'
         END AS status,
         chk.detail
    FROM manual_present mp
    CROSS JOIN LATERAL (VALUES
      (
        'manual_upi_payments.amount_paise = 9900',
        EXISTS (
          SELECT 1 FROM pg_constraint con
           WHERE con.conrelid = to_regclass('public.manual_upi_payments')
             AND con.contype = 'c'
             AND pg_get_constraintdef(con.oid) ~* 'amount_paise\s*=\s*9900'
        ),
        'Fixed INR 99 (9900 paise) CHECK constraint'
      ),
      (
        'manual_upi_payments_utr_unique',
        EXISTS (
          SELECT 1 FROM pg_constraint con
           WHERE con.conrelid = to_regclass('public.manual_upi_payments')
             AND con.conname = 'manual_upi_payments_utr_unique'
             AND con.contype = 'u'
        ),
        'Unique UTR constraint'
      ),
      (
        'manual_upi_payment_audit_immutable trigger',
        EXISTS (
          SELECT 1 FROM pg_trigger t
           WHERE t.tgrelid = to_regclass('public.manual_upi_payment_audit')
             AND t.tgname = 'manual_upi_payment_audit_immutable'
             AND NOT t.tgisinternal
             AND t.tgenabled <> 'D'
        ),
        'Immutable audit history trigger enabled'
      )
    ) AS chk(object_name, ok, detail)
),
bucket_checks AS (
  SELECT '10_MANUAL_UPI_CHECK' AS section,
         'private_storage' AS check_group,
         b.bucket_id AS object_name,
         CASE
           WHEN NOT mp.applied THEN 'PENDING'
           WHEN to_regclass('storage.buckets') IS NULL THEN 'WARN'
           WHEN EXISTS (
             SELECT 1 FROM storage.buckets sb
              WHERE sb.id = b.bucket_id
                AND sb.public = false
                AND sb.file_size_limit = b.max_bytes
           )
           AND NOT EXISTS (
             SELECT 1 FROM pg_policies p
              WHERE p.schemaname = 'storage'
                AND p.tablename = 'objects'
                AND (COALESCE(p.qual, '') LIKE '%' || b.bucket_id || '%'
                     OR COALESCE(p.with_check, '') LIKE '%' || b.bucket_id || '%')
           ) THEN 'PASS'
           ELSE 'FAIL'
         END AS status,
         format('Private bucket (public=false, limit=%s bytes) with zero browser storage policies', b.max_bytes) AS detail
    FROM manual_present mp
    CROSS JOIN (VALUES
      ('manual-upi-qr', 2097152),
      ('manual-upi-evidence', 5242880)
    ) AS b(bucket_id, max_bytes)
)
SELECT * FROM table_checks
UNION ALL SELECT * FROM fn_checks
UNION ALL SELECT * FROM constraint_checks
UNION ALL SELECT * FROM bucket_checks
ORDER BY check_group, object_name;
