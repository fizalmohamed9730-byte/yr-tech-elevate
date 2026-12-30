/* eslint-disable @typescript-eslint/no-explicit-any -- Server function RPC payloads are validated in the database; responses are narrowed before use. */
import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  CreditCard,
  Gift,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPaiseAsInr, type CertificatePaymentState } from "@/lib/certificate-fee";
import {
  CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED,
  CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE,
} from "@/lib/certificate-payment-release";
import { openCashfreeCheckout, type CashfreeCheckoutMode } from "@/lib/cashfree-checkout";
import {
  applyCertificateCoupon,
  createCertificatePaymentOrder,
  getMyCertificatePaymentState,
  reconcileCertificatePayment,
} from "@/routes/-certificate-payments.serverfn";

function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return format(date, "dd MMM yyyy, h:mm a");
}

const PAYMENT_STATE_TIMEOUT_MS = 15_000;

/**
 * Prevent an unreachable/hanging server function from leaving the panel in a
 * permanent loading state. Any timeout becomes a visible, retryable error.
 */
function withPaymentTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("Certificate payment status request timed out")),
        timeoutMs,
      );
    }),
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

interface CertificatePaymentPanelProps {
  internshipId: string;
  certificateIssued?: boolean;
}

/**
 * Fail-closed transition guard. Until the complete payment gate is deployed
 * and approved, 2027 students only see a paused notice: no payment/eligibility
 * RPC is called, no Cashfree checkout is offered, and no QR/payment claim is
 * rendered. Existing certificate downloads remain available outside this panel.
 */
export function CertificatePaymentPanel(props: CertificatePaymentPanelProps) {
  if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED) {
    return (
      <div
        role="status"
        className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs sm:text-sm"
      >
        <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{CERTIFICATE_2027_PAYMENT_RELEASE_PAUSED_MESSAGE}</span>
        </div>
      </div>
    );
  }
  return <CertificatePaymentPanelActive {...props} />;
}

/**
 * Student-facing certificate fee / waiver panel.
 *
 * All financial facts (fee, waiver, settlement status, payment readiness) come
 * from the server-side entitlement RPC. The browser never submits an amount,
 * student id or status. The Cashfree return URL is only a hint to trigger a
 * server-side reconciliation against Cashfree's genuine GET /orders API plus a
 * state refresh; the return URL itself is never treated as proof of payment.
 */
function CertificatePaymentPanelActive({
  internshipId,
  certificateIssued,
}: CertificatePaymentPanelProps) {
  const [state, setState] = useState<CertificatePaymentState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [returnedFromCheckout, setReturnedFromCheckout] = useState(false);
  const [returnedOrderId, setReturnedOrderId] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [pollAttempts, setPollAttempts] = useState(0);

  const [couponCode, setCouponCode] = useState("");
  const [applying, setApplying] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  const loadState = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const result = await withPaymentTimeout(
          getMyCertificatePaymentState({
            data: { internshipId },
          }),
          PAYMENT_STATE_TIMEOUT_MS,
        );
        if (result?.ok && result.state) {
          setState(result.state as CertificatePaymentState);
          setLoadError(null);
        } else if (!silent) {
          const message =
            result && !result.ok && typeof result.error === "string"
              ? result.error
              : "Could not load your certificate fee status.";
          setLoadError(message);
        }
      } catch (err) {
        console.error("[certificate-payment] state load failed:", err);
        if (!silent) {
          setLoadError("Could not load your certificate fee status. Please refresh the page.");
        }
      } finally {
        if (silent) setRefreshing(false);
        else setLoading(false);
      }
    },
    [internshipId],
  );

  useEffect(() => {
    void loadState();
  }, [loadState]);

  // Detect a Cashfree return. The query marker is only a lookup hint: the
  // server independently verifies the order against Cashfree GET /orders and
  // the local student/order snapshot. Remove the marker so a refresh does not
  // repeat the notice.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get("order_id");
    if (!orderId) return;
    setReturnedOrderId(orderId);
    setReturnedFromCheckout(true);
    params.delete("order_id");
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
    );
  }, []);

  // After a checkout return, ask the server to reconcile the local order with
  // Cashfree's genuine order API. This is a server-to-server verification of
  // ownership, order id, exact amount/currency and PAID status; it is safe to
  // retry because settlement uses the same idempotent ledger as webhooks.
  useEffect(() => {
    if (!returnedFromCheckout) return;
    let cancelled = false;
    setReconciling(true);
    void (async () => {
      try {
        const result = await withPaymentTimeout(
          reconcileCertificatePayment({
            data: {
              internshipId,
              ...(returnedOrderId ? { merchantOrderId: returnedOrderId } : {}),
            },
          }),
          PAYMENT_STATE_TIMEOUT_MS,
        );
        if (cancelled) return;
        if (result?.ok && result.state) {
          setState(result.state as CertificatePaymentState);
          setLoadError(null);
        } else if (result && !result.ok) {
          console.warn("[certificate-payment] reconciliation pending:", result.error_code);
        }
      } catch (err) {
        console.warn("[certificate-payment] reconciliation request failed:", err);
      } finally {
        if (!cancelled) {
          setReconciling(false);
          setPollAttempts(0);
          void loadState(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [returnedFromCheckout, returnedOrderId, internshipId, loadState]);

  // After reconciliation, keep polling the server a few times in case the
  // payment confirmation is still in flight. Polling never assumes success
  // from the return URL.
  useEffect(() => {
    if (!returnedFromCheckout || reconciling) return;
    if (!state || state.status === "settled") return;
    if (pollAttempts >= 8) return;
    const timer = window.setTimeout(() => {
      setPollAttempts((count) => count + 1);
      void loadState(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [returnedFromCheckout, reconciling, state, pollAttempts, loadState]);

  async function handleApplyCoupon(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = couponCode.trim();
    if (!code) {
      setCouponError("Enter your waiver coupon code.");
      return;
    }
    setApplying(true);
    setCouponError(null);
    try {
      const result = await applyCertificateCoupon({
        data: { internshipId, couponCode: code },
      });
      const res = result as Record<string, any>;
      if (res?.ok) {
        if (res.state) setState(res.state as CertificatePaymentState);
        setCouponCode("");
        setPayError(null);
        if (res.already_applied) {
          toast.success("This coupon is already applied to your certificate.");
        } else if (res.already_covered) {
          toast.success("The certificate fee is already covered for you. No coupon was needed.");
        } else {
          toast.success("Coupon applied — 100% certificate fee waived. No payment is needed.");
        }
      } else {
        const message =
          res?.error ??
          "This coupon is invalid, expired, exhausted, or disabled. Please check the code and try again.";
        setCouponError(message);
        toast.error(message);
      }
    } catch (err) {
      console.error("[certificate-payment] coupon apply failed:", err);
      const message = "We could not apply that coupon right now. Please try again.";
      setCouponError(message);
      toast.error(message);
    } finally {
      setApplying(false);
    }
  }

  async function handlePay() {
    if (!state?.tasks_complete || state.payment_allowed !== true) {
      const message =
        "Complete and get approval for all required internship tasks before paying for your certificate.";
      setPayError(message);
      toast.error(message);
      return;
    }
    setPaying(true);
    setPayError(null);
    try {
      const result = await createCertificatePaymentOrder({
        data: { internshipId },
      });
      if (!result?.ok) {
        const message =
          result?.error ?? "The certificate payment could not be started. Please try again.";
        setPayError(message);
        toast.error(message);
        return;
      }
      const mode = result.mode as CashfreeCheckoutMode;
      const sessionId = result.order?.payment_session_id;
      if (!sessionId) {
        const message = "The payment session could not be verified. Please try again.";
        setPayError(message);
        toast.error(message);
        return;
      }
      await openCashfreeCheckout(mode, String(sessionId));
    } catch (err) {
      console.error("[certificate-payment] checkout launch failed:", err);
      const message =
        "Could not open Cashfree checkout. Please check your connection and try again.";
      setPayError(message);
      toast.error(message);
    } finally {
      setPaying(false);
    }
  }

  if (loading) {
    return (
      <div className="p-4 rounded-xl bg-muted/40 border border-border/40 flex items-center gap-2 text-xs sm:text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading certificate fee details...
      </div>
    );
  }

  if (loadError || !state) {
    return (
      <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs sm:text-sm space-y-2">
        <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{loadError ?? "Certificate fee details are unavailable right now."}</span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 text-xs gap-1.5"
          onClick={() => void loadState()}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Try again
        </Button>
      </div>
    );
  }

  const isSettled = state.status === "settled";
  const isCoupon = state.settlement_source === "coupon";
  const isPaid = state.settlement_source === "cashfree_payment";
  const isLegacyFree =
    state.settlement_source === "legacy_free" || state.settlement_source === "policy_free";
  const tasksComplete = state.tasks_complete === true;
  const paymentAllowed = tasksComplete && state.payment_allowed === true;
  const tasksApproved = state.tasks_approved ?? 0;
  const tasksRequired = state.tasks_required ?? 0;
  const tasksRemaining = state.tasks_remaining ?? Math.max(tasksRequired - tasksApproved, 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" /> Certificate Fee &amp; Waiver
        </h4>
        <div className="flex items-center gap-2">
          {isSettled ? (
            <Badge className="bg-emerald-600 text-white text-[10px]">
              {isPaid ? "Paid" : isCoupon ? "Waived" : "Free"}
            </Badge>
          ) : (
            <Badge className="bg-amber-500 text-white text-[10px]">
              {formatPaiseAsInr(state.amount_payable_paise)} Due
            </Badge>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs gap-1 text-muted-foreground"
            disabled={refreshing}
            onClick={() => {
              setPollAttempts(0);
              void loadState(true);
            }}
            aria-label="Refresh certificate fee status"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {isSettled && isLegacyFree && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4" /> Certificate fee: Free
          </div>
          <p className="text-xs leading-relaxed opacity-90">
            Your registration is not subject to the certificate fee. You never need to pay anything
            for your certificate, and no coupon is required.
          </p>
        </div>
      )}

      {isSettled && isCoupon && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm space-y-2">
          <div className="font-semibold flex items-center gap-1.5">
            <Gift className="h-4 w-4" /> 100% certificate fee waiver applied
          </div>
          <p className="text-xs leading-relaxed opacity-90">
            Your waiver is saved permanently for this internship. No payment is needed, even if the
            coupon is later disabled, expires, or reaches its usage limit.
          </p>
          <div className="grid gap-1 text-xs pt-1">
            <div className="flex justify-between gap-3">
              <span className="opacity-75">Coupon code</span>
              <span className="font-mono font-semibold">{state.coupon_code ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="opacity-75">Fee waived</span>
              <span className="font-semibold">{formatPaiseAsInr(state.discount_paise)}</span>
            </div>
            {state.coupon_redeemed_at && (
              <div className="flex justify-between gap-3">
                <span className="opacity-75">Applied on</span>
                <span className="font-medium">{formatDate(state.coupon_redeemed_at)}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {isSettled && isPaid && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm space-y-2">
          <div className="font-semibold flex items-center gap-1.5">
            <BadgeCheck className="h-4 w-4" /> Certificate fee paid
          </div>
          <p className="text-xs leading-relaxed opacity-90">
            Your {formatPaiseAsInr(state.amount_paid_paise)} certificate fee payment was verified by
            Cashfree. You will never be charged again for this certificate, including if it is ever
            re-issued after a revocation.
          </p>
          <div className="grid gap-1 text-xs pt-1">
            <div className="flex justify-between gap-3">
              <span className="opacity-75">Amount paid</span>
              <span className="font-semibold">{formatPaiseAsInr(state.amount_paid_paise)}</span>
            </div>
            {state.payment_reference && (
              <div className="flex justify-between gap-3">
                <span className="opacity-75">Payment reference</span>
                <span className="font-mono font-semibold break-all text-right">
                  {state.payment_reference}
                </span>
              </div>
            )}
            {state.settled_at && (
              <div className="flex justify-between gap-3">
                <span className="opacity-75">Verified on</span>
                <span className="font-medium">{formatDate(state.settled_at)}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {!isSettled && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs sm:text-sm space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <Ticket className="h-4 w-4" /> Certificate fee due:{" "}
                {formatPaiseAsInr(state.amount_payable_paise)}
              </div>
              <p className="text-xs leading-relaxed text-amber-900/90 dark:text-amber-200/90">
                Registration and internship participation are completely free. The one-time{" "}
                {formatPaiseAsInr(state.list_amount_paise)} certificate fee applies only to students
                who registered between 1 January 2027 and 31 December 2027 (IST), unless a valid
                100% waiver coupon is applied. Students who registered before 1 January 2027, or who
                registered on or after 1 January 2028, never pay a certificate fee.
              </p>
            </div>
          </div>

          {returnedFromCheckout && (
            <div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-900 dark:text-blue-200 text-xs flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 mt-0.5 shrink-0" />
              <span>
                {pollAttempts >= 8
                  ? "We have not received Cashfree's payment confirmation yet. If money was deducted, it will unlock automatically once Cashfree confirms it. You can also refresh this status in a few minutes."
                  : "We are verifying your payment with Cashfree. Your certificate will unlock automatically once the payment is confirmed."}
              </span>
            </div>
          )}

          {!tasksComplete && (
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs space-y-1">
              <div className="font-semibold">Complete all required tasks before paying</div>
              <p className="leading-relaxed">
                {tasksApproved} of {tasksRequired} required internship tasks are approved.{" "}
                {tasksRemaining > 0 ? `${tasksRemaining} remaining. ` : ""}
                Payment opens once every required task has been submitted and approved by your
                mentor.
              </p>
            </div>
          )}

          <form onSubmit={handleApplyCoupon} className="space-y-1.5">
            <Label htmlFor="certificate-coupon-code" className="text-xs font-medium">
              Have a 100% waiver coupon?
            </Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                id="certificate-coupon-code"
                name="couponCode"
                value={couponCode}
                onChange={(e) => {
                  setCouponCode(e.target.value);
                  if (couponError) setCouponError(null);
                }}
                placeholder="Enter coupon code"
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={32}
                disabled={applying || paying}
                className="h-9 text-sm uppercase placeholder:normal-case"
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={applying || paying || !couponCode.trim()}
                className="h-9 text-xs gap-1.5 shrink-0"
              >
                {applying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Gift className="h-3.5 w-3.5" />
                )}
                Apply coupon
              </Button>
            </div>
            {couponError && (
              <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">
                {couponError}
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              With a valid 100% waiver coupon your fee becomes ₹0 and no payment order is created.
              Once applied, the waiver remains saved for this internship even if the coupon later
              expires, is disabled, or reaches its usage limit.
            </p>
          </form>

          <div className="border-t border-amber-500/20 pt-3 space-y-2">
            <Button
              type="button"
              className="w-full gap-2 font-medium"
              disabled={paying || applying || !paymentAllowed}
              onClick={() => void handlePay()}
            >
              {paying ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CreditCard className="h-4 w-4" />
              )}
              {!tasksComplete
                ? "Complete all required tasks to pay"
                : state.checkout
                  ? `Continue to Cashfree Checkout — ${formatPaiseAsInr(state.checkout.amount_paise)}`
                  : `Pay ${formatPaiseAsInr(state.amount_payable_paise)} securely with Cashfree`}
            </Button>
            {state.checkout?.expires_at && (
              <p className="text-[11px] text-muted-foreground text-center">
                A checkout session is open until {formatDate(state.checkout.expires_at)}. Applying a
                coupon cancels it.
              </p>
            )}
            {payError && (
              <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">
                {payError}
              </p>
            )}
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Payments are processed by Cashfree. Your certificate unlocks automatically only after
              Cashfree confirms the payment to our server — returning to this page is not treated as
              proof of payment.
            </p>
          </div>
        </div>
      )}

      {isSettled && certificateIssued && (
        <p className="text-[11px] text-muted-foreground">
          Certificate fee requirement complete. This entitlement covers the certificate and any
          later re-issue after revocation at no additional cost.
        </p>
      )}
    </div>
  );
}
