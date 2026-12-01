const DEFAULT_ADSENSE_CLIENT = "ca-pub-7591764247912152";

/**
 * AdSense publisher ID (public identifier, never a secret).
 * Override at build time with VITE_ADSENSE_CLIENT; falls back to the
 * existing publisher ID so current behaviour is unchanged when unset.
 */
export const ADSENSE_CLIENT: string =
  (import.meta.env.VITE_ADSENSE_CLIENT as string | undefined)?.trim() ||
  DEFAULT_ADSENSE_CLIENT;

/**
 * Ad unit slot IDs.
 *
 * Every value must be a real slot ID created in the AdSense dashboard for
 * client `ca-pub-7591764247912152`. An empty string means "no slot created
 * yet" and AdSlot renders nothing, so the site never ships an invalid unit.
 *
 * To go live: create the slots in AdSense, paste the IDs here, redeploy.
 */
export const AD_SLOTS = {
  /** Home page, between main content sections. */
  homeInline: "1441965714",
  /** Long-form content pages (services, internship, resources, about). */
  contentInline: "",
  /** FAQ / support pages. */
  faqInline: "",
} as const;

/** Route prefixes where an ad must never render. */
export const AD_BLOCKED_PREFIXES = [
  "/dashboard",
  "/admin",
  "/admin-setup",
  "/login",
  "/register",
  "/auth",
  "/apply",
  "/internships",
  "/profile",
  "/certificate",
] as const;

export function isAdBlockedPath(pathname: string, hash = ""): boolean {
  const path = pathname.split("?")[0].split("#")[0];
  if (path === "/internship" && /^#verify(?:-|$)/.test(hash)) return true;
  if (path === "/") return false;
  return AD_BLOCKED_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}
