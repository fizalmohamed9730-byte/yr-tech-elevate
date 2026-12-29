/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase admin RPC payloads are validated server-side; responses are narrowed before use. */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  BadgeCheck,
  Ban,
  Check,
  Clock,
  CreditCard,
  Gift,
  History,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Ticket,
  TriangleAlert,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, SectionCard, StatCard } from "@/components/admin/AdminUI";
import { formatPaiseAsInr } from "@/lib/certificate-fee";
import { supabase } from "@/integrations/supabase/client";

interface CouponRow {
  id: string;
  code: string;
  description: string | null;
  waiver_percent: number;
  max_redemptions: number;
  redemption_count: number;
  valid_from: string;
  expires_at: string | null;
  disabled: boolean;
  disabled_at: string | null;
  created_at: string;
  updated_at: string;
  effective_status: "active" | "scheduled" | "expired" | "exhausted" | "disabled" | string;
}

interface EntitlementRow {
  id: string;
  internship_id: string;
  student_id: string;
  student_name: string | null;
  student_email: string | null;
  internship_code: string | null;
  domain_name: string | null;
  cohort: string;
  pricing_policy_id: string;
  list_amount_paise: number;
  discount_paise: number;
  amount_payable_paise: number;
  amount_paid_paise: number;
  currency: string;
  status: "payable" | "settled" | string;
  settlement_source: string | null;
  settled_at: string | null;
  coupon_code: string | null;
  coupon_redeemed_at: string | null;
  payment_reference: string | null;
  created_at: string;
  latest_order_status: string | null;
  latest_merchant_order_id: string | null;
  latest_cf_order_id: string | null;
  latest_cf_payment_id: string | null;
  latest_order_created_at: string | null;
  has_payment_history: boolean;
}

interface OrderRow {
  id: string;
  entitlement_id: string;
  internship_id: string;
  student_id: string;
  merchant_order_id: string;
  cf_order_id: string | null;
  amount_paise: number;
  currency: string;
  status: string;
  provider_status: string | null;
  failure_code: string | null;
  failure_reason: string | null;
  cf_payment_id: string | null;
  paid_amount_paise: number | null;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
  paid_at: string | null;
}

interface EventRow {
  id: string;
  event_type: string | null;
  order_id: string | null;
  merchant_order_id: string | null;
  cf_order_id: string | null;
  cf_payment_id: string | null;
  payment_status: string | null;
  amount_paise: number | null;
  currency: string | null;
  outcome: string;
  detail: string | null;
  received_at: string;
  processed_at: string | null;
}

interface PaymentSummary {
  total_entitlements: number;
  payable: number;
  settled: number;
  legacy_free: number;
  policy_free: number;
  coupon_waived: number;
  paid_cashfree: number;
  collected_paise: number;
  open_orders: number;
  duplicate_review_orders: number;
}

const COUPON_STATUS_CLASSES: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  scheduled: "bg-blue-50 text-blue-700 ring-blue-200",
  expired: "bg-slate-100 text-slate-600 ring-slate-200",
  exhausted: "bg-amber-50 text-amber-700 ring-amber-200",
  disabled: "bg-red-50 text-red-700 ring-red-200",
};

const ORDER_STATUS_CLASSES: Record<string, string> = {
  paid: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  pending: "bg-blue-50 text-blue-700 ring-blue-200",
  creating: "bg-slate-100 text-slate-600 ring-slate-200",
  failed: "bg-red-50 text-red-700 ring-red-200",
  expired: "bg-slate-100 text-slate-600 ring-slate-200",
  cancelled: "bg-amber-50 text-amber-700 ring-amber-200",
  duplicate_review: "bg-red-50 text-red-700 ring-red-200",
};

const OUTCOME_CLASSES: Record<string, string> = {
  settled: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  ignored: "bg-slate-100 text-slate-600 ring-slate-200",
  duplicate_event: "bg-slate-100 text-slate-600 ring-slate-200",
  already_settled: "bg-amber-50 text-amber-700 ring-amber-200",
  duplicate_payment: "bg-red-50 text-red-700 ring-red-200",
  unmatched: "bg-amber-50 text-amber-700 ring-amber-200",
  invalid_payment: "bg-amber-50 text-amber-700 ring-amber-200",
  order_mismatch: "bg-amber-50 text-amber-700 ring-amber-200",
  currency_mismatch: "bg-amber-50 text-amber-700 ring-amber-200",
  amount_mismatch: "bg-amber-50 text-amber-700 ring-amber-200",
  conflict: "bg-amber-50 text-amber-700 ring-amber-200",
};

const SOURCE_LABELS: Record<string, string> = {
  legacy_free: "Legacy free",
  policy_free: "Free (policy)",
  coupon: "Coupon waiver (100%)",
  cashfree_payment: "Cashfree payment",
};

function Pill({ value, classes }: { value: string; classes?: Record<string, string> }) {
  const cls = classes?.[value] ?? "bg-slate-100 text-slate-600 ring-slate-200";
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ring-1 ring-inset ${cls}`}
    >
      {value.replace(/_/g, " ")}
    </span>
  );
}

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

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

const INPUT_CLASSES =
  "h-9 text-sm border-(--admin-input-border) bg-(--admin-select-bg) text-(--admin-text)";

/**
 * Admin ledger for certificate fee coupons and Cashfree payments.
 * Every read/write goes through admin-gated SECURITY DEFINER RPCs; the
 * underlying financial tables are default-deny for browser clients.
 */
export function AdminCertificatePayments() {
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [summary, setSummary] = useState<PaymentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newCode, setNewCode] = useState("");
  const [newExpiresAt, setNewExpiresAt] = useState("");
  const [newMax, setNewMax] = useState("1");
  const [newDescription, setNewDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editExpiresAt, setEditExpiresAt] = useState("");
  const [editMax, setEditMax] = useState("1");
  const [savingEdit, setSavingEdit] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [couponRes, ledgerRes] = await Promise.all([
        (supabase as any).rpc("admin_list_certificate_coupons"),
        (supabase as any).rpc("admin_list_certificate_payment_records"),
      ]);
      if (couponRes.error) throw new Error(couponRes.error.message);
      if (ledgerRes.error) throw new Error(ledgerRes.error.message);
      const couponData = couponRes.data as any;
      const ledgerData = ledgerRes.data as any;
      if (!couponData?.ok) throw new Error(couponData?.error ?? "Could not load coupons.");
      if (!ledgerData?.ok) throw new Error(ledgerData?.error ?? "Could not load payment records.");
      setCoupons((couponData.coupons ?? []) as CouponRow[]);
      setEntitlements((ledgerData.entitlements ?? []) as EntitlementRow[]);
      setOrders((ledgerData.orders ?? []) as OrderRow[]);
      setEvents((ledgerData.events ?? []) as EventRow[]);
      setSummary((ledgerData.summary ?? null) as PaymentSummary | null);
    } catch (err: any) {
      console.error("[admin-certificate-payments] load failed:", err);
      setError(
        err?.message ??
          "Could not load certificate payment records. Make sure the payment migrations have been applied.",
      );
    } finally {
      if (silent) setRefreshing(false);
      else setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreateCoupon(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = newCode.trim();
    if (!code) return toast.error("Enter a coupon code.");
    const maxRedemptions = Number(newMax);
    if (!Number.isInteger(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 100000) {
      return toast.error("Maximum redemptions must be a whole number between 1 and 100000.");
    }
    let expiresAtIso: string | null = null;
    if (newExpiresAt) {
      const expiry = new Date(newExpiresAt);
      if (Number.isNaN(expiry.getTime()) || expiry.getTime() <= Date.now()) {
        return toast.error(
          "Choose an expiry date and time in the future, or leave it blank for no expiry.",
        );
      }
      expiresAtIso = expiry.toISOString();
    }
    setCreating(true);
    try {
      const { data, error: rpcError } = await (supabase as any).rpc(
        "admin_create_certificate_coupon",
        {
          p_code: code,
          p_expires_at: expiresAtIso,
          p_max_redemptions: maxRedemptions,
          p_description: newDescription.trim() || null,
        },
      );
      const result = data as any;
      if (rpcError) {
        toast.error(rpcError.message);
        return;
      }
      if (!result?.ok) {
        toast.error(result?.error ?? "Could not create coupon.");
        return;
      }
      toast.success(`Coupon ${result.coupon?.code ?? code} created — 100% certificate fee waiver.`);
      setNewCode("");
      setNewMax("1");
      setNewDescription("");
      setNewExpiresAt("");
      void load(true);
    } catch (err: any) {
      toast.error(err?.message ?? "Could not create coupon.");
    } finally {
      setCreating(false);
    }
  }

  function startEdit(coupon: CouponRow) {
    setEditingId(coupon.id);
    setEditExpiresAt(toLocalInput(coupon.expires_at));
    setEditMax(String(coupon.max_redemptions));
  }

  function cancelEdit() {
    setEditingId(null);
    setEditExpiresAt("");
    setEditMax("1");
  }

  async function saveEdit(coupon: CouponRow) {
    const maxRedemptions = Number(editMax);
    if (!Number.isInteger(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 100000) {
      return toast.error("Maximum redemptions must be a whole number between 1 and 100000.");
    }
    let expiresAtIso: string | null = null;
    if (editExpiresAt) {
      const expiry = new Date(editExpiresAt);
      if (Number.isNaN(expiry.getTime())) {
        return toast.error("Choose a valid expiry date and time, or leave it blank for no expiry.");
      }
      const validFrom = new Date(coupon.valid_from);
      if (!Number.isNaN(validFrom.getTime()) && expiry.getTime() <= validFrom.getTime()) {
        return toast.error("Expiry must be after the coupon validity start.");
      }
      expiresAtIso = expiry.toISOString();
    }
    setSavingEdit(true);
    try {
      const { data, error: rpcError } = await (supabase as any).rpc(
        "admin_update_certificate_coupon",
        {
          p_coupon_id: coupon.id,
          p_expires_at: expiresAtIso,
          p_max_redemptions: maxRedemptions,
          p_disabled: coupon.disabled,
        },
      );
      const result = data as any;
      if (rpcError) {
        toast.error(rpcError.message);
        return;
      }
      if (!result?.ok) {
        toast.error(result?.error ?? "Could not update coupon.");
        return;
      }
      toast.success(`Coupon ${coupon.code} updated. Existing waivers remain valid.`);
      cancelEdit();
      void load(true);
    } catch (err: any) {
      toast.error(err?.message ?? "Could not update coupon.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function toggleDisabled(coupon: CouponRow) {
    setTogglingId(coupon.id);
    try {
      const { data, error: rpcError } = await (supabase as any).rpc(
        "admin_update_certificate_coupon",
        {
          p_coupon_id: coupon.id,
          p_expires_at: coupon.expires_at,
          p_max_redemptions: coupon.max_redemptions,
          p_disabled: !coupon.disabled,
        },
      );
      const result = data as any;
      if (rpcError) {
        toast.error(rpcError.message);
        return;
      }
      if (!result?.ok) {
        toast.error(result?.error ?? "Could not update coupon.");
        return;
      }
      toast.success(
        coupon.disabled
          ? `Coupon ${coupon.code} re-enabled.`
          : `Coupon ${coupon.code} disabled. Students who already redeemed it keep their waiver.`,
      );
      void load(true);
    } catch (err: any) {
      toast.error(err?.message ?? "Could not update coupon.");
    } finally {
      setTogglingId(null);
    }
  }

  const freeCount = (summary?.legacy_free ?? 0) + (summary?.policy_free ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-(--admin-text) flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-blue-500" /> Certificate Payments &amp; Coupons
          </h2>
          <p className="mt-0.5 text-xs text-(--admin-text-secondary)">
            ₹99 certificate fee applies only to students registered between 1 Jan 2027 and 31 Dec
            2027. Coupons give a 100% waiver and never create a payment. Existing waivers and
            payments are permanent for the entitlement.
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
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-medium">Could not load certificate payment data</p>
            <p>{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-(--admin-card-border) bg-(--admin-card) py-16 text-sm text-(--admin-text-muted)">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading certificate payment ledger...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <StatCard
              label="Fees collected"
              value={formatPaiseAsInr(summary?.collected_paise ?? 0)}
              hint={`${summary?.paid_cashfree ?? 0} verified Cashfree payment(s)`}
              icon={CreditCard}
              tone="emerald"
            />
            <StatCard
              label="Coupon waived"
              value={summary?.coupon_waived ?? 0}
              hint="100% waiver, no payment created"
              icon={Gift}
              tone="violet"
            />
            <StatCard
              label="Fee due (payable)"
              value={summary?.payable ?? 0}
              hint="2027 cohort awaiting payment or waiver"
              icon={Clock}
              tone="amber"
            />
            <StatCard
              label="Free certificates"
              value={freeCount}
              hint="Legacy / policy-free entitlements"
              icon={ShieldCheck}
              tone="slate"
            />
            <StatCard
              label="Duplicate review"
              value={summary?.duplicate_review_orders ?? 0}
              hint="Multiple successful payments detected"
              icon={TriangleAlert}
              tone={(summary?.duplicate_review_orders ?? 0) > 0 ? "red" : "slate"}
            />
            <StatCard
              label="Open checkout intents"
              value={summary?.open_orders ?? 0}
              hint={`${summary?.total_entitlements ?? 0} total entitlements`}
              icon={History}
              tone="blue"
            />
          </div>

          {/* ---------------------------------------------------------------- */}
          {/* Coupons                                                          */}
          {/* ---------------------------------------------------------------- */}
          <SectionCard
            title="100% Certificate Fee Waiver Coupons"
            description="Create, schedule, disable or change limits. Once redeemed, the waiver is stored permanently on the student's entitlement — expiry, disabling, or lowering the usage limit never revokes it."
            bodyClassName="p-5 space-y-5"
          >
            <form
              onSubmit={handleCreateCoupon}
              className="grid grid-cols-1 gap-3 rounded-xl border border-(--admin-card-border) bg-(--admin-page) p-4 md:grid-cols-12"
            >
              <div className="space-y-1.5 md:col-span-3">
                <Label htmlFor="cp-new-code" className="text-xs font-medium">
                  Coupon code
                </Label>
                <Input
                  id="cp-new-code"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="e.g. WELCOME100"
                  autoComplete="off"
                  maxLength={32}
                  disabled={creating}
                  className={`${INPUT_CLASSES} uppercase placeholder:normal-case`}
                />
              </div>
              <div className="space-y-1.5 md:col-span-3">
                <Label htmlFor="cp-new-expiry" className="text-xs font-medium">
                  Expires at (optional)
                </Label>
                <Input
                  id="cp-new-expiry"
                  type="datetime-local"
                  value={newExpiresAt}
                  onChange={(e) => setNewExpiresAt(e.target.value)}
                  disabled={creating}
                  className={INPUT_CLASSES}
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="cp-new-max" className="text-xs font-medium">
                  Max redemptions
                </Label>
                <Input
                  id="cp-new-max"
                  type="number"
                  min={1}
                  max={100000}
                  step={1}
                  value={newMax}
                  onChange={(e) => setNewMax(e.target.value)}
                  disabled={creating}
                  className={INPUT_CLASSES}
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="cp-new-desc" className="text-xs font-medium">
                  Note (optional)
                </Label>
                <Input
                  id="cp-new-desc"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Optional note"
                  maxLength={500}
                  disabled={creating}
                  className={INPUT_CLASSES}
                />
              </div>
              <div className="flex items-end md:col-span-2">
                <Button
                  type="submit"
                  disabled={creating}
                  className="h-9 w-full gap-1.5 bg-blue-600 text-xs text-white hover:bg-blue-700"
                >
                  {creating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Create coupon
                </Button>
              </div>
              <p className="text-[11px] text-(--admin-text-muted) md:col-span-12">
                Every coupon waives 100% of the ₹99 certificate fee (code: 3–32 characters, letters,
                numbers, hyphen or underscore). Leave expiry blank for a coupon with no expiry. A
                valid coupon sets the fee to ₹0 and no Cashfree order is created.
              </p>
            </form>

            {coupons.length === 0 ? (
              <EmptyState
                compact
                icon={Ticket}
                title="No coupons yet"
                description="Create a 100% waiver coupon above. Coupons are optional; students without one pay the ₹99 fee for 2027 registration."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-(--admin-card-border)">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-(--admin-card-border)">
                      {[
                        "Code",
                        "Status",
                        "Waiver",
                        "Used / Limit",
                        "Expires",
                        "Note",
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
                    {coupons.map((coupon) => {
                      const isEditing = editingId === coupon.id;
                      return (
                        <tr
                          key={coupon.id}
                          className="border-b border-(--admin-card-border) last:border-b-0 hover:bg-(--admin-table-hover)"
                        >
                          <td className="px-3 py-2.5">
                            <div className="font-mono text-xs font-semibold text-(--admin-text)">
                              {coupon.code}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <Pill value={coupon.effective_status} classes={COUPON_STATUS_CLASSES} />
                            {coupon.disabled && coupon.disabled_at && (
                              <div className="mt-1 text-[10px] text-(--admin-text-muted)">
                                since {formatDateTime(coupon.disabled_at)}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-xs text-(--admin-text-secondary)">
                            {coupon.waiver_percent}% (₹0)
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-xs text-(--admin-text-secondary)">
                            {isEditing ? (
                              <Input
                                type="number"
                                min={1}
                                max={100000}
                                step={1}
                                value={editMax}
                                onChange={(e) => setEditMax(e.target.value)}
                                disabled={savingEdit}
                                className={`${INPUT_CLASSES} h-8 w-24`}
                                aria-label={`Max redemptions for ${coupon.code}`}
                              />
                            ) : (
                              <>
                                <span className="font-semibold text-(--admin-text)">
                                  {coupon.redemption_count}
                                </span>{" "}
                                / {coupon.max_redemptions}
                              </>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-xs text-(--admin-text-secondary)">
                            {isEditing ? (
                              <Input
                                type="datetime-local"
                                value={editExpiresAt}
                                onChange={(e) => setEditExpiresAt(e.target.value)}
                                disabled={savingEdit}
                                className={`${INPUT_CLASSES} h-8 w-52`}
                                aria-label={`Expiry for ${coupon.code}`}
                              />
                            ) : coupon.expires_at ? (
                              formatDateTime(coupon.expires_at)
                            ) : (
                              "No expiry"
                            )}
                          </td>
                          <td className="max-w-[240px] whitespace-normal break-words px-3 py-2.5 text-xs text-(--admin-text-muted)">
                            {coupon.description?.trim() ? coupon.description : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            <div className="flex items-center gap-1.5">
                              {isEditing ? (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-7 gap-1 bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700"
                                    disabled={savingEdit}
                                    onClick={() => void saveEdit(coupon)}
                                  >
                                    {savingEdit ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Check className="h-3 w-3" />
                                    )}
                                    Save
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 gap-1 border-(--admin-input-border) px-2 text-xs text-(--admin-text-secondary)"
                                    disabled={savingEdit}
                                    onClick={cancelEdit}
                                  >
                                    <X className="h-3 w-3" /> Cancel
                                  </Button>
                                </>
                              ) : (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 gap-1 border-(--admin-input-border) px-2 text-xs text-(--admin-text-secondary)"
                                    onClick={() => startEdit(coupon)}
                                  >
                                    <Pencil className="h-3 w-3" /> Edit
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className={`h-7 gap-1 px-2 text-xs ${
                                      coupon.disabled
                                        ? "border-emerald-200 text-emerald-700"
                                        : "border-red-200 text-red-700"
                                    }`}
                                    disabled={togglingId === coupon.id}
                                    onClick={() => void toggleDisabled(coupon)}
                                  >
                                    {togglingId === coupon.id ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : coupon.disabled ? (
                                      <Check className="h-3 w-3" />
                                    ) : (
                                      <Ban className="h-3 w-3" />
                                    )}
                                    {coupon.disabled ? "Enable" : "Disable"}
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {/* ---------------------------------------------------------------- */}
          {/* Entitlements                                                     */}
          {/* ---------------------------------------------------------------- */}
          <SectionCard
            title="Certificate Entitlements (Financial Snapshot)"
            description="One immutable entitlement per internship. The list price, waiver and settlement source are derived server-side from registration date and verified events."
            bodyClassName="p-0"
          >
            {entitlements.length === 0 ? (
              <EmptyState
                compact
                icon={ShieldCheck}
                title="No entitlements yet"
                description="Entitlements are created automatically for each internship."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-(--admin-card-border)">
                      {[
                        "Student",
                        "Internship ID",
                        "Cohort",
                        "List",
                        "Discount",
                        "Payable",
                        "Paid",
                        "Status / source",
                        "Coupon / reference",
                        "Settled",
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
                    {entitlements.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-(--admin-card-border) last:border-b-0 hover:bg-(--admin-table-hover)"
                      >
                        <td className="px-3 py-2.5">
                          <div className="text-xs font-medium text-(--admin-text)">
                            {row.student_name ?? "—"}
                          </div>
                          <div className="text-[11px] text-(--admin-text-muted)">
                            {row.student_email ?? ""}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-(--admin-text-secondary)">
                          {row.internship_code ?? row.internship_id.slice(0, 8)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-(--admin-text-secondary)">
                          {row.cohort === "2027" ? "2027 (paid)" : "Legacy (free)"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-(--admin-text-secondary)">
                          {formatPaiseAsInr(row.list_amount_paise)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-(--admin-text-secondary)">
                          {formatPaiseAsInr(row.discount_paise)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-(--admin-text-secondary)">
                          {formatPaiseAsInr(row.amount_payable_paise)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs font-medium text-(--admin-text)">
                          {formatPaiseAsInr(row.amount_paid_paise)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-col gap-1">
                            <span
                              className={`inline-flex w-fit items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                                row.status === "settled"
                                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                  : "bg-amber-50 text-amber-700 ring-amber-200"
                              }`}
                            >
                              {row.status === "settled" ? "Settled" : "Payable"}
                            </span>
                            <span className="text-[11px] text-(--admin-text-muted)">
                              {row.settlement_source
                                ? (SOURCE_LABELS[row.settlement_source] ?? row.settlement_source)
                                : "Awaiting payment or waiver"}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-(--admin-text-secondary)">
                          {row.coupon_code && (
                            <div>
                              Coupon{" "}
                              <span className="font-mono font-semibold text-(--admin-text)">
                                {row.coupon_code}
                              </span>
                            </div>
                          )}
                          {row.payment_reference && (
                            <div className="break-all font-mono">{row.payment_reference}</div>
                          )}
                          {row.latest_order_status && (
                            <div className="mt-0.5 text-[10px] text-(--admin-text-muted)">
                              Latest order: {row.latest_order_status.replace(/_/g, " ")}
                            </div>
                          )}
                          {!row.coupon_code &&
                            !row.payment_reference &&
                            !row.latest_order_status && <span>—</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-(--admin-text-muted)">
                          {formatDateTime(row.settled_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {/* ---------------------------------------------------------------- */}
          {/* Orders                                                           */}
          {/* ---------------------------------------------------------------- */}
          <SectionCard
            title="Cashfree Payment Orders"
            description="Only orders created after all tasks are verified are listed here. A verified PAYMENT_SUCCESS webhook settles the entitlement exactly once; later successful payments are flagged for manual refund review."
            bodyClassName="p-0"
          >
            {orders.length === 0 ? (
              <EmptyState
                compact
                icon={CreditCard}
                title="No Cashfree payment orders"
                description="No student has started a Cashfree certificate payment yet. Coupon-waived certificates never create orders."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-(--admin-card-border)">
                      {[
                        "Merchant order",
                        "Cashfree order / payment",
                        "Amount",
                        "Status",
                        "Provider status",
                        "Failure / note",
                        "Created",
                        "Paid",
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
                    {orders.map((order) => (
                      <tr
                        key={order.id}
                        className="border-b border-(--admin-card-border) last:border-b-0 hover:bg-(--admin-table-hover)"
                      >
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-(--admin-text-secondary)">
                          {order.merchant_order_id}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-(--admin-text-secondary)">
                          <div>{order.cf_order_id ?? "—"}</div>
                          {order.cf_payment_id && (
                            <div className="text-(--admin-text-muted)">{order.cf_payment_id}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-(--admin-text)">
                          {formatPaiseAsInr(order.amount_paise)}
                          {order.paid_amount_paise != null &&
                            order.paid_amount_paise !== order.amount_paise && (
                              <div className="text-[10px] text-red-600">
                                paid {formatPaiseAsInr(order.paid_amount_paise)}
                              </div>
                            )}
                        </td>
                        <td className="px-3 py-2.5">
                          <Pill value={order.status} classes={ORDER_STATUS_CLASSES} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-(--admin-text-muted)">
                          {order.provider_status ?? "—"}
                        </td>
                        <td className="max-w-[220px] px-3 py-2.5 text-[11px] text-(--admin-text-muted)">
                          {order.failure_code && (
                            <div className="font-mono">{order.failure_code}</div>
                          )}
                          {order.failure_reason && (
                            <div className="break-words">{order.failure_reason}</div>
                          )}
                          {!order.failure_code && !order.failure_reason && <span>—</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-(--admin-text-muted)">
                          {formatDateTime(order.created_at)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-(--admin-text-muted)">
                          {formatDateTime(order.paid_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {/* ---------------------------------------------------------------- */}
          {/* Events                                                           */}
          {/* ---------------------------------------------------------------- */}
          <SectionCard
            title="Cashfree Webhook Event Ledger"
            description="Append-only record of signature-verified webhook deliveries. Duplicate deliveries are deduped by key; only a verified SUCCESS event with matching order, currency and amount settles a payable entitlement."
            bodyClassName="p-0"
          >
            {events.length === 0 ? (
              <EmptyState
                compact
                icon={BadgeCheck}
                title="No webhook events yet"
                description="Events appear here after Cashfree delivers signed webhook notifications to /api/webhooks/cashfree."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-(--admin-card-border)">
                      {[
                        "Received",
                        "Event type",
                        "Outcome",
                        "Merchant order",
                        "Cashfree payment",
                        "Payment status",
                        "Amount",
                        "Processed",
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
                    {events.map((event) => (
                      <tr
                        key={event.id}
                        className="border-b border-(--admin-card-border) last:border-b-0 hover:bg-(--admin-table-hover)"
                      >
                        <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-(--admin-text-muted)">
                          {formatDateTime(event.received_at)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-(--admin-text-secondary)">
                          {event.event_type ?? "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <Pill value={event.outcome} classes={OUTCOME_CLASSES} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-(--admin-text-secondary)">
                          {event.merchant_order_id ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-(--admin-text-secondary)">
                          {event.cf_payment_id ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-(--admin-text-secondary)">
                          {event.payment_status ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-(--admin-text-secondary)">
                          {event.amount_paise != null
                            ? `${formatPaiseAsInr(event.amount_paise)} ${event.currency ?? ""}`.trim()
                            : "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-(--admin-text-muted)">
                          {formatDateTime(event.processed_at)}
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
    </div>
  );
}
