import { supabase } from "@/integrations/supabase/client";
import { getResetPasswordUrl } from "@/lib/site-url";

/**
 * Generic copy used for every reset request. It is intentionally identical for
 * existing, unconfirmed and non-existent addresses so the form cannot be used
 * to enumerate accounts.
 */
export const RESET_REQUEST_MESSAGE =
  "If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.";

export type ResetRequestResult = {
  /** False only for transport/rate-limit problems, never for "email unknown". */
  ok: boolean;
  message: string;
};

/**
 * Requests a recovery email. The redirect target is the canonical production
 * `/reset-password` URL, never the current origin.
 */
export async function requestPasswordReset(rawEmail: string): Promise<ResetRequestResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) {
    return { ok: false, message: "Enter your email address first." };
  }

  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: getResetPasswordUrl(),
    });

    if (error) {
      const status = Number(error.status ?? 0);
      const code = String(error.code ?? "");

      if (status === 429 || /rate|too_many/i.test(code)) {
        return {
          ok: false,
          message: "Too many reset requests. Please wait a few minutes and try again.",
        };
      }

      if (status >= 500) {
        return {
          ok: false,
          message: "The password reset service is temporarily unavailable. Please try again shortly.",
        };
      }

      // Do not reveal whether the address exists (or is confirmed).
      console.warn("[password-reset] request was not accepted:", code || status || "unknown");
      return { ok: true, message: RESET_REQUEST_MESSAGE };
    }

    return { ok: true, message: RESET_REQUEST_MESSAGE };
  } catch (err: any) {
    console.error("[password-reset] request failed:", err?.name ?? "network_error");
    return {
      ok: false,
      message: "Unable to reach the server. Check your connection and try again.",
    };
  }
}

/** Recovery errors Supabase can put in the URL fragment or query string. */
export type RecoveryErrorKind = "otp_expired" | "access_denied" | "invalid_token" | "missing_session";

/**
 * Reads auth parameters from both the query string and the URL fragment.
 * Supabase implicit-flow links put tokens in the fragment; GoTrue error
 * redirects put `error` / `error_code` / `error_description` there too.
 *
 * Never returns or logs token values from this function — callers only look at
 * the non-secret `error*` / `type` keys.
 */
export function readAuthUrlParams(): URLSearchParams {
  const merged = new URLSearchParams();
  if (typeof window === "undefined") return merged;

  try {
    const search = new URLSearchParams(window.location.search);
    search.forEach((value, key) => merged.set(key, value));
  } catch {
    /* malformed query string */
  }

  try {
    const hash = window.location.hash.replace(/^#/, "");
    if (hash) {
      const hashParams = new URLSearchParams(hash);
      hashParams.forEach((value, key) => {
        if (!merged.has(key)) merged.set(key, value);
      });
    }
  } catch {
    /* malformed fragment */
  }

  return merged;
}

/** Merges param sets, keeping the first value seen for each key. */
export function mergeAuthParams(...sources: URLSearchParams[]): URLSearchParams {
  const merged = new URLSearchParams();
  for (const source of sources) {
    source.forEach((value, key) => {
      if (!merged.has(key)) merged.set(key, value);
    });
  }
  return merged;
}

/**
 * Maps Supabase's recovery redirect parameters onto a small set of UI states.
 * Returns null when the URL carries no auth error.
 */
export function classifyRecoveryError(params: URLSearchParams): RecoveryErrorKind | null {
  const code = (params.get("error_code") ?? "").toLowerCase();
  const error = (params.get("error") ?? "").toLowerCase();
  const description = (params.get("error_description") ?? "").toLowerCase();

  const haystack = `${code} ${error} ${description}`.trim();
  if (!haystack) return null;

  // GoTrue uses otp_expired for both expiry and already-consumed links.
  if (
    haystack.includes("otp_expired") ||
    haystack.includes("expired") ||
    haystack.includes("already been used") ||
    haystack.includes("already used")
  ) {
    return "otp_expired";
  }

  if (haystack.includes("access_denied")) return "access_denied";

  if (
    haystack.includes("invalid") ||
    haystack.includes("validation_failed") ||
    haystack.includes("token")
  ) {
    return "invalid_token";
  }

  return "invalid_token";
}

export function recoveryErrorMessage(kind: RecoveryErrorKind): string {
  switch (kind) {
    case "otp_expired":
      return "This reset link has expired or has already been used. Reset links work once and only for a short time, so request a fresh one below.";
    case "access_denied":
      return "This reset link is no longer valid. It may have been replaced by a newer reset email. Request a fresh link below.";
    case "missing_session":
      return "We could not find an active recovery session for this browser. Open the link from the most recent reset email, or request a new one below.";
    case "invalid_token":
    default:
      return "This reset link could not be verified. It may be incomplete or from an older email. Request a fresh link below.";
  }
}
