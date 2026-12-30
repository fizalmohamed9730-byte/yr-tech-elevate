/**
 * January 2027 certificate-payment transition control.
 *
 * Keep this false until the complete certificate payment gate is deployed,
 * verified in an isolated staging project, and approved for production. The
 * database safeguard trigger is the authoritative enforcement; this flag keeps
 * the UI and server payment functions fail-closed until that release is ready.
 *
 * The value is intentionally typed as boolean rather than the literal false so
 * the gated code paths remain type-checkable and reviewable before launch.
 */
export const CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED: boolean = false;

export const CERTIFICATE_PAYMENT_UNAVAILABLE_CODE = "PAYMENTS_NOT_AVAILABLE";

export const CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE =
  "Certificate release for 2027 registrations is temporarily paused while payment verification is being finalized. Registration, internship tasks, and any certificate already issued are unaffected. Please check back later.";

export const CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE =
  "Certificate payments are not available yet. Keep your coupon code and apply it when certificate release opens.";

/**
 * Uniform fail-closed response while the 2027 payment release is disabled.
 * No payment RPC, order row, entitlement change, or Cashfree request is made.
 */
export function certificatePaymentReleaseUnavailable(options?: { couponDeferred?: boolean }) {
  return {
    ok: false as const,
    error_code: CERTIFICATE_PAYMENT_UNAVAILABLE_CODE,
    error: options?.couponDeferred
      ? CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE
      : CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE,
    retryable: true,
  };
}
