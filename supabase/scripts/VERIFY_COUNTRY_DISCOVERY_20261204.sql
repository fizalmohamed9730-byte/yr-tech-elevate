-- =============================================================================
-- VERIFY COUNTRY & DISCOVERY ANALYTICS (READ-ONLY) — 2026-12-04
-- Run in Supabase SQL Editor after applying
-- 20261204030000_add_country_discovery_analytics.sql.
-- No statement here writes data.
-- =============================================================================

-- 1. Columns exist with the expected type ------------------------------------
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'profiles'
  AND column_name IN ('country', 'discovery_source', 'discovery_other')
ORDER BY column_name;

-- Expected: three rows, data_type = text, is_nullable = YES.

-- 2. Coverage (existing rows keep NULL — that is expected) -------------------
SELECT
  count(*)                                                        AS total_profiles,
  count(*) FILTER (WHERE country IS NOT NULL AND country <> '')   AS with_country,
  count(*) FILTER (WHERE discovery_source IS NOT NULL
                     AND discovery_source <> '')                  AS with_discovery,
  count(*) FILTER (WHERE discovery_source = 'Other'
                     AND discovery_other IS NOT NULL
                     AND discovery_other <> '')                   AS with_other_text
FROM public.profiles;

-- 3. Applicants by country (what the dashboard should show) ------------------
SELECT country, count(*) AS applicants
FROM public.profiles
WHERE country IS NOT NULL AND btrim(country) <> ''
GROUP BY country
ORDER BY applicants DESC, country;

-- 4. How users found YR NOVATECH ---------------------------------------------
SELECT discovery_source, count(*) AS applicants
FROM public.profiles
WHERE discovery_source IS NOT NULL AND btrim(discovery_source) <> ''
GROUP BY discovery_source
ORDER BY applicants DESC, discovery_source;

-- 5. Formatting duplicates (should be empty; the app now normalises them) ----
SELECT lower(btrim(country)) AS country_key,
       count(DISTINCT country) AS variants,
       array_agg(DISTINCT country) AS labels
FROM public.profiles
WHERE country IS NOT NULL AND btrim(country) <> ''
GROUP BY 1
HAVING count(DISTINCT country) > 1
ORDER BY variants DESC;

SELECT lower(btrim(discovery_source)) AS source_key,
       count(DISTINCT discovery_source) AS variants,
       array_agg(DISTINCT discovery_source) AS labels
FROM public.profiles
WHERE discovery_source IS NOT NULL AND btrim(discovery_source) <> ''
GROUP BY 1
HAVING count(DISTINCT discovery_source) > 1
ORDER BY variants DESC;

-- 6. New registrations after the fix (last 7 days) ---------------------------
SELECT
  count(*)                                                      AS new_profiles_7d,
  count(*) FILTER (WHERE country IS NOT NULL AND country <> '') AS new_with_country,
  count(*) FILTER (WHERE discovery_source IS NOT NULL
                     AND discovery_source <> '')                AS new_with_discovery
FROM public.profiles
WHERE created_at > now() - interval '7 days';

-- 7. Confirm the auth trigger was NOT changed --------------------------------
-- Expected: on_auth_user_created + tr_auto_confirm_emails only.
SELECT tgname, pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t
WHERE t.tgrelid = 'auth.users'::regclass
  AND NOT t.tgisinternal
ORDER BY tgname;
