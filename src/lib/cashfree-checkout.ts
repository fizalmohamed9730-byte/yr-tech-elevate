import { CASHFREE_CHECKOUT_SCRIPT_URL } from "@/lib/cashfree-constants";

export type CashfreeCheckoutMode = "sandbox" | "production";

interface CashfreeCheckoutInstance {
  checkout(options: {
    paymentSessionId: string;
    redirectTarget: "_self";
  }): Promise<unknown> | unknown;
}

declare global {
  interface Window {
    Cashfree?: (options: { mode: CashfreeCheckoutMode }) => CashfreeCheckoutInstance;
  }
}

let sdkLoadPromise: Promise<void> | null = null;

/**
 * Load Cashfree's hosted checkout SDK only when the student clicks Pay. No new
 * npm dependency and no SDK script on initial page load.
 */
export function loadCashfreeSdk(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Cashfree checkout is only available in the browser."));
  }
  if (typeof window.Cashfree === "function") return Promise.resolve();

  if (!sdkLoadPromise) {
    sdkLoadPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[data-cashfree-sdk="true"]',
      );
      const script = existing ?? document.createElement("script");

      const cleanup = () => {
        script.removeEventListener("load", onLoad);
        script.removeEventListener("error", onError);
      };
      const onLoad = () => {
        cleanup();
        if (typeof window.Cashfree === "function") resolve();
        else reject(new Error("Cashfree checkout SDK did not initialise."));
      };
      const onError = () => {
        cleanup();
        reject(new Error("Could not load the Cashfree checkout SDK."));
      };

      script.addEventListener("load", onLoad);
      script.addEventListener("error", onError);

      if (!existing) {
        script.src = CASHFREE_CHECKOUT_SCRIPT_URL;
        script.async = true;
        script.dataset.cashfreeSdk = "true";
        document.head.appendChild(script);
      }
    }).catch((error) => {
      sdkLoadPromise = null;
      throw error;
    });
  }

  return sdkLoadPromise;
}

/**
 * Open Cashfree's hosted checkout in the current tab. The result is never used
 * as proof of payment; the dashboard reloads entitlement state from the server,
 * and only a signature-verified Cashfree webhook or a server-side reconciliation
 * against Cashfree's genuine order API can settle the fee.
 */
export async function openCashfreeCheckout(
  mode: CashfreeCheckoutMode,
  paymentSessionId: string,
): Promise<void> {
  if (!paymentSessionId) throw new Error("Missing Cashfree payment session.");
  await loadCashfreeSdk();
  if (typeof window.Cashfree !== "function") {
    throw new Error("Cashfree checkout is unavailable.");
  }
  const cashfree = window.Cashfree({ mode });
  await Promise.resolve(
    cashfree.checkout({
      paymentSessionId,
      redirectTarget: "_self",
    }),
  );
}
