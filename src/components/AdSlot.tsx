import { useEffect, useRef } from "react";
import { useRouterState } from "@tanstack/react-router";
import { ADSENSE_CLIENT, isAdBlockedPath } from "@/lib/ads";

const ADSENSE_LOADER_URL = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;

let adsenseLoaderPromise: Promise<void> | null = null;

function loadAdSenseScript(): Promise<void> {
  if (adsenseLoaderPromise) return adsenseLoaderPromise;

  adsenseLoaderPromise = new Promise<void>((resolve, reject) => {
    const existingScript = Array.from(document.scripts).find(
      (candidate) => candidate.src === ADSENSE_LOADER_URL,
    );
    const script = existingScript ?? document.createElement("script");

    const cleanup = () => {
      script.removeEventListener("load", handleLoad);
      script.removeEventListener("error", handleError);
    };

    const handleLoad = () => {
      cleanup();
      resolve();
    };

    const handleError = () => {
      cleanup();
      console.warn("[AdSense] The advertisement loader script failed to load.");
      reject(new Error("AdSense loader failed to load."));
    };

    script.addEventListener("load", handleLoad, { once: true });
    script.addEventListener("error", handleError, { once: true });

    if (!existingScript) {
      script.async = true;
      script.src = ADSENSE_LOADER_URL;
      script.crossOrigin = "anonymous";
      document.head.appendChild(script);
    }
  });

  return adsenseLoaderPromise;
}

interface AdSlotProps {
  /** AdSense slot ID. When empty the component renders nothing at all. */
  slot: string;
  /** Optional class for spacing around the unit. */
  className?: string;
}

/**
 * Manual AdSense unit. Renders only on public routes: private paths
 * (dashboard, admin, auth, payment, certificates, profile) are blocked even
 * if this component is imported into one of them by mistake.
 */
export function AdSlot({ slot, className = "" }: AdSlotProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const initializedSlot = useRef<string | null>(null);

  const blocked = isAdBlockedPath(pathname);
  const enabled = Boolean(slot) && !blocked;

  useEffect(() => {
    if (!enabled) {
      initializedSlot.current = null;
      return;
    }

    let cancelled = false;

    loadAdSenseScript().then(
      () => {
        if (cancelled || initializedSlot.current === slot) return;

        try {
          const w = window as unknown as { adsbygoogle?: unknown[] };
          w.adsbygoogle = w.adsbygoogle || [];
          w.adsbygoogle.push({});
          initializedSlot.current = slot;
        } catch {
          // AdSense may reject a unit when inventory is unavailable.
        }
      },
      () => {
        // The loader records the failure. Keep the existing layout unchanged.
      },
    );

    return () => {
      cancelled = true;
    };
  }, [enabled, slot]);

  if (!enabled) return null;

  return (
    <div className={`mx-auto w-full max-w-5xl min-h-[90px] ${className}`}>
      <ins
        className="adsbygoogle block"
        style={{ display: "block" }}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={slot}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </div>
  );
}
