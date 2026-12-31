/* eslint-disable @typescript-eslint/no-explicit-any -- Admin server function payloads are authorized and validated by SECURITY DEFINER RPCs; responses are narrowed before rendering. */
import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  ImageIcon,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, SectionCard, StatCard } from "@/components/admin/AdminUI";
import { formatPaiseAsInr } from "@/lib/certificate-fee";
import {
  MANUAL_UPI_AMOUNT_PAISE,
  MANUAL_UPI_MAX_QR_BYTES,
  isAllowedManualUpiImageType,
} from "@/lib/manual-upi";
import { MANUAL_UPI_PAYMENT_RELEASE_ENABLED } from "@/lib/manual-upi-release";
import {
  adminGetManualUpiScreenshotUrl,
  adminListManualUpiPayments,
  adminReviewManualUpiPayment,
  adminSetManualUpiQr,
} from "@/routes/-manual-upi.serverfn";

interface ManualUpiAuditEntry {
  id: string;
  action: "submitted" | "approved" | "rejected" | string;
  actor_id: string;
  actor_role: string;
  actor_name: string | null;
  reason: string | null;
  details: Record<string, any> | null;
  created_at: string;
}

interface ManualUpiPaymentRow {
  id: string;
  student_id: string;
  student_name: string | null;
  student_email: string | null;
  internship_id: string;
  internship_code: string | null;
  registered_at: string;
  cohort: string;
  computed_cohort: string;
  cohort_verified: boolean;
  domain_name: string | null;
  tasks_approved: number;
  tasks_required: number;
  tasks_complete: boolean;
  expected_amount_paise: number;
  entitlement_list_amount_paise: number;
  amount_paise: number;
  currency: string;
  utr_reference: string;
  screenshot_mime_type: string;
  screenshot_url: string | null;
  screenshot_url_expires_at: string | null;
  status: "submitted" | "approved" | "rejected" | string;
  submitted_at: string;
  reviewed_by: string | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
  entitlement_status: string;
  settlement_source: string | null;
  entitlement_payment_reference: string | null;
  history: ManualUpiAuditEntry[];
}

interface ManualUpiSettings {
  qr_configured: boolean;
  qr_mime_type?: string | null;
  qr_url?: string | null;
  qr_url_expires_at?: string | null;
  updated_at?: string | null;
  updated_by_name?: string | null;
}

interface ManualUpiSummary {
  total: number;
  submitted: number;
  approved: number;
  rejected: number;
}

const STATUS_BADGE_CLASSES: Record<string, string> = {
  submitted: "bg-amber-50 text-amber-700 ring-amber-200",
  approved: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  rejected: "bg-red-50 text-red-700 ring-red-200",
};

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function readFileAsExactDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read image file."));
    };
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
}

/**
 * Admin-only temporary 2027 manual UPI QR configuration and payment review.
 *
 * All reads, QR uploads, evidence URLs, and approval/rejection actions go
 * through server functions authorized with has_role(auth.uid(), 'admin') and
 * fail-closed SECURITY DEFINER RPCs. Screenshots are never proof of payment:
 * admins must confirm incoming ₹99 credit in the company bank/UPI app first.
 */
export function AdminManualUpiPayments() {
  if (!MANUAL_UPI_PAYMENT_RELEASE_ENABLED) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-(--admin-text) flex items-center gap-2">
            <QrCode className="h-5 w-5 text-blue-500" /> Manual UPI Payments (2027 Cohort)
          </h2>
          <p className="mt-0.5 text-xs text-(--admin-text-secondary)">
            Temporary ₹99 manual UPI QR verification workflow for 2027 registrations only.
          </p>
        </div>
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold">Manual UPI release switch is disabled</p>
            <p>
              <code>MANUAL_UPI_PAYMENT_RELEASE_ENABLED</code> is currently <code>false</code>. No QR
              delivery, payment submissions, or manual approvals are active yet. Keep it disabled
              until the migration is verified on isolated staging and the owner uploads and
              scan-verifies the official company UPI QR image.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return <AdminManualUpiPaymentsActive />;
}

function AdminManualUpiPaymentsActive() {
  const [payments, setPayments] = useState<ManualUpiPaymentRow[]>([]);
  const [settings, setSettings] = useState<ManualUpiSettings>({ qr_configured: false });
  const [summary, setSummary] = useState<ManualUpiSummary>({
    total: 0,
    submitted: 0,
    approved: 0,
    rejected: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "submitted" | "approved" | "rejected">(
    "all",
  );

  // QR upload state — reads the exact file bytes without altering/cropping QR modules.
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [qrPreview, setQrPreview] = useState<string | null>(null);
  const [qrInputKey, setQrInputKey] = useState(0);
  const [uploadingQr, setUploadingQr] = useState(false);

  // Review dialog state
  const [reviewTarget, setReviewTarget] = useState<{
    payment: ManualUpiPaymentRow;
    decision: "approve" | "reject";
  } | null>(null);
  const [reviewReason, setReviewReason] = useState("");
  const [bankCreditConfirmed, setBankCreditConfirmed] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);

  // Screenshot preview modal state
  const [screenshotTarget, setScreenshotTarget] = useState<{
    payment: ManualUpiPaymentRow;
    url: string;
    expiresAt: string | null;
  } | null>(null);
  const [loadingScreenshotId, setLoadingScreenshotId] = useState<string | null>(null);

  // Audit history modal state
  const [historyTarget, setHistoryTarget] = useState<ManualUpiPaymentRow | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const result = (await adminListManualUpiPayments()) as Record<string, any>;
      if (!result?.ok) {
        throw new Error(result?.error ?? "Could not load manual UPI payment submissions.");
      }
      setPayments((result.payments ?? []) as ManualUpiPaymentRow[]);
      setSettings((result.settings ?? { qr_configured: false }) as ManualUpiSettings);
      setSummary(
        (result.summary ?? {
          total: 0,
          submitted: 0,
          approved: 0,
          rejected: 0,
        }) as ManualUpiSummary,
      );
    } catch (err: any) {
      console.error("[admin-manual-upi] load failed:", err);
      setError(
        err?.message ??
          "Could not load manual UPI payments. Confirm the manual UPI migration has been applied.",
      );
    } finally {
      if (silent) setRefreshing(false);
      else setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleQrFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setQrFile(null);
    setQrPreview(null);
    if (!file) return;
    if (!isAllowedManualUpiImageType(file.type)) {
      toast.error("Official QR image must be a JPEG, PNG or WebP file.");
      return;
    }
    if (file.size > MANUAL_UPI_MAX_QR_BYTES) {
      toast.error("Official QR image must be 2 MB or smaller.");
      return;
    }
    try {
      // Preserve exact uploaded image bytes (no resizing, cropping, or re-encoding).
      const dataUrl = await readFileAsExactDataUrl(file);
      setQrFile(file);
      setQrPreview(dataUrl);
    } catch (err: any) {
      toast.error(err?.message ?? "Could not read QR image file.");
    }
  }

  async function handleUploadQr() {
    if (!qrPreview || !qrFile) return;
    setUploadingQr(true);
    try {
      const result = (await adminSetManualUpiQr({
        data: { imageDataUrl: qrPreview },
      })) as Record<string, any>;
      if (!result?.ok) {
        toast.error(result?.error ?? "Could not save the official company QR image.");
        return;
      }
      toast.success(
        "Official company UPI QR uploaded to private storage. Scan it with a UPI app to verify the recipient before enabling payments.",
      );
      setQrFile(null);
      setQrPreview(null);
      setQrInputKey((k) => k + 1);
      await load(true);
    } catch (err: any) {
      toast.error(err?.message ?? "Could not upload the QR image.");
    } finally {
      setUploadingQr(false);
    }
  }

  async function openScreenshot(payment: ManualUpiPaymentRow) {
    setLoadingScreenshotId(payment.id);
    try {
      const result = (await adminGetManualUpiScreenshotUrl({
        data: { paymentId: payment.id },
      })) as Record<string, any>;
      if (!result?.ok || !result.screenshot_url) {
        toast.error(result?.error ?? "Could not generate a signed link for this screenshot.");
        return;
      }
      setScreenshotTarget({
        payment,
        url: String(result.screenshot_url),
        expiresAt: result.screenshot_url_expires_at ?? null,
      });
    } catch (err: any) {
      toast.error(err?.message ?? "Could not load payment screenshot.");
    } finally {
      setLoadingScreenshotId(null);
    }
  }

  function openReview(payment: ManualUpiPaymentRow, decision: "approve" | "reject") {
    setReviewTarget({ payment, decision });
    setReviewReason("");
    setBankCreditConfirmed(false);
  }

  async function submitReview() {
    if (!reviewTarget) return;
    const { payment, decision } = reviewTarget;
    if (decision === "approve" && !bankCreditConfirmed) {
      toast.error("Confirm that the ₹99 credit was verified in the company UPI/bank account.");
      return;
    }
    if (decision === "reject" && !reviewReason.trim()) {
      toast.error("Enter a clear reason for rejecting this payment submission.");
      return;
    }
    setSubmittingReview(true);
    try {
      const result = (await adminReviewManualUpiPayment({
        data: {
          paymentId: payment.id,
          decision,
          reason: reviewReason.trim(),
          bankCreditConfirmed: decision === "approve" ? bankCreditConfirmed : false,
        },
      })) as Record<string, any>;
      if (!result?.ok) {
        toast.error(result?.error ?? "Could not save payment decision.");
        return;
      }
      toast.success(
        decision === "approve"
          ? `Payment approved for ${payment.student_name ?? payment.internship_code ?? "student"}. Certificate release is now unlocked.`
          : `Payment rejected for ${payment.student_name ?? payment.internship_code ?? "student"}. Certificate remains locked.`,
      );
      setReviewTarget(null);
      setReviewReason("");
      setBankCreditConfirmed(false);
      await load(true);
    } catch (err: any) {
      toast.error(err?.message ?? "Could not save payment decision.");
    } finally {
      setSubmittingReview(false);
    }
  }

  const filteredPayments =
    statusFilter === "all" ? payments : payments.filter((p) => p.status === statusFilter);
  const feeLabel = formatPaiseAsInr(MANUAL_UPI_AMOUNT_PAISE);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-(--admin-text) flex items-center gap-2">
            <QrCode className="h-5 w-5 text-blue-500" /> Manual UPI Payments (2027 Cohort)
          </h2>
          <p className="mt-0.5 text-xs text-(--admin-text-secondary)">
            Temporary {feeLabel} manual UPI verification for 2027 registrations only. 2026 students
            are unaffected. Never approve from a screenshot alone — confirm actual credit in the
            official company UPI/bank app first.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 border-(--admin-input-border) text-xs text-(--admin-text-secondary)"
          disabled={refreshing || loading}
          onClick={() => void load(true)}
        >
          {refreshing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Refresh
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-medium">Could not load manual UPI records</p>
            <p>{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-(--admin-card-border) bg-(--admin-card) py-16 text-sm text-(--admin-text-muted)">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading manual UPI payment submissions...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Total submissions"
              value={summary.total}
              hint="2027 manual UPI claims"
              icon={QrCode}
              tone="blue"
            />
            <StatCard
              label="Awaiting review"
              value={summary.submitted}
              hint="Require bank/UPI credit check"
              icon={Clock}
              tone="amber"
            />
            <StatCard
              label="Approved"
              value={summary.approved}
              hint="Entitlement settled at ₹99"
              icon={BadgeCheck}
              tone="emerald"
            />
            <StatCard
              label="Rejected"
              value={summary.rejected}
              hint="Certificate stays locked"
              icon={XCircle}
              tone={summary.rejected > 0 ? "red" : "slate"}
            />
          </div>

          {/* Official Company QR Configuration */}
          <SectionCard
            title="Official Company UPI QR (Private Storage)"
            description="Upload the exact owner-provided company UPI QR image (JPEG, PNG or WebP, max 2 MB). The file is stored unchanged in private storage and served only via short-lived signed URLs to eligible 2027 students with all required tasks approved."
            bodyClassName="p-5"
          >
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-medium text-(--admin-text)">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  {settings.qr_configured
                    ? "Active QR configured"
                    : "No official QR image uploaded yet"}
                </div>
                {settings.qr_configured && settings.qr_url ? (
                  <div className="space-y-2">
                    <div className="w-fit rounded-xl border border-(--admin-card-border) bg-white p-3">
                      <img
                        src={settings.qr_url}
                        alt="Active official company UPI payment QR"
                        className="h-52 w-52 object-contain"
                      />
                    </div>
                    <p className="text-[11px] text-(--admin-text-muted)">
                      Updated {formatDateTime(settings.updated_at)}
                      {settings.updated_by_name ? ` by ${settings.updated_by_name}` : ""}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-(--admin-card-border) bg-(--admin-page) p-6 text-xs text-(--admin-text-muted)">
                    Upload the exact owner-provided QR image on the right. Until uploaded, eligible
                    2027 students see a neutral unavailable notice and no fake or placeholder QR.
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <Label htmlFor="admin-manual-upi-qr-file" className="text-xs font-medium">
                  {settings.qr_configured
                    ? "Replace official QR image"
                    : "Upload official QR image"}
                </Label>
                <Input
                  key={qrInputKey}
                  id="admin-manual-upi-qr-file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploadingQr}
                  onChange={(e) => void handleQrFileChange(e)}
                  className="h-auto min-h-9 text-xs file:mr-2 file:border-0 file:bg-transparent file:text-xs file:font-medium"
                />
                {qrPreview && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium text-(--admin-text-secondary)">
                      Preview (exact original image, uncropped &amp; unaltered):
                    </p>
                    <div className="w-fit rounded-xl border border-(--admin-card-border) bg-white p-3">
                      <img
                        src={qrPreview}
                        alt="Preview of new official company UPI QR"
                        className="h-44 w-44 object-contain"
                      />
                    </div>
                    <p className="text-[11px] text-(--admin-text-muted)">
                      {qrFile?.name} ({qrFile ? `${Math.round(qrFile.size / 1024)} KB` : ""})
                    </p>
                  </div>
                )}
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                  Before releasing to students, scan the uploaded QR with a UPI application and
                  confirm the displayed recipient name and destination account.
                </p>
                <Button
                  type="button"
                  size="sm"
                  disabled={!qrPreview || uploadingQr}
                  onClick={() => void handleUploadQr()}
                  className="gap-1.5 bg-blue-600 text-xs text-white hover:bg-blue-700"
                >
                  {uploadingQr ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  {settings.qr_configured ? "Save replacement QR" : "Upload official QR"}
                </Button>
              </div>
            </div>
          </SectionCard>

          {/* Submissions Review Table */}
          <SectionCard
            title="Submitted Manual UPI Payments"
            description="Review student UTR references and screenshots against actual incoming ₹99 credits in the company bank/UPI app. Every decision is recorded in the immutable audit log."
            bodyClassName="p-0"
          >
            <div className="flex flex-wrap items-center gap-2 border-b border-(--admin-card-border) px-4 py-3">
              {(["all", "submitted", "approved", "rejected"] as const).map((tab) => (
                <Button
                  key={tab}
                  type="button"
                  size="sm"
                  variant={statusFilter === tab ? "default" : "outline"}
                  className="h-7 text-xs capitalize"
                  onClick={() => setStatusFilter(tab)}
                >
                  {tab === "all"
                    ? `All (${summary.total})`
                    : `${tab} (${
                        tab === "submitted"
                          ? summary.submitted
                          : tab === "approved"
                            ? summary.approved
                            : summary.rejected
                      })`}
                </Button>
              ))}
            </div>

            {filteredPayments.length === 0 ? (
              <EmptyState
                compact
                icon={QrCode}
                title="No manual UPI submissions"
                description="Submissions from eligible 2027 students will appear here for bank/UPI verification."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-(--admin-card-border)">
                      {[
                        "Student",
                        "Registration ID",
                        "Cohort",
                        "Tasks",
                        "Amount",
                        "Submitted UTR",
                        "Screenshot",
                        "Submitted",
                        "Status",
                        "Actions",
                      ].map((heading) => (
                        <th
                          key={heading}
                          className="whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-medium uppercase text-(--admin-text-muted)"
                        >
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPayments.map((payment) => (
                      <tr
                        key={payment.id}
                        className="border-b border-(--admin-card-border) last:border-b-0 hover:bg-(--admin-table-hover)"
                      >
                        <td className="px-3 py-2.5">
                          <div className="text-xs font-medium text-(--admin-text)">
                            {payment.student_name ?? "—"}
                          </div>
                          <div className="text-[11px] text-(--admin-text-muted)">
                            {payment.student_email ?? ""}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-(--admin-text-secondary)">
                          {payment.internship_code ?? payment.internship_id.slice(0, 8)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                              payment.cohort_verified
                                ? "bg-blue-50 text-blue-700 ring-blue-200"
                                : "bg-red-50 text-red-700 ring-red-200"
                            }`}
                          >
                            {payment.cohort}
                            {payment.cohort_verified ? "" : " (mismatch)"}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-(--admin-text-secondary)">
                          {payment.tasks_approved} / {payment.tasks_required}
                          {payment.tasks_complete ? (
                            <span className="ml-1 text-emerald-600">✓</span>
                          ) : (
                            <span className="ml-1 text-amber-600">(incomplete)</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs font-medium text-(--admin-text)">
                          {formatPaiseAsInr(payment.expected_amount_paise)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-(--admin-text)">
                          {payment.utr_reference}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 border-(--admin-input-border) px-2 text-xs"
                            disabled={loadingScreenshotId === payment.id}
                            onClick={() => void openScreenshot(payment)}
                          >
                            {loadingScreenshotId === payment.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <ImageIcon className="h-3 w-3" />
                            )}
                            View
                          </Button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-(--admin-text-muted)">
                          {formatDateTime(payment.submitted_at)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ring-1 ring-inset ${
                              STATUS_BADGE_CLASSES[payment.status] ??
                              "bg-slate-100 text-slate-600 ring-slate-200"
                            }`}
                          >
                            {payment.status}
                          </span>
                          {payment.review_reason && (
                            <div className="mt-1 max-w-[180px] break-words text-[10px] text-(--admin-text-muted)">
                              {payment.review_reason}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            {payment.status === "submitted" && (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  className="h-7 gap-1 bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700"
                                  onClick={() => openReview(payment, "approve")}
                                >
                                  <CheckCircle2 className="h-3 w-3" /> Approve
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 gap-1 border-red-200 px-2 text-xs text-red-700 hover:bg-red-50"
                                  onClick={() => openReview(payment, "reject")}
                                >
                                  <XCircle className="h-3 w-3" /> Reject
                                </Button>
                              </>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 gap-1 px-2 text-xs text-(--admin-text-muted)"
                              onClick={() => setHistoryTarget(payment)}
                              aria-label="View audit history"
                            >
                              <History className="h-3 w-3" /> Log
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </>
      )}

      {/* Review Decision Dialog */}
      <Dialog
        open={Boolean(reviewTarget)}
        onOpenChange={(open) => {
          if (!open && !submittingReview) setReviewTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {reviewTarget?.decision === "approve"
                ? "Approve Manual UPI Payment"
                : "Reject Manual UPI Payment"}
            </DialogTitle>
            <DialogDescription>
              {reviewTarget?.payment.student_name ?? "Student"} —{" "}
              <span className="font-mono">{reviewTarget?.payment.utr_reference}</span> ({feeLabel})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {reviewTarget?.decision === "approve" ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  Do not approve from a screenshot alone. Verify the actual incoming{" "}
                  <strong>{feeLabel}</strong> credit and UTR reference in the official company
                  UPI/bank application or bank statement before approving.
                </div>
                <label className="flex items-start gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bankCreditConfirmed}
                    onChange={(e) => setBankCreditConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I confirm I verified the actual {feeLabel} credit for UTR{" "}
                    <strong className="font-mono">{reviewTarget.payment.utr_reference}</strong> in
                    the official company account.
                  </span>
                </label>
              </div>
            ) : (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                Rejecting keeps the student&apos;s certificate locked. A clear rejection reason is
                required, is recorded in the immutable audit log, and{" "}
                <strong>will be visible to the student</strong>.
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="manual-upi-review-reason" className="text-xs font-medium">
                {reviewTarget?.decision === "approve"
                  ? "Internal verification note (optional)"
                  : "Rejection reason (required)"}
              </Label>
              <Textarea
                id="manual-upi-review-reason"
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder={
                  reviewTarget?.decision === "approve"
                    ? "e.g. Verified in company bank statement"
                    : "e.g. No matching credit found for this UTR"
                }
                maxLength={500}
                rows={3}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submittingReview}
              onClick={() => setReviewTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                submittingReview ||
                (reviewTarget?.decision === "approve" && !bankCreditConfirmed) ||
                (reviewTarget?.decision === "reject" && !reviewReason.trim())
              }
              className={
                reviewTarget?.decision === "approve"
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "bg-red-600 text-white hover:bg-red-700"
              }
              onClick={() => void submitReview()}
            >
              {submittingReview && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {reviewTarget?.decision === "approve" ? "Confirm approval" : "Confirm rejection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Screenshot Preview Dialog */}
      <Dialog
        open={Boolean(screenshotTarget)}
        onOpenChange={(open) => {
          if (!open) setScreenshotTarget(null);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Payment Screenshot Evidence</DialogTitle>
            <DialogDescription>
              {screenshotTarget?.payment.student_name ?? "Student"} — UTR{" "}
              <span className="font-mono">{screenshotTarget?.payment.utr_reference}</span>
            </DialogDescription>
          </DialogHeader>
          {screenshotTarget && (
            <div className="space-y-3">
              <div className="flex justify-center rounded-lg border border-border bg-white p-2">
                <img
                  src={screenshotTarget.url}
                  alt="Submitted UPI payment screenshot"
                  className="max-h-[60vh] object-contain"
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>
                  Short-lived signed link
                  {screenshotTarget.expiresAt
                    ? ` (expires ${formatDateTime(screenshotTarget.expiresAt)})`
                    : ""}
                </span>
                <a
                  href={screenshotTarget.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline hover:text-foreground"
                >
                  Open full size <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Audit History Dialog */}
      <Dialog
        open={Boolean(historyTarget)}
        onOpenChange={(open) => {
          if (!open) setHistoryTarget(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Payment Audit Log</DialogTitle>
            <DialogDescription>
              Immutable history for UTR{" "}
              <span className="font-mono">{historyTarget?.utr_reference}</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-[50vh] overflow-y-auto">
            {(historyTarget?.history ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">No audit entries found.</p>
            ) : (
              (historyTarget?.history ?? []).map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg border border-border p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold capitalize">
                      {entry.action} ({entry.actor_role})
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {formatDateTime(entry.created_at)}
                    </span>
                  </div>
                  {entry.actor_name && (
                    <div className="text-[11px] text-muted-foreground">By {entry.actor_name}</div>
                  )}
                  {entry.reason && (
                    <div className="text-foreground break-words">{entry.reason}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
