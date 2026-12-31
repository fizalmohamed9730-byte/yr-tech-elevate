/**
 * Release switch for the temporary 2027 manual UPI workflow.
 *
 * Keep false until the manual UPI migration has been applied to an isolated
 * staging project and the student/admin flows have been verified there. The
 * database RPCs remain fail-closed independently of this flag.
 */
export const MANUAL_UPI_PAYMENT_RELEASE_ENABLED: boolean = false;

export const MANUAL_UPI_PAYMENT_UNAVAILABLE_CODE = "MANUAL_UPI_NOT_AVAILABLE";

/**
 * UI-only visibility check for the temporary 2027 manual UPI panel.
 * Browser VITE_* flags never authorize server-side payment operations.
 * Remains false by default and stays disabled in production builds.
 */
export function isManualUpiUiVisible(
  viteEnv?: {
    VITE_MANUAL_UPI_PAYMENT_RELEASE_ENABLED?: string;
    VITE_VERCEL_ENV?: string;
  },
): boolean {
  if (MANUAL_UPI_PAYMENT_RELEASE_ENABLED) return true;
  const env =
    viteEnv ??
    (typeof import.meta !== "undefined"
      ? ((import.meta as { env?: Record<string, string | undefined> }).env ?? {})
      : {});
  if (String(env.VITE_VERCEL_ENV ?? "").trim().toLowerCase() === "production") {
    return false;
  }
  return String(env.VITE_MANUAL_UPI_PAYMENT_RELEASE_ENABLED ?? "").trim().toLowerCase() === "true";
}

/**
 * Authoritative server-side release gate for manual UPI operations.
 * Fails closed unless BOTH:
 *   1. VERCEL_ENV === "preview" (production and unset environments always fail closed)
 *   2. Server-only MANUAL_UPI_SERVER_RELEASE_ENABLED === "true"
 */
export function isManualUpiServerReleaseEnabled(
  env: Record<string, string | undefined> =
    typeof process !== "undefined" && process.env ? process.env : {},
): boolean {
  if (MANUAL_UPI_PAYMENT_RELEASE_ENABLED) return true;
  const vercelEnv = String(env.VERCEL_ENV ?? "").trim().toLowerCase();
  if (vercelEnv !== "preview") {
    return false;
  }
  return String(env.MANUAL_UPI_SERVER_RELEASE_ENABLED ?? "").trim().toLowerCase() === "true";
}

export function manualUpiPaymentUnavailable() {
  return {
    ok: false as const,
    error_code: MANUAL_UPI_PAYMENT_UNAVAILABLE_CODE,
    error:
      "Manual UPI certificate payments are not enabled yet. Registration, internship tasks, and any certificate already issued are unaffected.",
    retryable: true,
  };
}
