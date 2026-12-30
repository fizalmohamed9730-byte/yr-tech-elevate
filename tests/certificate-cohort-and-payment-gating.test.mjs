import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  CERTIFICATE_COHORT_UNAVAILABLE_CODE,
  CERTIFICATE_COHORT_UNAVAILABLE_MESSAGE,
  deriveCertificateCohort,
  requiresCertificatePayment,
  resolveCertificateCohort,
  resolveInternshipCertificateCohort,
} from "../src/lib/certificate-cohort.ts";
import {
  isRetryableRegistrationError,
  registrationCouponNotice,
} from "../src/lib/registration-completion.ts";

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
/* Cohort boundaries (Asia/Kolkata)                                           */
/* -------------------------------------------------------------------------- */

test("certificate cohort treats pre-2027 and post-2027 registrations as free", () => {
  // 2026-12-31 23:59:59.999 IST is one millisecond before the paid cohort.
  assert.equal(deriveCertificateCohort("2026-12-31T18:29:59.999Z"), "legacy");
  assert.equal(deriveCertificateCohort("2026-12-31T23:59:59.999+05:30"), "legacy");
  assert.equal(requiresCertificatePayment("2026-12-31T18:29:59.999Z"), false);

  // 2027-01-01 00:00:00.000 IST starts the paid cohort.
  assert.equal(deriveCertificateCohort("2026-12-31T18:30:00.000Z"), "2027");
  assert.equal(deriveCertificateCohort("2027-01-01T00:00:00+05:30"), "2027");
  assert.equal(requiresCertificatePayment("2027-01-01T00:00:00+05:30"), true);

  // 2027-12-31 23:59:59.999 IST is the last millisecond of the paid cohort.
  assert.equal(deriveCertificateCohort("2027-12-31T18:29:59.999Z"), "2027");
  assert.equal(deriveCertificateCohort("2027-12-31T23:59:59.999+05:30"), "2027");

  // 2028-01-01 00:00:00.000 IST is the distinct free 2028 cohort.
  assert.equal(deriveCertificateCohort("2027-12-31T18:30:00.000Z"), "2028");
  assert.equal(deriveCertificateCohort("2028-01-01T00:00:00+05:30"), "2028");
  assert.equal(deriveCertificateCohort("2028-06-15T12:00:00Z"), "2028");
  assert.equal(requiresCertificatePayment("2028-06-15T12:00:00Z"), false);
});

test("missing, malformed or timezone-less internship registration dates return a recoverable eligibility error", () => {
  for (const value of [
    undefined,
    null,
    "",
    "not-a-date",
    123456789,
    new Date("2027-06-01T00:00:00Z"),
    // Timezone-less input could be reinterpreted in the browser's local zone.
    "2027-06-01T12:00:00",
    "2027-06-01",
    // Calendar-invalid dates must not silently roll over into 2027.
    "2027-02-30T00:00:00Z",
    "2027-13-01T00:00:00Z",
    "2027-06-01T25:00:00Z",
    "2027-06-01T12:00:00+99:00",
  ]) {
    const result = resolveCertificateCohort(value);
    assert.equal(result.ok, false, `expected unavailable for ${String(value)}`);
    assert.equal(result.errorCode, CERTIFICATE_COHORT_UNAVAILABLE_CODE);
    assert.equal(result.error, CERTIFICATE_COHORT_UNAVAILABLE_MESSAGE);
    assert.equal(deriveCertificateCohort(value), null);
    assert.equal(requiresCertificatePayment(value), false);
  }

  const missingRow = resolveInternshipCertificateCohort(null);
  assert.equal(missingRow.ok, false);
  assert.equal(missingRow.errorCode, CERTIFICATE_COHORT_UNAVAILABLE_CODE);
});

test("internship.created_at is authoritative even when profile creation year differs", () => {
  // 2026 registered intern whose profile row was created in 2027 -> free legacy.
  const internRegistered2026 = {
    id: "internship-2026",
    created_at: "2026-12-31T18:29:59.999Z",
    profile: { created_at: "2027-06-01T00:00:00.000Z" },
    profile_created_at: "2027-06-01T00:00:00.000Z",
  };
  const cohort2026 = resolveInternshipCertificateCohort(internRegistered2026);
  assert.equal(cohort2026.ok, true);
  assert.equal(cohort2026.cohort, "legacy");
  assert.equal(requiresCertificatePayment(internRegistered2026.created_at), false);

  // 2027 registered intern whose profile row predates the internship -> paid 2027.
  const internRegistered2027 = {
    id: "internship-2027",
    created_at: "2026-12-31T18:30:00.000Z",
    profile: { created_at: "2026-01-01T00:00:00.000Z" },
    profile_created_at: "2026-01-01T00:00:00.000Z",
  };
  const cohort2027 = resolveInternshipCertificateCohort(internRegistered2027);
  assert.equal(cohort2027.ok, true);
  assert.equal(cohort2027.cohort, "2027");
  assert.equal(requiresCertificatePayment(internRegistered2027.created_at), true);

  // 2028 registered intern with an old profile is free, never paid.
  const internRegistered2028 = {
    id: "internship-2028",
    created_at: "2028-01-01T00:00:00+05:30",
    profile: { created_at: "2026-01-01T00:00:00.000Z" },
  };
  const cohort2028 = resolveInternshipCertificateCohort(internRegistered2028);
  assert.equal(cohort2028.ok, true);
  assert.equal(cohort2028.cohort, "2028");
  assert.equal(requiresCertificatePayment(internRegistered2028.created_at), false);
});

/* -------------------------------------------------------------------------- */
/* Dashboard legacy gating                                                    */
/* -------------------------------------------------------------------------- */

test("dashboard derives the cohort only from internships.created_at and only mounts the payment panel for verified 2027", async () => {
  const dashboard = await readRepoFile("src/routes/_authenticated/dashboard.tsx");

  assert.match(
    dashboard,
    /import\s*\{[^}]*resolveInternshipCertificateCohort[^}]*\}\s*from\s*"@\/lib\/certificate-cohort"/,
  );

  const profileSelect = dashboard.match(/\.from\("profiles"\)\s*\.select\("([^"]*)"\)/);
  assert.ok(profileSelect, "dashboard must select its profile fields explicitly");
  assert.doesNotMatch(
    profileSelect[1],
    /\bcreated_at\b/,
    "profiles.created_at must not be loaded as a cohort input",
  );

  assert.match(dashboard, /\.from\("internships"\)\s*\.select\("[^"]*\bcreated_at\b[^"]*"\)/);
  assert.match(
    dashboard,
    /const certificateCohort = resolveInternshipCertificateCohort\(\s*internship,?\s*\);/,
  );
  assert.match(
    dashboard,
    /const showCertificatePayment =\s*certificateCohort\.ok &&\s*certificateCohort\.cohort === "2027" &&\s*CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED;/,
  );
  assert.match(
    dashboard,
    /const certificatePaymentPaused =\s*certificateCohort\.ok &&\s*certificateCohort\.cohort === "2027" &&\s*!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED;/,
  );
  assert.match(
    dashboard,
    /const certificateEligibilityError = internship && !certificateCohort\.ok\s*\? certificateCohort\.error\s*: null;/,
  );
  assert.doesNotMatch(
    dashboard,
    /profile\?*\.created_at/,
    "the dashboard must never use profiles.created_at for cohort or eligibility",
  );

  const panelMounts = dashboard.match(/<CertificatePaymentPanel\b/g) ?? [];
  assert.equal(panelMounts.length, 1, "dashboard must mount the payment panel exactly once");
  assert.match(
    dashboard,
    /\{showCertificatePayment && \(\s*<CertificatePaymentPanel[\s\S]*?\/>\s*\)\}/,
    "the only payment panel mount must be gated by the verified 2027 cohort flag",
  );

  // The cohort flag gates only the payment panel; certificates and the original
  // free task-completion messages remain available unchanged.
  const showFlagUses = dashboard.match(/showCertificatePayment/g) ?? [];
  assert.equal(showFlagUses.length, 2, "showCertificatePayment must only control the panel mount");

  // While the verified payment release is disabled, the panel is not mounted
  // for 2027; a neutral paused notice is shown instead. No fake payment
  // availability, fee amount, checkout, or QR is rendered for paused 2027.
  assert.match(dashboard, /CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE/);
  assert.match(
    dashboard,
    /\{certificatePaymentPaused && \(\s*<div\s+role="status"[\s\S]*?CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE[\s\S]*?\)\}/,
  );
  const pausedNotice = dashboard.slice(
    dashboard.indexOf("{certificatePaymentPaused &&"),
    dashboard.indexOf("certificateEligibilityError &&"),
  );
  assert.ok(pausedNotice.length > 0);
  assert.doesNotMatch(pausedNotice, /Pay\b|₹|Cashfree|checkout|QR|CertificatePaymentPanel/i);

  // Eligibility failures are visible and retryable; never an infinite loader.
  assert.match(dashboard, /role="alert"/);
  assert.match(dashboard, /certificateEligibilityError &&/);
  assert.match(dashboard, /onClick=\{retryLoad\}/);
  assert.match(dashboard, /Try again/);
  assert.doesNotMatch(dashboard, /Loading certificate fee details/);

  // Existing 2026 certificate rendering/download and original task messages.
  assert.match(dashboard, /Certificate ID Code/);
  assert.match(dashboard, /certificateCode: internship\.certificate_code/);
  assert.match(dashboard, /Download Official Certificate PDF/);
  assert.match(
    dashboard,
    /You have \{remainingCount\} remaining tasks to get approved by the evaluation team\. Once all required tasks are approved, your certificate will become eligible\./,
  );
  assert.match(
    dashboard,
    /All required deliverables are approved\. Your certificate is queued for digital signature and release by the Administrator\./,
  );
});

/* -------------------------------------------------------------------------- */
/* Server-side defense-in-depth guards                                        */
/* -------------------------------------------------------------------------- */

test("every payment server function verifies the caller's internship.created_at before RPCs or Cashfree", async () => {
  const source = await readRepoFile("src/routes/-certificate-payments.serverfn.ts");

  assert.match(
    source,
    /import\s*\{[\s\S]*?resolveCertificateCohort[\s\S]*?\}\s*from\s*"@\/lib\/certificate-cohort"/,
  );
  assert.match(source, /async function loadTrustedCertificateCohort/);
  assert.match(source, /error_code: "COHORT_UNAVAILABLE"/);
  assert.match(source, /error_code: "PAYMENT_NOT_APPLICABLE"/);

  const cohortHelper = sliceBetween(
    source,
    "async function loadTrustedCertificateCohort",
    "function cohortUnavailableResult",
  );
  assert.match(cohortHelper, /\.from\("internships"\)/);
  assert.match(cohortHelper, /\.select\("created_at"\)/);
  assert.match(cohortHelper, /\.eq\("id", internshipId\)/);
  assert.match(cohortHelper, /\.eq\("student_id", context\.userId\)/);
  assert.match(cohortHelper, /resolveCertificateCohort\(/);
  assert.doesNotMatch(cohortHelper, /profiles/);

  const guardedRpcHandlers = [
    ["getMyCertificatePaymentState", "applyCertificateCoupon"],
    ["applyCertificateCoupon", "createCertificatePaymentOrder"],
    ["reconcileCertificatePayment", "const completeRegistrationSchema"],
  ];
  for (const [startMarker, endMarker] of guardedRpcHandlers) {
    const handler = sliceBetween(source, `export const ${startMarker}`, endMarker);
    const guardIndex = handler.indexOf("loadTrustedCertificateCohort(context, data.internshipId)");
    assert.ok(guardIndex >= 0, `${startMarker} must check the trusted internship cohort`);
    assert.match(handler, /if \(!cohort\.ok\) return cohortUnavailableResult\(\);/);
    assert.match(handler, /if \(!cohort\.paid2027\) return paymentNotApplicableResult\(\);/);
    const rpcMatch = handler.search(/\.rpc\(\s*"/);
    assert.ok(rpcMatch >= 0, `${startMarker} should call its RPC after the guard`);
    assert.ok(guardIndex < rpcMatch, `${startMarker} must guard before any RPC call`);
  }

  const orderHandler = sliceBetween(
    source,
    "export const createCertificatePaymentOrder",
    "const reconcilePaymentSchema",
  );
  const orderGuardIndex = orderHandler.indexOf(
    "loadTrustedCertificateCohort(context, data.internshipId)",
  );
  assert.ok(orderGuardIndex >= 0);
  assert.match(orderHandler, /if \(!cohort\.ok\) return cohortUnavailableResult\(\);/);
  assert.match(orderHandler, /if \(!cohort\.paid2027\) return paymentNotApplicableResult\(\);/);
  const configIndex = orderHandler.search(/loadCashfreeConfig\s*\(\s*process\.env\s*\)/);
  const prepareIndex = orderHandler.indexOf('"prepare_certificate_payment_order"');
  assert.ok(
    orderGuardIndex < configIndex,
    "legacy check must run before Cashfree config is loaded",
  );
  assert.ok(orderGuardIndex < prepareIndex, "legacy check must run before preparing a local order");
});

test("registration completion derives cohort from internships.created_at and skips all payment RPCs for free cohorts", async () => {
  const source = await readRepoFile("src/routes/-certificate-payments.serverfn.ts");
  const handler = sliceBetween(source, "export const completeStudentRegistration");

  const profileSelect = handler.match(/\.from\("profiles"\)\s*\.select\("([^"]*)"\)/);
  assert.ok(profileSelect);
  assert.doesNotMatch(profileSelect[1], /\bcreated_at\b/);
  assert.doesNotMatch(handler, /profile\.created_at/);

  assert.match(handler, /\.from\("internships"\)\s*\.select\("id, created_at"\)/);
  assert.match(
    handler,
    /\.from\("internships"\)\s*\.insert\([\s\S]*?\)\s*\.select\("id, created_at"\)/,
  );
  assert.match(handler, /internshipRegisteredAt = \(existing as any\)\.created_at;/);
  assert.match(handler, /internshipRegisteredAt = \(created as any\)\.created_at;/);
  assert.match(
    handler,
    /const registrationCohort = resolveCertificateCohort\(internshipRegisteredAt\);/,
  );
  assert.match(
    handler,
    /if \(!registrationCohort\.ok\) \{\s*return cohortUnavailableResult\(\);\s*\}/,
  );
  assert.match(handler, /const mayUseCertificatePayments = registrationCohort\.cohort === "2027";/);

  const guardIndex = handler.indexOf("if (mayUseCertificatePayments)");
  assert.ok(guardIndex >= 0, "registration payment RPCs must be gated by the 2027 cohort");
  const stateIndex = handler.indexOf('"get_my_certificate_payment_state"');
  const couponIndex = handler.indexOf('"apply_certificate_coupon"');
  assert.ok(stateIndex > guardIndex, "state RPC must live inside the 2027-only branch");
  assert.ok(couponIndex > guardIndex, "coupon RPC must live inside the 2027-only branch");

  // The free-cohort branch must not contain any payment RPC call.
  const freeBranchStart = handler.indexOf("} else if (couponCode) {");
  assert.ok(freeBranchStart > couponIndex);
  const freeBranch = handler.slice(freeBranchStart);
  assert.doesNotMatch(freeBranch, /\.rpc\(/);
  assert.match(freeBranch, /error_code: "PAYMENT_NOT_APPLICABLE"/);
});

test("free-cohort coupon notices stay neutral instead of showing a failed-coupon error", () => {
  assert.equal(
    registrationCouponNotice("SAVE100", {
      ok: false,
      error_code: "PAYMENT_NOT_APPLICABLE",
      error: "No certificate fee or coupon applies to your registration cohort.",
    }),
    null,
  );
  assert.deepEqual(registrationCouponNotice("BADCODE", { ok: false }), {
    kind: "error",
    message: "Coupon could not be applied.",
  });
});

test("registration completion keeps a pending intent when the cohort timestamp is unavailable", () => {
  assert.equal(
    isRetryableRegistrationError({
      ok: false,
      error_code: "COHORT_UNAVAILABLE",
      error: "We could not verify your internship registration date.",
    }),
    true,
  );
});

/* -------------------------------------------------------------------------- */
/* Eligibility loading is bounded and retryable                               */
/* -------------------------------------------------------------------------- */

test("payment panel turns a hanging eligibility request into a retryable error instead of infinite loading", async () => {
  const panel = await readRepoFile("src/components/certificate/CertificatePaymentPanel.tsx");

  assert.match(panel, /const PAYMENT_STATE_TIMEOUT_MS = 15_000;/);
  assert.match(panel, /function withPaymentTimeout<T>/);
  assert.match(panel, /await withPaymentTimeout\(\s*getMyCertificatePaymentState\(/);
  assert.match(panel, /Loading certificate fee details/);
  assert.match(panel, /Try again/);
  assert.match(panel, /onClick=\{\(\) => void loadState\(\)\}/);
});

/* -------------------------------------------------------------------------- */
/* Standalone timestamp protection (Release A; not applied to production)     */
/* -------------------------------------------------------------------------- */

test("standalone migration freezes internships.created_at independently of payment migrations", async () => {
  const source = await readRepoFile(
    "supabase/migrations/20261230000000_protect_internship_registration_timestamp.sql",
  );
  const sqlOnly = source
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");

  assert.match(
    sqlOnly,
    /CREATE OR REPLACE FUNCTION public\.protect_internship_registration_timestamp\(\)/,
  );
  assert.match(sqlOnly, /BEFORE INSERT OR UPDATE ON public\.internships/);
  assert.match(sqlOnly, /NEW\.created_at := now\(\);/);
  assert.match(sqlOnly, /IF NEW\.created_at IS DISTINCT FROM OLD\.created_at THEN/);
  assert.match(sqlOnly, /RAISE EXCEPTION 'internship registration timestamp is immutable'/);
  assert.match(sqlOnly, /EXECUTE FUNCTION public\.protect_internship_registration_timestamp\(\)/);

  // Independent from the six unapplied payment/pricing migrations: no payment
  // tables, no certificate columns, no profile timestamp fallback.
  assert.doesNotMatch(
    sqlOnly,
    /profiles|certificate_cohort|certificate_entitlement|certificate_payment|CREATE TABLE|ALTER TABLE/i,
  );

  // Applying the migration does not rewrite existing rows or student data.
  assert.doesNotMatch(sqlOnly, /UPDATE\s+public\.internships/i);
  assert.doesNotMatch(sqlOnly, /DELETE\s+FROM|INSERT\s+INTO|TRUNCATE\b/i);
  assert.match(source, /VERIFICATION \(run read-only after applying/);
  assert.match(source, /ROLLBACK \(explicit owner approval only/);

  const rollbackPath =
    "supabase/rollback/20261230000000_protect_internship_registration_timestamp_rollback.sql";
  const rollback = await readRepoFile(rollbackPath);
  const rollbackSqlOnly = rollback
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");
  assert.match(
    rollbackSqlOnly,
    /DROP TRIGGER IF EXISTS protect_internship_registration_timestamp ON public\.internships;/,
  );
  assert.match(
    rollbackSqlOnly,
    /DROP FUNCTION IF EXISTS public\.protect_internship_registration_timestamp\(\);/,
  );
  assert.doesNotMatch(rollbackSqlOnly, /UPDATE\b|DELETE\b|INSERT\b|TRUNCATE\b/i);
});
