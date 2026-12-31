import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  MANUAL_UPI_AMOUNT_PAISE,
  MANUAL_UPI_CURRENCY,
  MANUAL_UPI_EVIDENCE_BUCKET,
  MANUAL_UPI_QR_BUCKET,
  MANUAL_UPI_QR_UNAVAILABLE_MESSAGE,
  MANUAL_UPI_QR_URL_TTL_SECONDS,
  MANUAL_UPI_SUBMISSION_NOT_PROOF_MESSAGE,
  executeManualUpiSubmissionWithCleanup,
  isAllowedManualUpiImageType,
  normalizeManualUpiUtr,
} from "../src/lib/manual-upi.ts";
import {
  MANUAL_UPI_PAYMENT_RELEASE_ENABLED,
  isManualUpiServerReleaseEnabled,
  isManualUpiUiVisible,
  manualUpiPaymentUnavailable,
} from "../src/lib/manual-upi-release.ts";
import {
  resolveCertificateCohort,
  resolveInternshipCertificateCohort,
} from "../src/lib/certificate-cohort.ts";

const repoFile = (relativePath) => new URL(`../${relativePath}`, import.meta.url);
const read = (relativePath) => readFile(repoFile(relativePath), "utf8");

test("1-3. 2026 students are strictly isolated from manual UPI QR and keep free workflow", () => {
  const pre2027 = resolveInternshipCertificateCohort({
    created_at: "2026-12-31T18:29:59.999Z", // 2026-12-31 23:59:59.999 IST
  });
  assert.equal(pre2027.ok, true);
  assert.equal(pre2027.cohort, "legacy");

  const start2027 = resolveInternshipCertificateCohort({
    created_at: "2026-12-31T18:30:00.000Z", // 2027-01-01 00:00:00.000 IST
  });
  assert.equal(start2027.ok, true);
  assert.equal(start2027.cohort, "2027");

  const end2027 = resolveInternshipCertificateCohort({
    created_at: "2027-12-31T18:29:59.999Z", // 2027-12-31 23:59:59.999 IST
  });
  assert.equal(end2027.ok, true);
  assert.equal(end2027.cohort, "2027");

  const post2027 = resolveInternshipCertificateCohort({
    created_at: "2027-12-31T18:30:00.000Z", // 2028-01-01 00:00:00.000 IST
  });
  assert.equal(post2027.ok, true);
  assert.equal(post2027.cohort, "2028");

  const invalid = resolveCertificateCohort(null);
  assert.equal(invalid.ok, false);
});

test("1-2. Dashboard mounts ManualUpiPaymentPanel only for verified 2027 cohort and staging-only release gates fail closed in production", async () => {
  const dashboard = await read("src/routes/_authenticated/dashboard.tsx");
  assert.equal(dashboard.startsWith("\uFEFF"), false, "dashboard.tsx must not have UTF-8 BOM");
  assert.doesNotMatch(dashboard, /â€|âœ/);
  assert.match(
    dashboard,
    /const showManualUpiPayment =\s*certificateCohort\.ok &&\s*certificateCohort\.cohort === "2027" &&\s*isManualUpiUiVisible\(\);/,
  );
  assert.match(dashboard, /\{showManualUpiPayment && \(\s*<ManualUpiPaymentPanel/);
  assert.equal(MANUAL_UPI_PAYMENT_RELEASE_ENABLED, false);
  assert.equal(isManualUpiUiVisible({}), false);
  assert.equal(isManualUpiUiVisible({ VITE_MANUAL_UPI_PAYMENT_RELEASE_ENABLED: "true" }), true);
  assert.equal(
    isManualUpiUiVisible({
      VITE_MANUAL_UPI_PAYMENT_RELEASE_ENABLED: "true",
      VITE_VERCEL_ENV: "production",
    }),
    false,
  );
  assert.equal(isManualUpiServerReleaseEnabled({}), false);
  assert.equal(
    isManualUpiServerReleaseEnabled({ MANUAL_UPI_SERVER_RELEASE_ENABLED: "true" }),
    false,
  );
  assert.equal(
    isManualUpiServerReleaseEnabled({
      VERCEL_ENV: "production",
      MANUAL_UPI_SERVER_RELEASE_ENABLED: "true",
    }),
    false,
  );
  assert.equal(
    isManualUpiServerReleaseEnabled({
      VERCEL_ENV: "preview",
      VITE_MANUAL_UPI_PAYMENT_RELEASE_ENABLED: "true",
    }),
    false,
  );
  assert.equal(
    isManualUpiServerReleaseEnabled({
      VERCEL_ENV: "preview",
      MANUAL_UPI_SERVER_RELEASE_ENABLED: "true",
    }),
    true,
  );
  assert.equal(manualUpiPaymentUnavailable().ok, false);
});

test("4-8. Server functions enforce cohort, release flag, auth, task locking, and private QR signing", async () => {
  const serverFn = await read("src/routes/-manual-upi.serverfn.ts");
  assert.match(serverFn, /requireSupabaseAuth/);
  assert.match(serverFn, /loadTrustedManualUpiCohort/);
  assert.match(serverFn, /MANUAL_UPI_QR_BUCKET/);
  assert.match(serverFn, /MANUAL_UPI_EVIDENCE_BUCKET/);
  assert.match(serverFn, /createSignedUrl/);
  assert.match(serverFn, /state\.eligible_for_qr !== true/);
  assert.match(serverFn, /state\.can_submit !== true/);
  assert.match(serverFn, /isAdminContext/);
  assert.equal(MANUAL_UPI_QR_URL_TTL_SECONDS, 120);
  assert.equal(MANUAL_UPI_QR_BUCKET, "manual-upi-qr");
  assert.equal(MANUAL_UPI_EVIDENCE_BUCKET, "manual-upi-evidence");
  assert.match(MANUAL_UPI_QR_UNAVAILABLE_MESSAGE, /not been configured/i);
  assert.match(MANUAL_UPI_SUBMISSION_NOT_PROOF_MESSAGE, /not proof of payment/i);
});

test("9-14. Constants and SQL enforce exact ₹99, UTR uniqueness, private storage, non-self-approval, and audit immutability", async () => {
  assert.equal(MANUAL_UPI_AMOUNT_PAISE, 9900);
  assert.equal(MANUAL_UPI_CURRENCY, "INR");

  assert.equal(normalizeManualUpiUtr(" 1234 5678 9012 "), "123456789012");
  assert.equal(normalizeManualUpiUtr("utr-abc-123"), "UTR-ABC-123");
  assert.equal(normalizeManualUpiUtr("ab"), null);
  assert.equal(normalizeManualUpiUtr("bad/utr!"), null);

  assert.equal(isAllowedManualUpiImageType("image/png"), true);
  assert.equal(isAllowedManualUpiImageType("image/jpeg"), true);
  assert.equal(isAllowedManualUpiImageType("image/webp"), true);
  assert.equal(isAllowedManualUpiImageType("image/svg+xml"), false);

  const sql = await read("supabase/migrations/20261231090000_manual_upi_certificate_payments.sql");
  // Exact ₹99 INR
  assert.match(sql, /amount_paise\s+integer NOT NULL DEFAULT 9900 CHECK \(amount_paise = 9900\)/);
  assert.match(sql, /currency\s+text NOT NULL DEFAULT 'INR' CHECK \(currency = 'INR'\)/);
  // Private buckets
  assert.match(sql, /'manual-upi-qr',\s*'manual-upi-qr',\s*false,/);
  assert.match(sql, /'manual-upi-evidence',\s*'manual-upi-evidence',\s*false,/);
  // Default-deny RLS
  assert.match(sql, /ALTER TABLE public\.manual_upi_payment_settings ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /ALTER TABLE public\.manual_upi_payments ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /ALTER TABLE public\.manual_upi_payment_audit ENABLE ROW LEVEL SECURITY;/);
  // Unique UTR & immutable audit
  assert.match(sql, /CONSTRAINT manual_upi_payments_utr_unique UNIQUE \(utr_reference\)/);
  assert.match(sql, /Manual UPI payment audit history is immutable/);
  assert.match(sql, /Reviewed manual UPI payments are final and immutable/);
  // No self-approval & required rejection reason
  assert.match(sql, /SELF_APPROVAL_NOT_ALLOWED/);
  assert.match(sql, /REJECTION_REASON_REQUIRED/);
  // Approval requires tasks approved + 2027 cohort + exact ₹99
  assert.match(sql, /TASKS_NOT_APPROVED/);
  assert.match(sql, /COHORT_OR_AMOUNT_MISMATCH/);
  assert.match(sql, /settlement_source = 'manual_upi_payment'/);
  // No invented UPI ID / recipient / bank details in migration
  assert.doesNotMatch(sql, /@ok|@ybl|@ibl|@paytm|IFSC/i);
});

test("15-19. Coupon preservation, reissue safety, QR verification, and zero Cashfree calls in manual UPI path", async () => {
  const serverFn = await read("src/routes/-manual-upi.serverfn.ts");
  const panel = await read("src/components/certificate/ManualUpiPaymentPanel.tsx");
  const adminPanel = await read("src/components/admin/AdminManualUpiPayments.tsx");
  const adminRoute = await read("src/routes/_authenticated/admin.tsx");

  // Coupon RPC reused safely
  assert.match(serverFn, /apply_certificate_coupon/);
  // No Cashfree order/webhook/SDK calls in manual UPI code path
  assert.doesNotMatch(serverFn, /cashfree/i);
  assert.doesNotMatch(panel, /createCertificatePaymentOrder|openCashfreeCheckout|cashfree/i);
  assert.doesNotMatch(adminPanel, /createCertificatePaymentOrder|openCashfreeCheckout|cashfree/i);
  // No invented UPI IDs
  assert.doesNotMatch(panel, /@ok|@ybl|@ibl|@paytm|IFSC/i);
  assert.doesNotMatch(adminPanel, /@ok|@ybl|@ibl|@paytm|IFSC/i);
  // Student 1-7 instructions present
  assert.match(panel, /Scan the official UPI QR\./);
  assert.match(panel, /Verify the recipient name in your UPI application\./);
  assert.match(panel, /Pay exactly \{feeLabel\}\./);
  assert.match(panel, /Enter the UPI transaction reference \/ UTR\./);
  assert.match(panel, /Upload payment confirmation screenshot\./);
  assert.match(panel, /Submit for admin verification\./);
  assert.match(panel, /Wait for confirmation\./);
  // Admin QR upload preserves exact bytes (FileReader, no canvas resizing/cropping)
  assert.match(adminPanel, /readAsDataURL/);
  assert.doesNotMatch(adminPanel, /fileToResizedDataUrl|canvas/i);
  // Admin bank credit confirmation checkbox before approval
  assert.match(adminPanel, /bankCreditConfirmed/);
  // Admin route mounts separate manualUpiPayments section without removing certificatePayments
  assert.match(
    adminRoute,
    /activeSection === "certificatePayments" && <AdminCertificatePayments \/>/,
  );
  assert.match(adminRoute, /activeSection === "manualUpiPayments" && <AdminManualUpiPayments \/>/);
});

test("20. Rollback script exists and protects submitted/approved financial history", async () => {
  const rollback = await read(
    "supabase/rollback/20261231090000_manual_upi_certificate_payments_rollback.sql",
  );
  assert.match(rollback, /manual_upi_payments/);
  assert.match(rollback, /RAISE EXCEPTION/);
});

test("L1. Upload cleanup removes only newly uploaded evidence on RPC error/failure/throw and never on success", async () => {
  const path = "evidence/00000000-0000-4000-8000-000000000001/new-upload.png";

  // 1. Success -> must NOT delete uploaded evidence
  const removedOnSuccess = [];
  const okResult = await executeManualUpiSubmissionWithCleanup({
    uploadedPath: path,
    submitRpc: async () => ({ data: { ok: true, payment_id: "pay-1" }, error: null }),
    removeUploadedObject: async (p) => removedOnSuccess.push(p),
  });
  assert.equal(okResult.ok, true);
  assert.deepEqual(removedOnSuccess, []);

  // 2. Database/transport error -> MUST delete freshly uploaded path only
  const removedOnError = [];
  const errResult = await executeManualUpiSubmissionWithCleanup({
    uploadedPath: path,
    submitRpc: async () => ({ data: null, error: { code: "08006", message: "connection lost" } }),
    removeUploadedObject: async (p) => removedOnError.push(p),
  });
  assert.equal(errResult.ok, false);
  assert.equal(errResult.error_code, "SUBMISSION_FAILED");
  assert.deepEqual(removedOnError, [path]);

  // 3. Business rejection ({ ok: false }) -> MUST delete freshly uploaded path
  const removedOnReject = [];
  const rejectResult = await executeManualUpiSubmissionWithCleanup({
    uploadedPath: path,
    submitRpc: async () => ({
      data: { ok: false, error_code: "DUPLICATE_UTR", error: "Already used." },
      error: null,
    }),
    removeUploadedObject: async (p) => removedOnReject.push(p),
  });
  assert.equal(rejectResult.ok, false);
  assert.equal(rejectResult.error_code, "DUPLICATE_UTR");
  assert.deepEqual(removedOnReject, [path]);

  // 4. Thrown exception -> MUST delete freshly uploaded path and swallow cleanup error safely
  const cleanupErrors = [];
  const thrownResult = await executeManualUpiSubmissionWithCleanup({
    uploadedPath: path,
    submitRpc: async () => {
      throw new Error("socket hang up");
    },
    removeUploadedObject: async () => {
      throw new Error("storage unreachable");
    },
    onCleanupError: (e) => cleanupErrors.push(e),
  });
  assert.equal(thrownResult.ok, false);
  assert.equal(thrownResult.error_code, "SUBMISSION_FAILED");
  assert.equal(cleanupErrors.length, 1);
});

test("Phase 3 fixes: rejection reason visible only when rejected, and RPC enforces bank credit confirmation", async () => {
  const sql = await read("supabase/migrations/20261231090000_manual_upi_certificate_payments.sql");
  const panel = await read("src/components/certificate/ManualUpiPaymentPanel.tsx");
  const adminPanel = await read("src/components/admin/AdminManualUpiPayments.tsx");
  const serverFn = await read("src/routes/-manual-upi.serverfn.ts");
  const rollback = await read(
    "supabase/rollback/20261231090000_manual_upi_certificate_payments_rollback.sql",
  );

  assert.match(
    sql,
    /'review_reason',\s*CASE WHEN v_payment\.status = 'rejected' THEN v_payment\.review_reason ELSE NULL END/,
  );
  assert.match(
    sql,
    /DROP FUNCTION IF EXISTS public\.admin_review_manual_upi_payment\(uuid, text, text\);/,
  );
  assert.match(sql, /p_bank_credit_confirmed boolean DEFAULT false/);
  assert.match(sql, /BANK_CREDIT_CONFIRMATION_REQUIRED/);
  assert.match(rollback, /admin_review_manual_upi_payment\(uuid, text, text, boolean\)/);

  assert.match(panel, /latest\.review_reason/);
  assert.match(adminPanel, /will be visible to the student/i);
  assert.match(
    adminPanel,
    /bankCreditConfirmed:\s*decision === "approve" \? bankCreditConfirmed : false/,
  );
  assert.match(serverFn, /BANK_CREDIT_CONFIRMATION_REQUIRED/);
  assert.match(
    serverFn,
    /p_bank_credit_confirmed:\s*data\.decision === "approve" && data\.bankCreditConfirmed === true/,
  );
});

test("Final-state migration hardening preserves baseline triggers and progress recalc after 20261226090400", async () => {
  const sql = await read("supabase/migrations/20261231090000_manual_upi_certificate_payments.sql");

  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.protect_profile_registration_fields\(\)/);
  assert.match(sql, /Students cannot modify role/);
  assert.match(sql, /Students cannot modify must_change_password/);

  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.protect_certificate_fields\(\)/);
  assert.match(sql, /pg_trigger_depth\(\) > 1/);
  assert.match(sql, /current_setting\('yrn\.internal_progress_recalc', true\) = '1'/);
  assert.match(sql, /Students cannot modify certificate_cohort/);
  assert.match(sql, /Students cannot modify offer_letter_code/);

  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.recalc_internship_progress\(\)/);
  assert.match(sql, /set_config\('yrn\.internal_progress_recalc', '1', true\)/);

  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.protect_submission_review_fields\(\)/);
  assert.match(sql, /Students cannot modify feedback/);
  assert.match(sql, /Students cannot modify reviewed_by/);
});
