import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE,
  CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED,
  CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE,
  CERTIFICATE_PAYMENT_UNAVAILABLE_CODE,
  certificatePaymentReleaseUnavailable,
} from "../src/lib/certificate-payment-release.ts";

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

function stripSqlComments(source) {
  return source
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");
}

/* -------------------------------------------------------------------------- */
/* Release flag and fail-closed response                                      */
/* -------------------------------------------------------------------------- */

test("2027 payment release is disabled and helpers fail closed without claiming payment is available", () => {
  assert.equal(CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED, false);

  const paused = certificatePaymentReleaseUnavailable();
  assert.deepEqual(paused, {
    ok: false,
    error_code: CERTIFICATE_PAYMENT_UNAVAILABLE_CODE,
    error: CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE,
    retryable: true,
  });

  const deferred = certificatePaymentReleaseUnavailable({ couponDeferred: true });
  assert.deepEqual(deferred, {
    ok: false,
    error_code: CERTIFICATE_PAYMENT_UNAVAILABLE_CODE,
    error: CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE,
    retryable: true,
  });

  for (const message of [
    CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE,
    CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE,
  ]) {
    assert.doesNotMatch(message, /₹|\b99\b|\bQR\b|Cashfree|pay now|available now/i);
    assert.match(message, /not available|paused|finalized|later|opens/i);
  }
});

/* -------------------------------------------------------------------------- */
/* Database safeguard migration                                               */
/* -------------------------------------------------------------------------- */

test("safeguard migration installs a table-boundary guard that preserves pre-2027 and 2028+ free issuance", async () => {
  const source = await readRepoFile(
    "supabase/migrations/20261230000100_safeguard_2027_certificate_issuance.sql",
  );
  const sqlOnly = stripSqlComments(source);

  assert.match(
    sqlOnly,
    /t\.tgname = 'protect_internship_registration_timestamp'[\s\S]*?RAISE EXCEPTION\s*'Apply 20261230000000_protect_internship_registration_timestamp\.sql before the 2027 certificate safeguard'/,
  );
  assert.match(
    sqlOnly,
    /CREATE OR REPLACE FUNCTION public\.safeguard_2027_certificate_issuance\(\)/,
  );
  assert.match(sqlOnly, /SECURITY DEFINER/);
  assert.match(sqlOnly, /SET search_path = public/);
  assert.match(sqlOnly, /BEFORE INSERT OR UPDATE ON public\.internships/);
  assert.match(
    sqlOnly,
    /FOR EACH ROW EXECUTE FUNCTION public\.safeguard_2027_certificate_issuance\(\)/,
  );
  assert.match(
    sqlOnly,
    /REVOKE ALL ON FUNCTION public\.safeguard_2027_certificate_issuance\(\)\s+FROM PUBLIC, anon, authenticated;/,
  );

  // Free cohorts keep the original workflow; only the 2027 calendar year
  // (Asia/Kolkata) is guarded.
  assert.match(
    sqlOnly,
    /IF \(v_registered_at AT TIME ZONE 'Asia\/Kolkata'\) < TIMESTAMP '2027-01-01 00:00:00'\s+OR \(v_registered_at AT TIME ZONE 'Asia\/Kolkata'\) >= TIMESTAMP '2028-01-01 00:00:00' THEN\s+RETURN NEW;/,
  );

  // No cohort fallback to profiles, no inferred timestamp, no existing rows
  // rewritten, and no payment schema/feature enabled by this migration.
  assert.doesNotMatch(sqlOnly, /\bprofiles\b/);
  assert.doesNotMatch(sqlOnly, /COALESCE\(\s*NEW\.created_at/i);
  assert.doesNotMatch(sqlOnly, /^\s*(UPDATE\s+public\.|DELETE\s+FROM|INSERT\s+INTO|TRUNCATE\b)/im);
  assert.doesNotMatch(
    sqlOnly,
    /CREATE TABLE|ALTER TABLE|CREATE TYPE|certificate_payment_orders|certificate_coupons/i,
  );

  // Fails safely at application time when a required column is missing,
  // instead of installing a trigger that throws during student registration.
  assert.match(
    sqlOnly,
    /SELECT string_agg\(c\.col, ', ' ORDER BY c\.col\)[\s\S]*?'id',\s*'created_at',\s*'certificate_code',\s*'certificate_issued_at',\s*'certificate_released_by',\s*'certificate_released_at'[\s\S]*?IF v_missing IS NOT NULL THEN\s+RAISE EXCEPTION\s+'Cannot install 2027 certificate safeguard: public\.internships is missing required column\(s\): %/,
  );

  // Production compatibility: optional legacy/future columns are read via
  // jsonb and never referenced statically, so a missing certificate_status or
  // revocation column cannot abort registration/UPDATE statements at runtime.
  assert.match(sqlOnly, /v_new := to_jsonb\(NEW\);/);
  assert.match(sqlOnly, /v_old := to_jsonb\(OLD\);/);
  assert.doesNotMatch(sqlOnly, /\b(?:NEW|OLD)\.certificate_status\b/);
  assert.doesNotMatch(sqlOnly, /\b(?:NEW|OLD)\.certificate_revoked(?:_at|_by)?\b/);
  assert.doesNotMatch(sqlOnly, /\b(?:NEW|OLD)\.certificate_revoke_reason\b/);
  assert.doesNotMatch(sqlOnly, /\bADD\s+COLUMN\b[^;]*certificate_status/i);
});

test("safeguard fails closed on missing/ambiguous timestamps and defers to the full payment gate only when deployed", async () => {
  const source = await readRepoFile(
    "supabase/migrations/20261230000100_safeguard_2027_certificate_issuance.sql",
  );
  const sqlOnly = stripSqlComments(source);
  const fn = sliceBetween(
    sqlOnly,
    "CREATE OR REPLACE FUNCTION public.safeguard_2027_certificate_issuance()",
    "REVOKE ALL ON FUNCTION public.safeguard_2027_certificate_issuance()",
  );

  // Original registration timestamp is read from the row (NEW on insert,
  // OLD on update) and any mutation is rejected as defense in depth. The
  // comparison uses the jsonb row snapshots so no optional column is required.
  assert.match(fn, /v_registered_at := NEW\.created_at;/);
  assert.match(fn, /v_registered_at := OLD\.created_at;/);
  assert.match(
    fn,
    /IF v_new->'created_at' IS DISTINCT FROM v_old->'created_at' THEN\s+RAISE EXCEPTION 'internship registration timestamp is immutable'\s+USING ERRCODE = 'check_violation';/,
  );
  assert.match(fn, /IF v_registered_at IS NULL OR NOT isfinite\(v_registered_at\) THEN\s+RAISE EXCEPTION\s+'CERTIFICATE_COHORT_UNAVAILABLE:/);

  // Browser clients cannot forge certificate fields on insert or mutate them
  // into an activation on update; admins and service-role/database writes
  // still run through the cohort/payment check.
  assert.match(
    fn,
    /IF auth\.role\(\) IN \('authenticated', 'anon'\)\s+AND NOT public\.has_role\(auth\.uid\(\), 'admin'\) THEN\s+RAISE EXCEPTION 'Only admins can issue certificates'\s+USING ERRCODE = 'insufficient_privilege';/,
  );

  // 2027 without the complete gate fails closed; with the gate deployed only
  // a settled entitlement authorizes issuance, otherwise a recoverable fee
  // error is raised.
  assert.match(
    fn,
    /v_gate_exists :=\s+to_regprocedure\('public\.certificate_entitlement_is_issuance_ready\(uuid\)'\) IS NOT NULL;/,
  );
  assert.match(
    fn,
    /EXECUTE 'SELECT public\.certificate_entitlement_is_issuance_ready\(\$1\)'\s+INTO v_issuance_ready\s+USING NEW\.id;/,
  );
  assert.match(fn, /IF COALESCE\(v_issuance_ready, false\) THEN\s+RETURN NEW;/);
  assert.match(fn, /'CERTIFICATE_FEE_NOT_SETTLED:/);
  assert.match(fn, /'CERTIFICATE_2027_PAYMENT_NOT_READY:/);

  const freeReturn = fn.indexOf(">= TIMESTAMP '2028-01-01 00:00:00'");
  const gateCheck = fn.indexOf("v_gate_exists :=");
  const feeError = fn.indexOf("CERTIFICATE_FEE_NOT_SETTLED:");
  const notReadyError = fn.indexOf("CERTIFICATE_2027_PAYMENT_NOT_READY:");
  assert.ok(freeReturn < gateCheck, "free cohorts must return before the 2027 gate check");
  assert.ok(gateCheck < feeError && feeError < notReadyError);
});

test("safeguard activation detection guards all legacy certificate fields without requiring certificate_status", async () => {
  const source = await readRepoFile(
    "supabase/migrations/20261230000100_safeguard_2027_certificate_issuance.sql",
  );
  const sqlOnly = stripSqlComments(source);
  const fn = sliceBetween(
    sqlOnly,
    "CREATE OR REPLACE FUNCTION public.safeguard_2027_certificate_issuance()",
    "REVOKE ALL ON FUNCTION public.safeguard_2027_certificate_issuance()",
  );

  // INSERT: any certificate identity/release field (or optional issued status)
  // supplied on a fresh row is treated as issuance.
  for (const column of [
    "certificate_code",
    "certificate_issued_at",
    "certificate_released_by",
    "certificate_released_at",
  ]) {
    assert.match(
      fn,
      new RegExp(`v_new->>'${column}' IS NOT NULL`),
      `INSERT activation must inspect ${column} through jsonb`,
    );
    assert.match(
      fn,
      new RegExp(
        `v_new->>'${column}' IS NOT NULL\\s+AND v_new->'${column}' IS DISTINCT FROM v_old->'${column}'`,
      ),
      `UPDATE activation must detect newly populated ${column} through jsonb`,
    );
  }
  assert.match(fn, /COALESCE\(v_new->>'certificate_status' = 'issued', false\)/);

  // Optional status transitions are consulted only when the column exists.
  assert.match(
    fn,
    /IF \(v_new \? 'certificate_status'\) THEN\s+IF COALESCE\(v_new->>'certificate_status' = 'issued', false\)\s+AND \(v_old->>'certificate_status'\) IS DISTINCT FROM 'issued' THEN/,
  );

  // The 20261226090400 backfill flips none -> issued while preserving an
  // already-existing non-null code, so it must not be treated as a new issue.
  assert.match(
    fn,
    /COALESCE\(v_old->>'certificate_status' = 'none', false\)\s+AND v_new->>'certificate_code' IS NOT NULL\s+AND v_old->>'certificate_code' IS NOT NULL\s+AND v_new->'certificate_code' IS NOT DISTINCT FROM v_old->'certificate_code'/,
  );

  const futureMigration = await readRepoFile(
    "supabase/migrations/20261226090400_certificate_issuance_gate_and_security_hardening.sql",
  );
  assert.match(
    futureMigration,
    /UPDATE public\.internships\s+SET certificate_status = 'issued'\s+WHERE certificate_code IS NOT NULL AND certificate_status = 'none';/,
  );
});

test("safeguard rollback drops only the guard and modifies no rows", async () => {
  const rollback = stripSqlComments(
    await readRepoFile(
      "supabase/rollback/20261230000100_safeguard_2027_certificate_issuance_rollback.sql",
    ),
  );

  assert.match(
    rollback,
    /DROP TRIGGER IF EXISTS safeguard_2027_certificate_issuance ON public\.internships;/,
  );
  assert.match(
    rollback,
    /DROP FUNCTION IF EXISTS public\.safeguard_2027_certificate_issuance\(\);/,
  );
  assert.match(rollback, /BEGIN;[\s\S]*COMMIT;/);
  assert.doesNotMatch(
    rollback,
    /^\s*(UPDATE|DELETE|INSERT|TRUNCATE|ALTER|CREATE)\b/im,
    "rollback must never rewrite data or other schema objects",
  );
});

/* -------------------------------------------------------------------------- */
/* UI and server fail-closed release gating                                   */
/* -------------------------------------------------------------------------- */

test("payment panel itself renders only a paused notice while release is disabled", async () => {
  const panel = await readRepoFile("src/components/certificate/CertificatePaymentPanel.tsx");
  const wrapper = sliceBetween(
    panel,
    "export function CertificatePaymentPanel(",
    "function CertificatePaymentPanelActive(",
  );

  assert.match(wrapper, /if \(!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED\) \{/);
  assert.match(wrapper, /role="status"/);
  assert.match(wrapper, /CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE/);
  assert.match(wrapper, /return <CertificatePaymentPanelActive \{\.\.\.props\} \/>;/);

  // The paused branch returns before the active component (and all hooks and
  // server functions live only in that child), so no payment API is invoked.
  const pausedBranch = sliceBetween(
    wrapper,
    "if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED) {",
    "return <CertificatePaymentPanelActive",
  );
  assert.doesNotMatch(
    pausedBranch,
    /getMyCertificatePaymentState|applyCertificateCoupon|createCertificatePaymentOrder|reconcileCertificatePayment|openCashfreeCheckout|useEffect|useState/,
  );
  assert.doesNotMatch(pausedBranch, /₹|\b99\b|Cashfree|\bQR\b|checkout|pay now|fee due/i);

  // The active component retaining payment UI is reachable only after the
  // release flag check above.
  assert.match(panel, /function CertificatePaymentPanelActive\(/);
  assert.match(panel, /getMyCertificatePaymentState\(/);
  assert.match(panel, /createCertificatePaymentOrder\(/);
});

test("all payment server functions fail closed before any RPC, order row, or Cashfree config", async () => {
  const source = await readRepoFile("src/routes/-certificate-payments.serverfn.ts");

  assert.match(
    source,
    /import\s*\{[\s\S]*?CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED[\s\S]*?\}\s*from\s*"@\/lib\/certificate-payment-release"/,
  );

  const handlers = [
    ["getMyCertificatePaymentState", "export const applyCertificateCoupon"],
    ["applyCertificateCoupon", "export const createCertificatePaymentOrder"],
    ["createCertificatePaymentOrder", "const reconcilePaymentSchema"],
    ["reconcileCertificatePayment", "const completeRegistrationSchema"],
  ];

  for (const [name, endMarker] of handlers) {
    const handler = sliceBetween(source, `export const ${name}`, endMarker);
    const cohortGuard = handler.indexOf("loadTrustedCertificateCohort(context, data.internshipId)");
    const releaseGuard = handler.indexOf("if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED)");
    const rpcIndex = handler.search(/\.rpc\(\s*"/);

    assert.ok(cohortGuard >= 0, `${name} must keep its trusted cohort guard`);
    assert.ok(releaseGuard > cohortGuard, `${name} must check the release flag after cohort`);
    assert.ok(rpcIndex > releaseGuard, `${name} must fail closed before any RPC call`);

    const cashfreeIndex = handler.indexOf("loadCashfreeConfig");
    if (cashfreeIndex >= 0) {
      assert.ok(cashfreeIndex > releaseGuard, `${name} must fail closed before Cashfree config`);
    }
  }

  const applyHandler = sliceBetween(
    source,
    "export const applyCertificateCoupon",
    "export const createCertificatePaymentOrder",
  );
  assert.match(
    applyHandler,
    /if \(!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED\) \{\s*return certificatePaymentReleaseUnavailable\(\{ couponDeferred: true \}\);\s*\}/,
  );

  const createHandler = sliceBetween(
    source,
    "export const createCertificatePaymentOrder",
    "const reconcilePaymentSchema",
  );
  assert.match(
    createHandler,
    /if \(!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED\) \{\s*return certificatePaymentReleaseUnavailable\(\);\s*\}/,
  );
});

test("registration completion skips 2027 payment RPCs while release is disabled but still completes signup", async () => {
  const source = await readRepoFile("src/routes/-certificate-payments.serverfn.ts");
  const handler = sliceBetween(source, "export const completeStudentRegistration");

  const mayUseIndex = handler.indexOf("if (mayUseCertificatePayments)");
  const releaseIndex = handler.indexOf(
    "if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED)",
    mayUseIndex,
  );
  const stateIndex = handler.indexOf('"get_my_certificate_payment_state"');
  const couponIndex = handler.indexOf('"apply_certificate_coupon"');

  assert.ok(mayUseIndex >= 0, "2027 payment branch must remain cohort-gated");
  assert.ok(releaseIndex > mayUseIndex, "2027 payment branch must check the release flag");
  assert.ok(stateIndex > releaseIndex, "state RPC must only be reachable when release is enabled");
  assert.ok(couponIndex > releaseIndex, "coupon RPC must only be reachable when release is enabled");

  const disabledBranch = sliceBetween(
    handler,
    "if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED)",
    "} else {",
  );
  assert.match(
    disabledBranch,
    /coupon = certificatePaymentReleaseUnavailable\(\{ couponDeferred: true \}\);/,
  );
  assert.doesNotMatch(disabledBranch, /\.rpc\(/);

  // Free cohorts and signup completion are unaffected.
  const freeBranchStart = handler.indexOf("} else if (couponCode) {");
  assert.ok(freeBranchStart > couponIndex);
  const freeBranch = handler.slice(freeBranchStart);
  assert.doesNotMatch(freeBranch, /\.rpc\(/);
  assert.match(freeBranch, /error_code: "PAYMENT_NOT_APPLICABLE"/);

  // Registration still inserts/loads the internship with created_at; no
  // certificate fields are written during signup.
  assert.match(handler, /\.from\("internships"\)\s*\.insert\(/);
  assert.match(handler, /\.select\("id, created_at"\)/);
});
