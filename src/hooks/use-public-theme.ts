import { useCallback, useEffect, useState } from "react";
import {
  PUBLIC_THEME_CHANGE_EVENT,
  PUBLIC_THEME_STORAGE_KEY,
  applyPublicTheme,
  readPublicThemeMode,
  resolvePublicTheme,
  setPublicThemeMode,
  type PublicThemeMode,
  type ResolvedTheme,
} from "@/lib/theme";

type ThemeState = {
  mode: PublicThemeMode;
  resolved: ResolvedTheme;
};

const DEFAULT_STATE: ThemeState = { mode: "dark", resolved: "dark" };

/**
 * Public-site theme state. Reads/writes the dedicated `yr-public-theme` key
 * and keeps every ThemeSwitcher instance (desktop + mobile) in sync.
 */
export function usePublicTheme() {
  const [state, setState] = useState<ThemeState>(DEFAULT_STATE);

  useEffect(() => {
    const initialMode = readPublicThemeMode();
    setState({ mode: initialMode, resolved: resolvePublicTheme(initialMode) });

    const onThemeChange = (event: Event) => {
      const detail = (event as CustomEvent<Partial<ThemeState>>).detail;
      if (detail?.mode && detail?.resolved) {
        setState({ mode: detail.mode, resolved: detail.resolved });
        return;
      }
      const mode = readPublicThemeMode();
      setState({ mode, resolved: resolvePublicTheme(mode) });
    };

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = () => {
      if (readPublicThemeMode() === "system") {
        applyPublicTheme("system");
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== PUBLIC_THEME_STORAGE_KEY) return;
      applyPublicTheme(readPublicThemeMode());
    };

    window.addEventListener(PUBLIC_THEME_CHANGE_EVENT, onThemeChange);
    window.addEventListener("storage", onStorage);
    media.addEventListener?.("change", onMediaChange);

    return () => {
      window.removeEventListener(PUBLIC_THEME_CHANGE_EVENT, onThemeChange);
      window.removeEventListener("storage", onStorage);
      media.removeEventListener?.("change", onMediaChange);
    };
  }, []);

  const setMode = useCallback((mode: PublicThemeMode) => {
    setState(setPublicThemeMode(mode));
  }, []);

  return { mode: state.mode, resolved: state.resolved, setMode };
}
