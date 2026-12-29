/**
 * Client-safe helpers for displaying certificate fee / waiver amounts.
 * Financial truth always comes from the server-side entitlement snapshot.
 */

export function formatPaiseAsInr(paise: number | null | undefined): string {
  const numeric = Number(paise);
  const value = Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : 0;
  const hasFraction = value % 100 !== 0;
  return `₹${(value / 100).toLocaleString("en-IN", {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export type CertificateSettlementSource =
  "legacy_free" | "policy_free" | "coupon" | "cashfree_payment" | null;

export interface CertificatePaymentState {
  entitlement_id: string;
  internship_id: string;
  cohort: "legacy" | "2027" | string;
  pricing_policy_id: string;
  list_amount_paise: number;
  discount_paise: number;
  amount_payable_paise: number;
  amount_paid_paise: number;
  currency: string;
  status: "payable" | "settled";
  settlement_source: CertificateSettlementSource;
  settled_at: string | null;
  coupon_code: string | null;
  coupon_redeemed_at: string | null;
  payment_reference: string | null;
  issuance_ready: boolean;
  payment_required: boolean;
  fee_waived: boolean;
  tasks_approved: number;
  tasks_required: number;
  tasks_remaining: number;
  tasks_complete: boolean;
  payment_allowed: boolean;
  checkout: {
    merchant_order_id: string;
    payment_session_id: string;
    amount_paise: number;
    currency: string;
    expires_at: string | null;
  } | null;
  server_time: string;
}
