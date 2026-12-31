import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { CashfreeConfigError, loadCashfreeConfig } from "../src/lib/cashfree.server.ts";

const SIX_PAYMENT_MIGRATIONS = [
  "supabase/migrations/20261226090000_certificate_pricing_and_entitlements.sql",
  "supabase/migrations/20261226090100_certificate_payment_orders_and_events.sql",
  "supabase/migrations/20261226090200_certificate_coupon_and_payment_rpcs.sql",
  "supabase/migrations/20261226090300_certificate_backfill_legacy_entitlements.sql",
  "supabase/migrations/20261226090400_certificate_issuance_gate_and_security_hardening.sql",
  "supabase/migrations/20261226090500_public_certificate_verification.sql",
];

const repoFile = (relativePath) => new URL(`../${relativePath}`, import.meta.url);

async function readRepoFile(relativePath) {
  return readFile(repoFile(relativePath), "utf8");
}

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `missing start marker: ${startMarker}`);
  const end = endMarker ? source.indexOf(endMarker, start + startMarker.length) : source.length;
  assert.ok(end > start, `missing end marker after ${startMarker}: ${endMarker}`);
  return source.slice(start, end);
}

/* -------------------------------------------------------------------------- */
/* Payment migration alignment (Release B; not applied to production)         */
/* -------------------------------------------------------------------------- */

test("unapplied payment migrations derive and backfill cohort from internships.created_at only", async () => {
  const pricingMigration = await readRepoFile(SIX_PAYMENT_MIGRATIONS[0]);
  const backfillMigration = await readRepoFile(SIX_PAYMENT_MIGRATIONS[3]);

  assert.match(pricingMigration, /public\.certificate_cohort_for_registration\(i\.created_at\)/);
  assert.doesNotMatch(pricingMigration, /COALESCE\(p\.created_at/);
  assert.doesNotMatch(pricingMigration, /FROM public\.profiles p/);

  const cohortTrigger = sliceBetween(
    pricingMigration,
    "CREATE OR REPLACE FUNCTION public.certificate_set_internship_cohort()",
    "DROP TRIGGER IF EXISTS certificate_set_internship_cohort",
  );
  assert.match(cohortTrigger, /NEW\.created_at := now\(\);/);
  assert.match(
    cohortTrigger,
    /NEW\.certificate_cohort := public\.certificate_cohort_for_registration\(NEW\.created_at\);/,
  );
  assert.match(cohortTrigger, /IF NEW\.created_at IS DISTINCT FROM OLD\.created_at THEN/);
  assert.doesNotMatch(cohortTrigger, /profiles/);

  assert.match(
    backfillMigration,
    /WHERE \(i\.created_at AT TIME ZONE 'Asia\/Kolkata'\) < TIMESTAMP '2027-01-01 00:00:00'/,
  );
  assert.doesNotMatch(backfillMigration, /p\.created_at/);
});

test("all six unapplied payment migrations avoid profiles.created_at as a cohort source", async () => {
  for (const path of SIX_PAYMENT_MIGRATIONS) {
    const source = await readRepoFile(path);
    assert.doesNotMatch(
      source,
      /(?:p|profile)\.created_at\s+AT TIME ZONE|COALESCE\(p\.created_at|certificate_cohort_for_registration\(\s*COALESCE\(/,
      `${path} must not classify cohorts from profiles.created_at`,
    );
  }
});

test("rollout verification checks cohorts against internships.created_at, not profiles.created_at", async () => {
  const verify = await readRepoFile("supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql");

  assert.doesNotMatch(verify, /p\.created_at\s+AT TIME ZONE/);
  assert.doesNotMatch(verify, /JOIN public\.profiles p ON p\.id = i\.student_id/);
  assert.match(
    verify,
    /\(i\.created_at AT TIME ZONE 'Asia\/Kolkata'\) < TIMESTAMP '2027-01-01 00:00:00'/,
  );
  assert.match(
    verify,
    /\(i\.created_at AT TIME ZONE 'Asia\/Kolkata'\) >= TIMESTAMP '2028-01-01 00:00:00'/,
  );
});

/* -------------------------------------------------------------------------- */
/* Production/preview environment separation and canonical origin             */
/* -------------------------------------------------------------------------- */

test("Cashfree config fails closed when deployment environment and credential mode disagree", () => {
  const base = {
    CASHFREE_APP_ID: "app-id",
    CASHFREE_SECRET_KEY: "super-secret-key",
  };
  const isEnvError = (error) => {
    assert.ok(error instanceof CashfreeConfigError);
    assert.deepEqual(error.missing, ["CASHFREE_ENV"]);
    assert.ok(!error.message.includes("super-secret-key"));
    return true;
  };

  assert.equal(
    loadCashfreeConfig({
      ...base,
      CASHFREE_ENV: "production",
      VERCEL_ENV: "production",
    }).mode,
    "production",
  );
  assert.equal(
    loadCashfreeConfig({
      ...base,
      CASHFREE_ENV: "sandbox",
      VERCEL_ENV: "preview",
    }).mode,
    "sandbox",
  );

  assert.throws(
    () =>
      loadCashfreeConfig({
        ...base,
        CASHFREE_ENV: "sandbox",
        VERCEL_ENV: "production",
      }),
    isEnvError,
  );
  assert.throws(
    () =>
      loadCashfreeConfig({
        ...base,
        CASHFREE_ENV: "production",
        VERCEL_ENV: "preview",
      }),
    isEnvError,
  );
});

test("canonical production site URL is the www origin used for payment callbacks", async () => {
  const source = await readRepoFile("src/lib/site-url.ts");
  assert.match(source, /export const PRODUCTION_SITE_URL = "https:\/\/www\.yrnovatech\.in";/);
});
