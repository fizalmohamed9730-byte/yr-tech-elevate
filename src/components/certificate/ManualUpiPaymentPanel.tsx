/* eslint-disable @typescript-eslint/no-explicit-any -- Server function payloads are authorized and validated server-side; responses are narrowed before rendering. */
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Gift,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPaiseAsInr } from "@/lib/certificate-fee";
import { fileToResizedDataUrl } from "@/lib/image";
import {
  MANUAL_UPI_AMOUNT_PAISE,
  MANUAL_UPI_MAX_SCREENSHOT_BYTES,
  MANUAL_UPI_QR_UNAVAILABLE_MESSAGE,
  MANUAL_UPI_SUBMISSION_NOT_PROOF_MESSAGE,
  MANUAL_UPI_VERIFY_RECIPIENT_MESSAGE,
  isAllowedManualUpiImageType,
  normalizeManualUpiUtr,
} from "@/lib/manual-upi";
import { MANUAL_UPI_PAYMENT_RELEASE_ENABLED } from "@/lib/manual-upi-release";
import {
  applyMyManualUpiCoupon,
  getMyManualUpiPaymentState,
  getMyManualUpiQrUrl,
  submitManualUpiPayment,
} from "@/routes/-manual-upi.serverfn";

interface ManualUpiSubmission {
  id: string;
  status: "submitted" | "approved" | "rejected" | string;
  utr_reference: string;
  amount_paise: number;
  currency: string;
  submitted_at: string;
  reviewed_at: string | null;
  review_reason?: string | null;
}

interface ManualUpiState {
  cohort: "2027";
  tasks_approved: number;
  tasks_required: number;
  tasks_remaining: number;
  tasks_complete: boolean;
  entitlement_status: "payable" | "settled";
  settlement_source: string | null;
  list_amount_paise: number;
  amount_payable_paise: number;
  amount_paid_paise: number;
  fee_waived: boolean;
  coupon_code: string | null;
  settled_at: string | null;
  payment_reference: string | null;
  payment_required: boolean;
  is_free_entitlement: boolean;
  is_paid: boolean;
  qr_configured: boolean;
  eligible_for_qr: boolean;
  can_submit: boolean;
  has_pending_submission: boolean;
  block_reason: string | null;
  latest_submission: ManualUpiSubmission | null;
  qr_url?: string | null;
  qr_url_expires_at?: string | null;
  qr_mime_type?: string | null;
  server_time?: string;
}

interface ManualUpiPaymentPanelProps {
  internshipId: string;
}

const MANUAL_UPI_TIMEOUT_MS = 20_000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Manual UPI request timed out")), timeoutMs);
    }),
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Temporary 2027-only manual UPI panel.
 *
 * Mounted only by the dashboard's verified 2027 branch. All eligibility, fee,
 * status and QR URL facts come from server functions authorized per request;
 * the browser never submits an amount, student id, status or settlement value.
 */
export function ManualUpiPaymentPanel(props: ManualUpiPaymentPanelProps) {
  if (!MANUAL_UPI_PAYMENT_RELEASE_ENABLED) return null;
  return <ManualUpiPaymentPanelActive {...props} />;
}

function ManualUpiPaymentPanelActive({ internshipId }: ManualUpiPaymentPanelProps) {
  const [state, setState] = useState<ManualUpiState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [couponCode, setCouponCode] = useState("");
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  const [utrReference, setUtrReference] = useState("");
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [screenshotName, setScreenshotName] = useState<string | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [fileError, setFileError] = useState<string | null>(null);
  const [readingFile, setReadingFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [refreshingQr, setRefreshingQr] = useState(false);

  const loadState = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const result = await withTimeout(
          getMyManualUpiPaymentState({ data: { internshipId } }),
          MANUAL_UPI_TIMEOUT_MS,
        );
        const res = result as Record<string, any>;
        if (res?.ok && res.state) {
          setState(res.state as ManualUpiState);
          setLoadError(null);
        } else if (!silent) {
          const message =
            typeof res?.error === "string"
              ? res.error
              : "Could not load your manual UPI payment status. Please try again.";
          setLoadError(message);
        }
      } catch (err) {
        console.error("[manual-upi] state load failed:", err);
        if (!silent) {
          setLoadError("Could not load your manual UPI payment status. Please try again.");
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

  async function handleApplyCoupon(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = couponCode.trim();
    if (!code) {
      setCouponError("Enter your waiver coupon code.");
      return;
    }
    setApplyingCoupon(true);
    setCouponError(null);
    try {
      const result = await withTimeout(
        applyMyManualUpiCoupon({ data: { internshipId, couponCode: code } }),
        MANUAL_UPI_TIMEOUT_MS,
      );
      const res = result as Record<string, any>;
      if (res?.ok) {
        setCouponCode("");
        setSubmitError(null);
        if (res.already_applied) {
          toast.success("This coupon is already applied to your certificate.");
        } else if (res.already_covered) {
          toast.success("The certificate fee is already covered for you. No coupon was needed.");
        } else {
          toast.success("Coupon applied: the certificate fee is waived. No payment is needed.");
        }
        await loadState(true);
      } else {
        const message =
          typeof res?.error === "string"
            ? res.error
            : "This coupon is invalid, expired, exhausted, or disabled.";
        setCouponError(message);
        toast.error(message);
      }
    } catch (err) {
      console.error("[manual-upi] coupon apply failed:", err);
      const message = "We could not apply that coupon right now. Please try again.";
      setCouponError(message);
      toast.error(message);
    } finally {
      setApplyingCoupon(false);
    }
  }

  async function handleRefreshQr() {
    setRefreshingQr(true);
    try {
      const result = await withTimeout(
        getMyManualUpiQrUrl({ data: { internshipId } }),
        MANUAL_UPI_TIMEOUT_MS,
      );
      const res = result as Record<string, any>;
      if (res?.ok && res.qr_url) {
        setState((prev) =>
          prev
            ? {
                ...prev,
                qr_url: res.qr_url,
                qr_url_expires_at: res.qr_url_expires_at ?? null,
                qr_mime_type: res.qr_mime_type ?? prev.qr_mime_type ?? null,
              }
            : prev,
        );
        toast.success("Official QR view link refreshed.");
      } else {
        toast.error(
          typeof res?.error === "string"
            ? res.error
            : "The official payment QR is temporarily unavailable. Please try again.",
        );
        await loadState(true);
      }
    } catch (err) {
      console.error("[manual-upi] QR refresh failed:", err);
      toast.error("The official payment QR is temporarily unavailable. Please try again.");
    } finally {
      setRefreshingQr(false);
    }
  }

  async function handleScreenshotChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setFileError(null);
    setScreenshotDataUrl(null);
    setScreenshotName(null);
    if (!file) return;

    if (!isAllowedManualUpiImageType(file.type)) {
      setFileError("Choose a JPEG, PNG or WebP screenshot of the completed payment.");
      return;
    }
    if (file.size > MANUAL_UPI_MAX_SCREENSHOT_BYTES * 2) {
      setFileError("The screenshot is too large. Choose a JPEG, PNG or WebP under 10 MB.");
      return;
    }

    setReadingFile(true);
    try {
      const dataUrl = await fileToResizedDataUrl(file, 1600, 0.82);
      if (!dataUrl.startsWith("data:image/")) {
        setFileError(
          "The selected file could not be read as an image. Choose a JPEG, PNG or WebP screenshot.",
        );
        return;
      }
      // Match the server function validator ceiling (8,000,000 chars). A large
      // original that could not be compressed is rejected here with clear copy.
      if (dataUrl.length > 7_800_000) {
        setFileError(
          "The screenshot is too large after compression. Choose a smaller JPEG or PNG image.",
        );
        return;
      }
      setScreenshotDataUrl(dataUrl);
      setScreenshotName(file.name);
    } catch (err) {
      console.error("[manual-upi] screenshot read failed:", err);
      setFileError("The selected screenshot could not be read. Please try another file.");
    } finally {
      setReadingFile(false);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitError(null);
    const utr = normalizeManualUpiUtr(utrReference);
    if (!utr) {
      setSubmitError(
        "Enter a valid UPI transaction reference / UTR (6-64 letters, numbers or hyphens).",
      );
      return;
    }
    if (!screenshotDataUrl) {
      setSubmitError("Attach a clear screenshot of the completed payment.");
      return;
    }
    if (state?.can_submit !== true) {
      setSubmitError("You are not currently eligible to submit a manual UPI payment.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await withTimeout(
        submitManualUpiPayment({
          data: {
            internshipId,
            utrReference: utr,
            screenshotDataUrl,
          },
        }),
        MANUAL_UPI_TIMEOUT_MS,
      );
      const res = result as Record<string, any>;
      if (res?.ok) {
        setUtrReference("");
        setScreenshotDataUrl(null);
        setScreenshotName(null);
        setFileInputKey((count) => count + 1);
        toast.success(
          "Payment submission received. It is not proof of payment until an admin verifies it.",
        );
        await loadState(true);
      } else {
        const message =
          typeof res?.error === "string"
            ? res.error
            : "We could not save your payment submission. Please try again.";
        setSubmitError(message);
        toast.error(message);
      }
    } catch (err) {
      console.error("[manual-upi] submit failed:", err);
      const message = "We could not save your payment submission right now. Please try again.";
      setSubmitError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="p-4 rounded-xl bg-muted/40 border border-border/40 flex items-center gap-2 text-xs sm:text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading certificate payment details...
      </div>
    );
  }

  if (loadError || !state) {
    return (
      <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs sm:text-sm space-y-2">
        <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{loadError ?? "Certificate payment details are unavailable right now."}</span>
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

  const feeLabel = formatPaiseAsInr(MANUAL_UPI_AMOUNT_PAISE);
  const isSettled = state.entitlement_status === "settled";
  const isFreeSettled = isSettled && state.is_free_entitlement;
  const isPaidSettled = isSettled && state.is_paid;
  const isManualPaid = state.settlement_source === "manual_upi_payment";
  const tasksComplete = state.tasks_complete === true;
  const tasksApproved = state.tasks_approved ?? 0;
  const tasksRequired = state.tasks_required ?? 0;
  const tasksRemaining = state.tasks_remaining ?? Math.max(tasksRequired - tasksApproved, 0);
  const latest = state.latest_submission;
  const hasPending = state.has_pending_submission === true;
  const qrAvailable = Boolean(state.qr_url) && state.eligible_for_qr === true && !hasPending;
  const canSubmit = state.can_submit === true && !isSettled;

  return (
    <div className="space-y-3" data-manual-upi-panel="2027">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <QrCode className="h-4 w-4 text-primary" /> Certificate Fee &amp; Manual UPI
        </h4>
        <div className="flex items-center gap-2">
          {isSettled ? (
            <Badge className="bg-emerald-600 text-white text-[10px]">
              {isFreeSettled ? "Waived" : isPaidSettled ? "Paid" : "Covered"}
            </Badge>
          ) : (
            <Badge className="bg-amber-500 text-white text-[10px]">{feeLabel} Due</Badge>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs gap-1 text-muted-foreground"
            disabled={refreshing}
            onClick={() => void loadState(true)}
            aria-label="Refresh certificate payment status"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {isFreeSettled && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm space-y-2">
          <div className="font-semibold flex items-center gap-1.5">
            <Gift className="h-4 w-4" /> 100% certificate fee waiver applied
          </div>
          <p className="text-xs leading-relaxed opacity-90">
            A valid registration coupon covers your certificate permanently. You do not need to pay{" "}
            {feeLabel}, and no payment is requested. The waiver remains saved even if the coupon
            later expires, is disabled, or reaches its usage limit.
          </p>
          {state.coupon_code && (
            <div className="flex justify-between gap-3 text-xs pt-1">
              <span className="opacity-75">Coupon code</span>
              <span className="font-mono font-semibold">{state.coupon_code}</span>
            </div>
          )}
        </div>
      )}

      {isPaidSettled && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm space-y-2">
          <div className="font-semibold flex items-center gap-1.5">
            <BadgeCheck className="h-4 w-4" /> Certificate fee paid
          </div>
          <p className="text-xs leading-relaxed opacity-90">
            {isManualPaid
              ? `Your ${feeLabel} manual UPI payment was verified by an admin against the company account.`
              : `Your ${feeLabel} certificate fee is covered.`}{" "}
            You will never be asked to pay again for this certificate, including if it is later
            re-issued after a revocation.
          </p>
          <div className="grid gap-1 text-xs pt-1">
            <div className="flex justify-between gap-3">
              <span className="opacity-75">Amount paid</span>
              <span className="font-semibold">{formatPaiseAsInr(state.amount_paid_paise)}</span>
            </div>
            {state.payment_reference && (
              <div className="flex justify-between gap-3">
                <span className="opacity-75">Transaction reference</span>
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

      {isSettled && !isFreeSettled && !isPaidSettled && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-900 dark:text-emerald-200 text-xs sm:text-sm">
          <div className="font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4" /> Certificate fee is covered
          </div>
          <p className="text-xs leading-relaxed opacity-90">
            No manual UPI payment is required for your certificate.
          </p>
        </div>
      )}

      {!isSettled && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs sm:text-sm space-y-4">
          <div className="space-y-1">
            <div className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4" /> YR NOVATECH — Certificate Payment · Amount:{" "}
              {feeLabel}
            </div>
            <p className="text-xs leading-relaxed text-amber-900/90 dark:text-amber-200/90">
              The temporary manual UPI option applies only to students registered between 1 January
              2027 and 31 December 2027 (IST). Registration and internship participation remain
              free. Have a valid 100% waiver coupon? Apply it below and no payment is needed.
            </p>
            <ol className="list-decimal list-inside space-y-0.5 pt-1 text-xs text-amber-900/90 dark:text-amber-200/90">
              <li>Scan the official UPI QR.</li>
              <li>Verify the recipient name in your UPI application.</li>
              <li>Pay exactly {feeLabel}.</li>
              <li>Enter the UPI transaction reference / UTR.</li>
              <li>Upload payment confirmation screenshot.</li>
              <li>Submit for admin verification.</li>
              <li>Wait for confirmation.</li>
            </ol>
          </div>

          {!tasksComplete && (
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs space-y-1">
              <div className="font-semibold">Complete all required tasks before paying</div>
              <p className="leading-relaxed">
                {tasksApproved} of {tasksRequired} required internship tasks are approved.
                {tasksRemaining > 0 ? ` ${tasksRemaining} remaining.` : ""} The payment QR and
                submission form open only after every required task has been submitted and approved
                by an admin.
              </p>
            </div>
          )}

          <form onSubmit={handleApplyCoupon} className="space-y-1.5">
            <Label htmlFor="manual-upi-coupon-code" className="text-xs font-medium">
              Have a 100% waiver coupon?
            </Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                id="manual-upi-coupon-code"
                name="couponCode"
                value={couponCode}
                onChange={(e) => {
                  setCouponCode(e.target.value);
                  if (couponError) setCouponError(null);
                }}
                placeholder="Enter coupon code"
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={64}
                disabled={applyingCoupon || submitting}
                className="h-9 text-sm uppercase placeholder:normal-case"
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={applyingCoupon || submitting || !couponCode.trim()}
                className="h-9 text-xs gap-1.5 shrink-0"
              >
                {applyingCoupon ? (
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
              A valid coupon makes the certificate fee {formatPaiseAsInr(0)} and saves a permanent
              free entitlement. It is not affected by the coupon&apos;s later expiry.
            </p>
          </form>

          {hasPending && (
            <div className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-900 dark:text-blue-200 text-xs space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <Clock className="h-4 w-4" /> Payment submission awaiting admin verification
              </div>
              <p className="leading-relaxed">
                {MANUAL_UPI_SUBMISSION_NOT_PROOF_MESSAGE} You do not need to submit again while this
                entry is pending.
              </p>
              {latest && (
                <div className="grid gap-1 pt-1">
                  <div className="flex justify-between gap-3">
                    <span className="opacity-75">UTR / reference</span>
                    <span className="font-mono font-semibold break-all text-right">
                      {latest.utr_reference}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="opacity-75">Submitted</span>
                    <span className="font-medium">{formatDate(latest.submitted_at)}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {!hasPending && latest?.status === "rejected" && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-900 dark:text-rose-200 text-xs space-y-1.5">
              <div className="font-semibold">Your previous payment submission was rejected</div>
              {latest.review_reason && (
                <p className="rounded bg-rose-500/10 border border-rose-500/20 px-2.5 py-1.5 leading-relaxed break-words">
                  <span className="font-semibold">Reason: </span>
                  {latest.review_reason}
                </p>
              )}
              <p className="leading-relaxed">
                The certificate is still locked. If you have made the correct payment, verify the
                UTR and submit a fresh transaction reference with a clear screenshot below.
              </p>
            </div>
          )}

          {tasksComplete && (
            <div className="border-t border-amber-500/20 pt-4 space-y-3">
              {state.qr_configured !== true ? (
                <div className="p-3 rounded-lg bg-muted/50 border border-border/50 text-xs sm:text-sm text-muted-foreground">
                  {MANUAL_UPI_QR_UNAVAILABLE_MESSAGE}
                </div>
              ) : qrAvailable ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                      <QrCode className="h-4 w-4" /> Pay {feeLabel} using the official company UPI
                      QR
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs gap-1 text-muted-foreground"
                      disabled={refreshingQr}
                      onClick={() => void handleRefreshQr()}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${refreshingQr ? "animate-spin" : ""}`} />
                      Refresh QR
                    </Button>
                  </div>
                  <div className="rounded-lg bg-white p-3 w-fit mx-auto border border-border/50">
                    <img
                      src={state.qr_url ?? ""}
                      alt={`Official company UPI payment QR for ${feeLabel} certificate fee`}
                      className="h-52 w-52 object-contain"
                    />
                  </div>
                  <p className="text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                    Pay exactly {feeLabel}. {MANUAL_UPI_VERIFY_RECIPIENT_MESSAGE}
                  </p>
                  {state.qr_url_expires_at && (
                    <p className="text-[11px] text-muted-foreground">
                      This private QR view link expires at {formatDate(state.qr_url_expires_at)}.
                      Refresh it if it has expired.
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-muted/50 border border-border/50 text-xs sm:text-sm text-muted-foreground">
                  The official company payment QR is temporarily unavailable. Please try again.
                </div>
              )}

              {canSubmit && (
                <form onSubmit={handleSubmit} className="space-y-3">
                  <div className="text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <Upload className="h-4 w-4" /> After paying {feeLabel}, submit your payment
                    details
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="manual-upi-utr" className="text-xs font-medium">
                      UPI transaction reference / UTR
                    </Label>
                    <Input
                      id="manual-upi-utr"
                      name="utrReference"
                      value={utrReference}
                      onChange={(e) => {
                        setUtrReference(e.target.value.toUpperCase());
                        if (submitError) setSubmitError(null);
                      }}
                      placeholder="e.g. 123456789012"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={64}
                      disabled={submitting}
                      className="h-9 text-sm font-mono uppercase"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Use the UTR / reference shown in your UPI app for the {feeLabel} payment. Each
                      transaction reference can be submitted only once.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="manual-upi-screenshot" className="text-xs font-medium">
                      Payment screenshot
                    </Label>
                    <Input
                      key={fileInputKey}
                      id="manual-upi-screenshot"
                      name="screenshot"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleScreenshotChange(e)}
                      disabled={submitting || readingFile}
                      className="h-auto min-h-9 text-xs file:mr-2 file:border-0 file:bg-transparent file:text-xs file:font-medium"
                    />
                    {readingFile && (
                      <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Preparing screenshot...
                      </p>
                    )}
                    {fileError && (
                      <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">
                        {fileError}
                      </p>
                    )}
                    {screenshotDataUrl && (
                      <div className="space-y-1">
                        <img
                          src={screenshotDataUrl}
                          alt="Selected payment screenshot preview"
                          className="max-h-48 rounded-lg border border-border/50 object-contain bg-white"
                        />
                        {screenshotName && (
                          <p className="text-[11px] text-muted-foreground break-all">
                            Selected: {screenshotName}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>{MANUAL_UPI_SUBMISSION_NOT_PROOF_MESSAGE}</span>
                  </div>

                  {submitError && (
                    <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">
                      {submitError}
                    </p>
                  )}

                  <Button
                    type="submit"
                    className="w-full gap-2 font-medium"
                    disabled={submitting || applyingCoupon || readingFile || !screenshotDataUrl}
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                    Submit payment for admin verification
                  </Button>
                  <p className="text-[11px] text-muted-foreground">
                    Your submission does not unlock the certificate by itself. An admin must first
                    verify that the actual {feeLabel} credit reached the official company account.
                  </p>
                </form>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
