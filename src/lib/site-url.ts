/**
 * Canonical public URLs for YR NOVATECH.
 *
 * Password-recovery emails must always point at the production domain, even
 * when the request is made from a preview deployment, `www.`, or a local dev
 * server. Otherwise Supabase rejects the `redirect_to` (it is not in the
 * project's Redirect URLs allowlist) and silently falls back to the project's
 * Site URL, which is how students ended up on `http://localhost:3000`.
 *
 * `VITE_SITE_URL` can override the base (e.g. for a staging project) but it
 * must be an absolute https URL that is registered in Supabase.
 */
export const PRODUCTION_SITE_URL = "https://www.yrnovatech.in";

function configuredSiteUrl(): string | null {
  let raw: string | undefined;

  try {
    raw = import.meta.env?.VITE_SITE_URL as string | undefined;
  } catch {
    raw = undefined;
  }

  if (!raw && typeof process !== "undefined") {
    raw = process.env?.VITE_SITE_URL;
  }

  const trimmed = raw?.trim();
  if (!trimmed) return null;

  // Only accept absolute http(s) URLs; a relative value would produce a link
  // that Supabase cannot validate.
  if (!/^https?:\/\//i.test(trimmed)) return null;

  return trimmed.replace(/\/+$/, "");
}

export function getCanonicalSiteUrl(): string {
  return configuredSiteUrl() ?? PRODUCTION_SITE_URL;
}

export function getResetPasswordUrl(): string {
  return `${getCanonicalSiteUrl()}/reset-password`;
}
