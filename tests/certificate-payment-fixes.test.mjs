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
  const prepareIndex = handler.indexOf('"prepare_certificate_payment_order"');

  assert.ok(configIndex >= 0, "order creation must load Cashfree config");
  assert.ok(prepareIndex >= 0, "order creation must call prepare_certificate_payment_order");
  assert.ok(
    configIndex < prepareIndex,
    "loadCashfreeConfig must run before prepare_certificate_payment_order",
  );

  const beforePrepare = handler.slice(configIndex, prepareIndex);
  assert.match(beforePrepare, /PAYMENTS_NOT_CONFIGURED/);
  assert.match(beforePrepare, /return\s*\{/);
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
  assert.match(preflight, /certificate_required_task_count\(text, text\)/);

  const rollback = await readRepoFile(
    "supabase/rollback/20261226_certificate_payments_rollback.sql",
  );
  assert.match(rollback, /Reverts the six 2026-12-26 certificate-payments migrations/);
  assert.match(
    rollback,
    /DROP FUNCTION IF EXISTS public\.certificate_required_task_count\(text, text\)/,
  );
});

test("Registration UI keeps only the neutral Coupon (Optional) input and uses the durable completion helper", async () => {
  const auth = await readRepoFile("src/routes/auth.tsx");
  const apply = await readRepoFile("src/routes/apply.tsx");
  const dashboard = await readRepoFile("src/routes/_authenticated/dashboard.tsx");

  for (const source of [auth, apply]) {
    assert.match(source, /Coupon \(Optional\)/);
    assert.match(source, /registration-completion/);
    assert.match(source, /registrationCouponNotice/);
  }
  assert.match(dashboard, /registration-completion/);
  assert.match(dashboard, /flushPendingRegistrationCompletion/);
});
