export type PublicThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const PUBLIC_THEME_STORAGE_KEY = "yr-public-theme";
export const PUBLIC_THEME_CHANGE_EVENT = "yr-public-theme-change";
export const LEGACY_THEME_STORAGE_KEY = "theme";

const PUBLIC_EXACT_PATHS = new Set([
  "/",
  "/about",
  "/services",
  "/internship",
  "/projects",
  "/resources",
  "/faq",
  "/careers",
  "/contact",
  "/privacy-policy",
  "/terms-and-conditions",
  "/terms",
  "/refund-policy",
  "/verify",
]);

/**
 * Public marketing routes that use the redesigned public theme.
 * Authenticated areas (dashboard, profile, admin, internships) and the
 * registration/auth screens keep their existing theme behaviour.
 */
export function isPublicSitePath(pathname: string): boolean {
  const path = pathname.split("?")[0].split("#")[0];
  if (PUBLIC_EXACT_PATHS.has(path)) return true;
  return path.startsWith("/resources/");
}

export function normalizePublicThemeMode(value: string | null | undefined): PublicThemeMode | null {
  if (value === "light" || value === "dark" || value === "system") return value;
  return null;
}

/**
 * First-time public visitors default to dark. An explicit selection is stored
 * in localStorage under a public-only key so it can never overwrite the
 * student/admin `theme` preference.
 */
export function readPublicThemeMode(): PublicThemeMode {
  if (typeof window === "undefined") return "dark";
  try {
    return (
      normalizePublicThemeMode(window.localStorage.getItem(PUBLIC_THEME_STORAGE_KEY)) ?? "dark"
    );
  } catch {
    return "dark";
  }
}

export function resolvePublicTheme(mode: PublicThemeMode): ResolvedTheme {
  if (mode === "system") {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return mode;
}

export function applyPublicTheme(mode: PublicThemeMode): {
  mode: PublicThemeMode;
  resolved: ResolvedTheme;
} {
  const resolved = resolvePublicTheme(mode);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    // The public theme never uses the legacy `.dark` class on <html>, so it
    // cannot leak into authenticated dashboards.
    root.classList.remove("dark");
    root.dataset.yrTheme = resolved;
    root.dataset.yrThemeMode = mode;
    root.style.colorScheme = resolved;
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(PUBLIC_THEME_CHANGE_EVENT, { detail: { mode, resolved } }),
    );
  }
  return { mode, resolved };
}

export function setPublicThemeMode(mode: PublicThemeMode): {
  mode: PublicThemeMode;
  resolved: ResolvedTheme;
} {
  try {
    window.localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, mode);
  } catch {
    // Storage can be unavailable in private browsing; the in-memory switch
    // still applies for this page view.
  }
  const root = document.documentElement;
  root.classList.add("yr-theme-transition");
  window.setTimeout(() => root.classList.remove("yr-theme-transition"), 320);
  return applyPublicTheme(mode);
}

export function clearPublicThemeScope() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  delete root.dataset.yrTheme;
  delete root.dataset.yrThemeMode;
  root.style.removeProperty("color-scheme");
  root.classList.remove("yr-theme-transition");
}

/**
 * Replicates the original root theme script for authenticated/app routes
 * without touching localStorage keys or admin's own `admin-theme` state.
 */
export function syncLegacyAppTheme() {
  if (typeof window === "undefined") return;
  try {
    const stored = window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
    const isDark = stored
      ? stored === "dark"
      : window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("dark", isDark);
  } catch {
    // Ignore storage access errors and leave the existing class state intact.
  }
}
