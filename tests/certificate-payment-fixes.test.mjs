import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const repoFile = (relativePath) => new URL(`../${relativePath}`, import.meta.url);

async function readRepoFile(relativePath) {
  return readFile(repoFile(relativePath), "utf8");
}

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `missing start marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing end marker after ${startMarker}: ${endMarker}`);
  return source.slice(start, end);
}

test("L1: Cashfree configuration is validated before any local payment order is prepared", async () => {
  const source = await readRepoFile("src/routes/-certificate-payments.serverfn.ts");
  const handler = sliceBetween(
    source,
    "export const createCertificatePaymentOrder",
    "const reconcilePaymentSchema",
  );
  const configIndex = handler.search(/loadCashfreeConfig\s*\(\s*process\.env\s*\)/);
  const originIndex = handler.search(
    /resolveAppOrigin\s*\(\s*getRequest\(\)\s*,\s*process\.env\s*\)/,
  );
  const prepareIndex = handler.indexOf('"prepare_certificate_payment_order"');

  assert.ok(configIndex >= 0, "order creation must load Cashfree config");
  assert.ok(originIndex >= 0, "order creation must resolve the callback origin");
  assert.ok(prepareIndex >= 0, "order creation must call prepare_certificate_payment_order");
  assert.ok(
    configIndex < prepareIndex,
    "loadCashfreeConfig must run before prepare_certificate_payment_order",
  );
  assert.ok(
    originIndex < prepareIndex,
    "resolveAppOrigin must run before prepare_certificate_payment_order",
  );

  const beforePrepare = handler.slice(configIndex, prepareIndex);
  assert.match(beforePrepare, /PAYMENTS_NOT_CONFIGURED/);
  assert.match(beforePrepare, /return\s*\{/);
  assert.match(beforePrepare, /CashfreeConfigError/);
  assert.match(beforePrepare, /resolveAppOrigin\(getRequest\(\), process\.env\)/);
});

test("M1: checkout return reconciliation is server-verified and ledgered with its own event type", async () => {
  const source = await readRepoFile("src/routes/-certificate-payments.serverfn.ts");
  const handler = sliceBetween(
    source,
    "export const reconcileCertificatePayment",
    "const completeRegistrationSchema",
  );

  assert.match(handler, /reconcileCashfreeOrder\s*\(\s*config/);
  assert.match(handler, /p_event_type:\s*"PAYMENT_SUCCESS_RECONCILIATION"/);
  assert.match(handler, /cf:reconcile:\$\{merchantOrderId\}:\$\{reconciled\.cfPaymentId\}/);
  assert.match(handler, /\.eq\("student_id",\s*context\.userId\)/);
  assert.match(handler, /\.eq\("internship_id",\s*data\.internshipId\)/);
  assert.match(handler, /\.eq\("merchant_order_id",\s*data\.merchantOrderId\)/);
  assert.doesNotMatch(handler, /order_status\s*===?\s*["']PAID["']/);
});

test("L7: server function relays task-gate refusals and the panel blocks payment without eligibility", async () => {
  const serverSource = await readRepoFile("src/routes/-certificate-payments.serverfn.ts");
  const handler = sliceBetween(
    serverSource,
    "export const createCertificatePaymentOrder",
    "const reconcilePaymentSchema",
  );
  assert.match(handler, /prep\?\.error_code === "TASKS_INCOMPLETE"/);
  assert.match(handler, /approved_tasks:\s*prep\?\.approved_tasks/);
  assert.match(handler, /required_tasks:\s*prep\?\.required_tasks/);
  assert.match(handler, /remaining_tasks:\s*prep\?\.remaining_tasks/);

  const panel = await readRepoFile("src/components/certificate/CertificatePaymentPanel.tsx");
  assert.match(panel, /state\?\.tasks_complete\s*\|\|\s*state\.payment_allowed\s*!==\s*true/);
  assert.match(panel, /const paymentAllowed = tasksComplete && state\.payment_allowed === true;/);
  assert.match(panel, /disabled=\{paying \|\| applying \|\| !paymentAllowed\}/);
  assert.match(panel, /Complete all required tasks before paying/);
  assert.match(panel, /\{!isSettled && \(/);
});

test("L7: database state exposes task eligibility fields and hides stale checkout sessions", async () => {
  const migration = await readRepoFile(
    "supabase/migrations/20261226090200_certificate_coupon_and_payment_rpcs.sql",
  );
  assert.match(migration, /certificate_required_task_count/);
  assert.match(migration, /'tasks_approved',\s*v_approved/);
  assert.match(migration, /'tasks_required',\s*v_required/);
  assert.match(migration, /'tasks_remaining',\s*GREATEST\(v_required - v_approved,\s*0\)/);
  assert.match(migration, /'tasks_complete',\s*\(v_required > 0 AND v_approved >= v_required\)/);
  assert.match(
    migration,
    /'payment_allowed',\s*\(v_ent\.status = 'payable' AND v_required > 0 AND v_approved >= v_required\)/,
  );
  assert.match(
    migration,
    /IF v_ent\.status = 'payable' AND v_required > 0 AND v_approved >= v_required THEN/,
  );
  assert.match(migration, /'error_code',\s*'TASKS_INCOMPLETE'/);
  assert.match(migration, /v_approved < v_required/);
});

test("L2/L3: admin coupon UI supports optional expiry and renders the Note column from description", async () => {
  const admin = await readRepoFile("src/components/admin/AdminCertificatePayments.tsx");

  assert.match(admin, /expires_at:\s*string \| null/);
  assert.match(admin, /const \[newExpiresAt, setNewExpiresAt\] = useState\(""\)/);
  assert.match(admin, /const \[editExpiresAt, setEditExpiresAt\] = useState\(""\)/);
  assert.match(admin, /let expiresAtIso:\s*string \| null = null/);
  assert.match(admin, /if \(newExpiresAt\) \{/);
  assert.match(admin, /if \(editExpiresAt\) \{/);
  assert.match(admin, /Expires at \(optional\)/);
  assert.match(admin, /Leave expiry blank for a coupon with no expiry/);
  assert.match(
    admin,
    /coupon\.expires_at\s*\?\s*\(\s*formatDateTime\(coupon\.expires_at\)\s*\)\s*:\s*\(\s*"No expiry"\s*\)/,
  );
  assert.match(admin, /p_expires_at:\s*expiresAtIso/);
  assert.match(admin, /\{coupon\.description\?\.trim\(\) \? coupon\.description : "[^"]+"\}/);

  const codeCell = sliceBetween(
    admin,
    '<div className="font-mono text-xs font-semibold text-(--admin-text)">',
    "</td>",
  );
  assert.doesNotMatch(codeCell, /description/);
});

test("L6: stale fresh-database snapshot is marked unsafe and the approved six-migration order is preserved", async () => {
  const snapshot = await readRepoFile("supabase/migrations/APPLY_ALL_FRESH_DATABASE.sql");
  assert.match(snapshot, /WARNING: UNSAFE \/ STALE FOR THE CURRENT CERTIFICATE PAYMENTS ROLLOUT/);
  assert.match(snapshot, /20261226090000 through 20261226090500/);
  assert.match(snapshot, /DO NOT USE THIS FILE/);

  const order = (await readRepoFile("supabase/staging/migration-order.txt"))
    .trim()
    .split(/\r?\n/)
    .filter(Boolean);
  assert.deepEqual(order, [
    "20261226090000_certificate_pricing_and_entitlements.sql",
    "20261226090100_certificate_payment_orders_and_events.sql",
    "20261226090200_certificate_coupon_and_payment_rpcs.sql",
    "20261226090300_certificate_backfill_legacy_entitlements.sql",
    "20261226090400_certificate_issuance_gate_and_security_hardening.sql",
    "20261226090500_public_certificate_verification.sql",
  ]);
});

test("Rollout preflight and rollback stay synchronized with task-gate, optional-expiry and reconciliation changes", async () => {
  const preflight = await readRepoFile("supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql");
  assert.match(preflight, /certificate_coupons_window_check/);
  assert.match(preflight, /coupon_expires_at_optional/);
  assert.match(preflight, /function_body:prepare_requires_task_completion/);
  assert.match(preflight, /function_body:state_json_payment_task_gate/);
  assert.match(preflight, /function_body:record_event_reconciliation_type/);
  assert.match(preflight, /public\.certificate_required_task_count\(text, text\)/);

  // The baseline helper must be expected post-apply, but must never be treated
  // as pre-existing new-only schema drift during preflight.
  const presentNew = sliceBetween(preflight, "present_new AS (", "extra_checks AS (");
  assert.match(presentNew, /public\.verify_certificate\(text\)/);
  assert.doesNotMatch(presentNew, /certificate_required_task_count/);

  // POST_APPLY_GATE must aggregate every individual post-apply check,
  // including the detailed table/function/trigger/RLS/constraint/body/data checks.
  assert.match(preflight, /extra_checks AS \(/);
  assert.match(preflight, /\) AS total_problems/);
  assert.match(preflight, /AS table_problems/);
  assert.match(preflight, /AS function_problems/);
  assert.match(preflight, /AS trigger_problems/);
  assert.match(preflight, /AS financial_table_problems/);
  assert.match(preflight, /AS function_body_problems/);
  assert.match(preflight, /AS schema_definition_problems/);
  assert.match(preflight, /AS post_data_problems/);
  assert.match(preflight, /AS certificate_code_index_problems/);
  const summaryIndex = preflight.indexOf("SELECT '9_GATES_SUMMARY',");
  assert.ok(summaryIndex >= 0, "missing POST_APPLY_GATE summary block");
  const summaryBlock = preflight.slice(summaryIndex);
  assert.match(summaryBlock, /ec\.total_problems > 0/);
  assert.match(summaryBlock, /CROSS JOIN extra_gate ec\s*;/);

  const rollback = await readRepoFile(
    "supabase/rollback/20261226_certificate_payments_rollback.sql",
  );
  assert.match(rollback, /Reverts the six 2026-12-26 certificate-payments migrations/);
  assert.match(rollback, /retaining the baseline certificate_required_task_count\(\) helper/);
  assert.doesNotMatch(
    rollback,
    /DROP FUNCTION IF EXISTS public\.certificate_required_task_count\(text, text\)/,
  );
});

test("Certificate fee cohort retains the 1 January 2027 to 1 January 2028 IST boundary", async () => {
  const pricing = await readRepoFile(
    "supabase/migrations/20261226090000_certificate_pricing_and_entitlements.sql",
  );
  const cohortFn = sliceBetween(
    pricing,
    "CREATE OR REPLACE FUNCTION public.certificate_cohort_for_registration(",
    "REVOKE ALL ON FUNCTION public.certificate_cohort_for_registration",
  );
  assert.match(cohortFn, /AT TIME ZONE 'Asia\/Kolkata'/);
  assert.match(cohortFn, />= TIMESTAMP '2027-01-01 00:00:00'/);
  assert.match(cohortFn, /<  TIMESTAMP '2028-01-01 00:00:00'/);
  assert.match(cohortFn, /THEN '2027'/);
  assert.match(cohortFn, /ELSE 'legacy'/);
  assert.match(pricing, /\('paid_99_v1', 9900, 'INR'/);
  assert.match(pricing, /\('legacy_free_v1', 0, 'INR'/);

  const openEndedBoundaryFiles = [
    "supabase/migrations/20261226090000_certificate_pricing_and_entitlements.sql",
    "supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql",
  ];
  for (const relativePath of openEndedBoundaryFiles) {
    const source = await readRepoFile(relativePath);
    assert.match(source, /Asia\/Kolkata/, `${relativePath} must use IST boundaries`);
    assert.match(source, /2027-01-01/, `${relativePath} must use the 2027-01-01 start`);
    assert.match(source, /2028-01-01/, `${relativePath} must use the 2028-01-01 end`);
  }
  const backfill = await readRepoFile(
    "supabase/migrations/20261226090300_certificate_backfill_legacy_entitlements.sql",
  );
  assert.match(backfill, /Asia\/Kolkata/);
  assert.match(backfill, /2027-01-01/);

  for (const relativePath of [
    ...openEndedBoundaryFiles,
    "supabase/migrations/20261226090100_certificate_payment_orders_and_events.sql",
    "supabase/migrations/20261226090200_certificate_coupon_and_payment_rpcs.sql",
    "supabase/migrations/20261226090300_certificate_backfill_legacy_entitlements.sql",
    "supabase/migrations/20261226090400_certificate_issuance_gate_and_security_hardening.sql",
    "supabase/migrations/20261226090500_public_certificate_verification.sql",
    "supabase/rollback/20261226_certificate_payments_rollback.sql",
  ]) {
    const source = await readRepoFile(relativePath);
    assert.doesNotMatch(
      source,
      /2027-01-31|January 31,? 2027|31 January 2027/,
      `${relativePath} must not introduce a 31 January boundary`,
    );
  }
  for (const relativePath of [
    "src/routes/faq.tsx",
    "src/routes/internship.tsx",
    "src/routes/refund-policy.tsx",
    "src/routes/terms-and-conditions.tsx",
    "src/routes/about.tsx",
    "src/components/certificate/CertificatePaymentPanel.tsx",
    "docs/policy-review/README.md",
  ]) {
    const source = await readRepoFile(relativePath);
    assert.doesNotMatch(
      source,
      /31 January 2027|January 31,? 2027/,
      `${relativePath} must not describe a 31 January 2027 boundary`,
    );
  }
});

test("Public fee copy is truthful and matches owner-approved decisions", async () => {
  const files = [
    "src/components/certificate/CertificatePaymentPanel.tsx",
    "src/routes/faq.tsx",
    "src/routes/internship.tsx",
    "src/routes/terms-and-conditions.tsx",
    "src/routes/refund-policy.tsx",
    "src/routes/about.tsx",
  ];
  const sources = Object.fromEntries(
    await Promise.all(files.map(async (file) => [file, await readRepoFile(file)])),
  );

  for (const [file, source] of Object.entries(sources)) {
    assert.match(source, /1 January 2027/, `${file} must state the cohort start`);
    assert.match(source, /31 December 2027/, `${file} must state the cohort end`);
    if (file === "src/components/certificate/CertificatePaymentPanel.tsx") {
      // The dashboard panel renders the server-authoritative amount, not a hard-coded fee.
      assert.match(source, /formatPaiseAsInr\(state\.list_amount_paise\)/);
    } else {
      assert.match(source, /₹99/, `${file} must state the fee`);
    }
    assert.match(source, /coupon/i, `${file} must mention coupons`);
  }

  // JSX wraps prose across source lines; collapse whitespace before matching
  // phrases so checks stay about copy, not formatting.
  const prose = (file) => sources[file].replace(/\s+/g, " ");

  const refund = prose("src/routes/refund-policy.tsx");
  assert.match(refund, /inclusive of\s+applicable\s+taxes/);
  assert.match(refund, /case-by-case/);
  assert.match(refund, /refund before issuance is not guaranteed/);
  assert.match(refund, /as soon as practicable/);
  assert.match(refund, /do not promise a fixed.{0,60}timeline/i);
  assert.match(refund, /Duplicate payments.*?flagged for manual review/i);
  assert.match(refund, /original payment method/);

  const terms = prose("src/routes/terms-and-conditions.tsx");
  assert.match(terms, /Registration and participation are free/);
  assert.match(terms, /inclusive of\s+applicable\s+taxes/);
  assert.match(terms, /no payment order is created/);
  assert.match(terms, /not be charged again for the same certificate/);

  const faq = prose("src/routes/faq.tsx");
  assert.match(faq, /Registration and internship participation are completely free/);
  assert.match(faq, /inclusive of applicable taxes/);
  assert.match(faq, /valid 100% waiver coupon/);
  assert.match(faq, /no payment order is created/);
  assert.match(faq, /case-by-case/);

  const internship = prose("src/routes/internship.tsx");
  assert.match(internship, /Registration and participation are (?:completely )?free/);
  assert.match(internship, /inclusive of applicable taxes/);
  assert.match(internship, /1 January 2028/);

  const panel = prose("src/components/certificate/CertificatePaymentPanel.tsx");
  assert.match(panel, /valid 100% waiver coupon/);
  assert.match(panel, /no payment order is created/);
  assert.match(panel, /later expires, is disabled/);

  // No stale live promises or unresolved legal/SLA claims.
  for (const [file, source] of Object.entries(sources)) {
    for (const stale of [
      /No fee is\s+collected at any stage/,
      /There is no fee at any stage/,
      /no payments are collected/i,
      /no refunds apply/i,
      /no payment steps/i,
      /free certification process/i,
      /no registration fee, no\s+participation fee and no certificate fee/i,
      /7 business days/i,
      /5[–-]10 business days/i,
      /guaranteed refund/i,
    ]) {
      assert.doesNotMatch(source, stale, `${file} still contains stale/unapproved copy: ${stale}`);
    }
    assert.doesNotMatch(
      source,
      /GST invoice/i,
      `${file} must not publish an unresolved GST invoice promise`,
    );
  }
});

test("Registration UI keeps only the neutral Coupon (Optional) input and uses the durable completion helper", async () => {
  const auth = await readRepoFile("src/routes/auth.tsx");
  const apply = await readRepoFile("src/routes/apply.tsx");
  const dashboard = await readRepoFile("src/routes/_authenticated/dashboard.tsx");

  for (const source of [auth, apply]) {
    assert.match(source, /Coupon \(Optional\)/);
    assert.match(source, /registration-completion/);
    assert.match(source, /registrationCouponNotice/);
    const couponField = sliceBetween(source, "Coupon (Optional)", "</div>");
    assert.doesNotMatch(
      couponField,
      /waiv|fee|₹99|discount/i,
      "registration coupon field must keep neutral text with no fee-waiver explanation",
    );
  }
  assert.match(dashboard, /registration-completion/);
  assert.match(dashboard, /flushPendingRegistrationCompletion/);
});
