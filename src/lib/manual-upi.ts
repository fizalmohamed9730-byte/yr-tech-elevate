/**
 * Shared constants for the temporary 2027 manual UPI certificate-payment flow.
 *
 * The fee is always server-controlled in paise. Browser code may display these
 * constants but must never be trusted to supply an amount.
 */
export const MANUAL_UPI_AMOUNT_PAISE = 9900;
export const MANUAL_UPI_CURRENCY = "INR";
export const MANUAL_UPI_QR_BUCKET = "manual-upi-qr";
export const MANUAL_UPI_EVIDENCE_BUCKET = "manual-upi-evidence";
export const MANUAL_UPI_QR_URL_TTL_SECONDS = 120;
export const MANUAL_UPI_EVIDENCE_URL_TTL_SECONDS = 300;
export const MANUAL_UPI_MAX_QR_BYTES = 2 * 1024 * 1024;
export const MANUAL_UPI_MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;

export const MANUAL_UPI_ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type ManualUpiImageMimeType = (typeof MANUAL_UPI_ALLOWED_IMAGE_TYPES)[number];

export const MANUAL_UPI_UTR_PATTERN = /^[A-Z0-9][A-Z0-9-]{5,63}$/;

export function normalizeManualUpiUtr(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/\s+/g, "").trim().toUpperCase();
  return MANUAL_UPI_UTR_PATTERN.test(normalized) ? normalized : null;
}

export function isAllowedManualUpiImageType(value: unknown): value is ManualUpiImageMimeType {
  return (
    typeof value === "string" &&
    (MANUAL_UPI_ALLOWED_IMAGE_TYPES as readonly string[]).includes(value)
  );
}

export const MANUAL_UPI_QR_UNAVAILABLE_MESSAGE =
  "The official company payment QR has not been configured yet. Please check back later.";

export const MANUAL_UPI_SUBMISSION_NOT_PROOF_MESSAGE =
  "Submitting a transaction reference and screenshot is not proof of payment. Your certificate unlocks only after an admin verifies the actual credit in the company account.";

export const MANUAL_UPI_VERIFY_RECIPIENT_MESSAGE =
  "Before paying, verify the UPI recipient shown in your payment app is the official company account.";

export interface ManualUpiSubmissionPersistResult {
  ok?: boolean;
  error_code?: string;
  error?: string;
  [key: string]: unknown;
}

/**
 * Execute the database submission RPC for a freshly uploaded evidence object.
 * If the RPC returns an error, returns `{ ok: false }`, or throws, remove ONLY
 * this freshly uploaded path so failed attempts never leave orphaned objects.
 * Cleanup failures are swallowed safely so they never mask the primary error
 * or leak internal storage details. On success (`ok === true`), never remove.
 */
export async function executeManualUpiSubmissionWithCleanup(input: {
  uploadedPath: string;
  submitRpc: () => Promise<{
    data: ManualUpiSubmissionPersistResult | null;
    error: unknown;
  }>;
  removeUploadedObject: (path: string) => Promise<void>;
  onRpcError?: (error: unknown) => void;
  onCleanupError?: (error: unknown) => void;
}): Promise<ManualUpiSubmissionPersistResult> {
  const safeCleanup = async () => {
    try {
      await input.removeUploadedObject(input.uploadedPath);
    } catch (cleanupError) {
      input.onCleanupError?.(cleanupError);
    }
  };

  let data: ManualUpiSubmissionPersistResult | null;
  let error: unknown;
  try {
    const res = await input.submitRpc();
    data = res.data;
    error = res.error;
  } catch (thrown) {
    input.onRpcError?.(thrown);
    await safeCleanup();
    return {
      ok: false,
      error_code: "SUBMISSION_FAILED",
      error: "We could not save your payment submission right now. Please try again.",
    };
  }

  if (error) {
    input.onRpcError?.(error);
    await safeCleanup();
    return {
      ok: false,
      error_code: "SUBMISSION_FAILED",
      error: "We could not save your payment submission right now. Please try again.",
    };
  }

  if (!data?.ok) {
    await safeCleanup();
    return (
      data ?? {
        ok: false,
        error_code: "SUBMISSION_FAILED",
        error: "We could not save your payment submission right now. Please try again.",
      }
    );
  }

  return data;
}
