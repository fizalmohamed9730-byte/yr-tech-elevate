/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase RPC payloads are validated by the database functions; responses are narrowed below. */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  CERTIFICATE_COHORT_UNAVAILABLE_MESSAGE,
  resolveCertificateCohort,
} from "@/lib/certificate-cohort";
import {
  CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED,
  certificatePaymentReleaseUnavailable,
} from "@/lib/certificate-payment-release";
import {
  buildCashfreeNotifyUrl,
  buildCashfreeOrderPayload,
  buildCertificateReturnUrl,
  CashfreeApiError,
  CashfreeConfigError,
  createCashfreeOrder,
  loadCashfreeConfig,
  reconcileCashfreeOrder,
  resolveAppOrigin,
} from "@/lib/cashfree.server";

function logRpcError(scope: string, error: unknown) {
  const err = error as { code?: string; message?: string } | null;
  console.error(`[${scope}]`, {
    code: err?.code ?? "unknown",
    message: err?.message ?? "unknown error",
  });
}

/**
 * Defense-in-depth cohort check for every payment server function.
 *
 * The cohort is derived exclusively from the caller's own internship row's
 * original server-set created_at, never from profiles.created_at, browser
 * supplied dates, roles, or amounts. Only a verified 2027 paid cohort may reach
 * entitlement, coupon, order, reconciliation, or Cashfree code. Legacy
 * (pre-2027) and post-2027 cohorts are refused before any payment RPC/Cashfree
 * call. Missing, malformed or unverifiable timestamps return a recoverable
 * eligibility error instead of granting free or paid access.
 */
async function loadTrustedCertificateCohort(
  context: { supabase: any; userId: string },
  internshipId: string,
): Promise<{ ok: true; paid2027: boolean } | { ok: false }> {
  const { data, error } = await context.supabase
    .from("internships")
    .select("created_at")
    .eq("id", internshipId)
    .eq("student_id", context.userId)
    .maybeSingle();

  if (error) {
    logRpcError("certificateCohort.internship", error);
    return { ok: false };
  }

  const cohort = resolveCertificateCohort((data as { created_at?: unknown } | null)?.created_at);
  if (!cohort.ok) {
    console.error("[certificateCohort.internship]", {
      internshipId,
      found: Boolean(data),
      reason: cohort.errorCode,
    });
    return { ok: false };
  }

  return { ok: true, paid2027: cohort.cohort === "2027" };
}

function cohortUnavailableResult() {
  return {
    ok: false as const,
    error_code: "COHORT_UNAVAILABLE",
    error: CERTIFICATE_COHORT_UNAVAILABLE_MESSAGE,
  };
}

function paymentNotApplicableResult() {
  return {
    ok: false as const,
    error_code: "PAYMENT_NOT_APPLICABLE",
    error: "No certificate fee applies to your registration cohort.",
  };
}

const internshipIdSchema = z.object({
  internshipId: z.string().uuid(),
});

/**
 * Read the authenticated student's own certificate fee / entitlement state.
 * The database derives auth.uid() from the user-scoped Supabase client; the
 * browser cannot choose a student id, amount, status or settlement source.
 */
export const getMyCertificatePaymentState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(internshipIdSchema)
  .handler(async ({ context, data }) => {
    const cohort = await loadTrustedCertificateCohort(context, data.internshipId);
    if (!cohort.ok) return cohortUnavailableResult();
    if (!cohort.paid2027) return paymentNotApplicableResult();
    if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED) {
      return certificatePaymentReleaseUnavailable();
    }

    const { data: result, error } = await (context.supabase as any).rpc(
      "get_my_certificate_payment_state",
      { p_internship_id: data.internshipId },
    );

    if (error) {
      logRpcError("getMyCertificatePaymentState", error);
      return {
        ok: false as const,
        error_code: "STATE_UNAVAILABLE",
        error: "Could not load your certificate fee status. Please try again.",
      };
    }

    return { ok: true as const, state: result as Record<string, any> };
  });

/**
 * Redeem a 100% certificate-fee waiver coupon for the caller's own payable
 * entitlement. No Cashfree order is created for a coupon-covered certificate.
 */
export const applyCertificateCoupon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      internshipId: z.string().uuid(),
      couponCode: z.string().trim().min(1).max(64),
    }),
  )
  .handler(async ({ context, data }) => {
    const cohort = await loadTrustedCertificateCohort(context, data.internshipId);
    if (!cohort.ok) return cohortUnavailableResult();
    if (!cohort.paid2027) return paymentNotApplicableResult();
    if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED) {
      return certificatePaymentReleaseUnavailable({ couponDeferred: true });
    }

    const { data: result, error } = await (context.supabase as any).rpc(
      "apply_certificate_coupon",
      {
        p_internship_id: data.internshipId,
        p_coupon_code: data.couponCode,
      },
    );

    if (error) {
      logRpcError("applyCertificateCoupon", error);
      return {
        ok: false as const,
        error_code: "COUPON_FAILED",
        error: "We could not apply that coupon right now. Please try again.",
      };
    }

    return result as Record<string, any>;
  });

/**
 * Create (or reuse) a local payment order intent, then call Cashfree POST
 * /orders from the server and attach the provider payment session. The
 * browser only receives the payment_session_id and Cashfree mode needed by
 * hosted checkout; it never receives Cashfree credentials or an amount choice.
 */
export const createCertificatePaymentOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(internshipIdSchema)
  .handler(async ({ context, data }) => {
    // Free cohorts (legacy / post-2027) are refused BEFORE loading Cashfree
    // configuration or preparing a local order, so no Cashfree API, order
    // intent, or payment configuration is ever touched for them.
    const cohort = await loadTrustedCertificateCohort(context, data.internshipId);
    if (!cohort.ok) return cohortUnavailableResult();
    if (!cohort.paid2027) return paymentNotApplicableResult();
    if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED) {
      return certificatePaymentReleaseUnavailable();
    }

    // Load and validate provider configuration BEFORE any local payment order
    // intent is prepared. Missing configuration must never leave an orphaned
    // 'creating' row that temporarily blocks the student from retrying.
    let config: ReturnType<typeof loadCashfreeConfig>;
    try {
      config = loadCashfreeConfig(process.env);
    } catch (error) {
      if (error instanceof CashfreeConfigError) {
        console.error(
          "[createCertificatePaymentOrder] Cashfree not configured:",
          error.missing.join(", "),
        );
      } else {
        logRpcError("createCertificatePaymentOrder.config", error);
      }
      return {
        ok: false as const,
        error_code: "PAYMENTS_NOT_CONFIGURED",
        error:
          "Online certificate payments are not configured yet. If you have a waiver coupon, apply it above; otherwise please contact support.",
      };
    }

    // Resolve and validate the callback origin before creating any local order
    // intent. Production must explicitly configure the canonical origin.
    let origin: string;
    try {
      origin = resolveAppOrigin(getRequest(), process.env);
    } catch (error) {
      if (error instanceof CashfreeConfigError) {
        console.error(
          "[createCertificatePaymentOrder] Cashfree origin not configured:",
          error.missing.join(", "),
        );
      } else {
        logRpcError("createCertificatePaymentOrder.origin", error);
      }
      return {
        ok: false as const,
        error_code: "PAYMENTS_NOT_CONFIGURED",
        error:
          "Online certificate payments are not configured for this site yet. If you have a waiver coupon, apply it above; otherwise please contact support.",
      };
    }

    const { data: prepared, error: prepareError } = await (context.supabase as any).rpc(
      "prepare_certificate_payment_order",
      { p_internship_id: data.internshipId },
    );

    if (prepareError) {
      logRpcError("createCertificatePaymentOrder.prepare", prepareError);
      return {
        ok: false as const,
        error_code: "PAYMENT_PREPARE_FAILED",
        error: "Could not start the certificate payment. Please try again.",
      };
    }

    const prep = prepared as any;
    if (!prep?.ok) {
      const blocked = prep?.error_code === "TASKS_INCOMPLETE";
      return {
        ok: false as const,
        error_code: prep?.error_code ?? "PAYMENT_NOT_AVAILABLE",
        error: prep?.error ?? "The certificate fee is not payable right now.",
        retryable: prep?.retryable === true,
        ...(blocked
          ? {
              approved_tasks: prep?.approved_tasks ?? null,
              required_tasks: prep?.required_tasks ?? null,
              remaining_tasks: prep?.remaining_tasks ?? null,
            }
          : {}),
      };
    }

    const order = prep.order ?? {};
    const merchantOrderId = String(order.merchant_order_id ?? "");
    if (!/^[A-Za-z0-9_-]{3,45}$/.test(merchantOrderId)) {
      logRpcError("createCertificatePaymentOrder.prepare", new Error("invalid merchant order id"));
      return {
        ok: false as const,
        error_code: "PAYMENT_PREPARE_FAILED",
        error: "Could not start the certificate payment. Please try again.",
      };
    }

    // An unexpired session already created by this student can be reopened
    // without calling Cashfree again.
    if (prep.reused === true && order.payment_session_id) {
      return {
        ok: true as const,
        reused: true,
        mode: config.mode,
        order: {
          merchant_order_id: merchantOrderId,
          payment_session_id: String(order.payment_session_id),
          amount_paise: Number(order.amount_paise),
          currency: "INR",
          expires_at: order.expires_at ?? null,
        },
      };
    }

    const failLocalOrder = async (reason: string) => {
      try {
        const { error } = await (supabaseAdmin as any).rpc(
          "fail_certificate_payment_order_creation",
          {
            p_merchant_order_id: merchantOrderId,
            p_reason: reason,
          },
        );
        if (error) logRpcError("createCertificatePaymentOrder.failLocalOrder", error);
      } catch (error) {
        logRpcError("createCertificatePaymentOrder.failLocalOrder", error);
      }
    };

    if (prep.reused !== true && order.payment_session_id) {
      // Defensive: never checkout an order that the database did not confirm
      // as an unexpired reusable local intent.
      return {
        ok: false as const,
        error_code: "PAYMENT_SESSION_INVALID",
        error: "The payment session could not be verified. Please try again.",
      };
    }

    try {
      const { data: profileData, error: profileError } = await supabaseAdmin
        .from("profiles")
        .select("full_name, email, phone")
        .eq("id", context.userId)
        .maybeSingle();

      if (profileError) {
        logRpcError("createCertificatePaymentOrder.profile", profileError);
        await failLocalOrder("Student profile lookup failed before Cashfree order creation.");
        return {
          ok: false as const,
          error_code: "PROFILE_UNAVAILABLE",
          error: "Could not load your profile to start the payment. Please try again.",
        };
      }

      const profile = (profileData ?? {}) as any;
      const notifyUrl = buildCashfreeNotifyUrl(origin);

      const payload = buildCashfreeOrderPayload({
        merchantOrderId,
        amountPaise: Number(order.amount_paise),
        currency: String(order.currency ?? "INR"),
        customer: {
          studentId: context.userId,
          fullName: profile.full_name,
          email: profile.email,
          phone: profile.phone,
        },
        returnUrl: buildCertificateReturnUrl(origin),
        ...(notifyUrl ? { notifyUrl } : {}),
      });

      let created: Awaited<ReturnType<typeof createCashfreeOrder>>;
      try {
        created = await createCashfreeOrder(config, payload);
      } catch (error) {
        const apiError = error instanceof CashfreeApiError ? error : null;
        console.error("[createCertificatePaymentOrder] Cashfree order failed:", {
          status: apiError?.status ?? null,
          providerCode: apiError?.providerCode ?? null,
        });
        await failLocalOrder(
          apiError
            ? `Cashfree order creation failed${apiError.providerCode ? ` (${apiError.providerCode})` : ""}.`
            : "Cashfree order creation failed.",
        );
        return {
          ok: false as const,
          error_code: "CASHFREE_ORDER_FAILED",
          error:
            "The payment provider could not start a checkout session. Please try again in a moment.",
        };
      }

      const fallbackExpiry = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      const expiresAt = created.expiresAt ?? fallbackExpiry;

      const { data: attached, error: attachError } = await (supabaseAdmin as any).rpc(
        "attach_certificate_payment_order",
        {
          p_merchant_order_id: merchantOrderId,
          p_cf_order_id: created.cfOrderId,
          p_payment_session_id: created.paymentSessionId,
          p_expires_at: expiresAt,
          p_provider_status: created.orderStatus,
        },
      );

      if (attachError) {
        logRpcError("createCertificatePaymentOrder.attach", attachError);
        await failLocalOrder("Cashfree order session could not be attached (database error).");
        return {
          ok: false as const,
          error_code: "PAYMENT_ATTACH_FAILED",
          error: "The payment session could not be saved. Please try again.",
        };
      }

      const attach = attached as any;
      if (!attach?.ok) {
        return {
          ok: false as const,
          error_code: attach?.error_code ?? "PAYMENT_ATTACH_FAILED",
          error: attach?.error ?? "The payment session is no longer available. Please try again.",
        };
      }

      const saved = attach.order ?? {};
      if (
        saved.payment_session_id !== created.paymentSessionId ||
        saved.merchant_order_id !== merchantOrderId
      ) {
        logRpcError("createCertificatePaymentOrder.verify", new Error("attached order mismatch"));
        return {
          ok: false as const,
          error_code: "PAYMENT_ATTACH_FAILED",
          error: "The payment session could not be verified. Please try again.",
        };
      }

      return {
        ok: true as const,
        reused: false,
        mode: config.mode,
        order: {
          merchant_order_id: saved.merchant_order_id,
          payment_session_id: saved.payment_session_id,
          amount_paise: Number(saved.amount_paise),
          currency: "INR",
          expires_at: saved.expires_at ?? expiresAt,
        },
      };
    } catch (error) {
      logRpcError("createCertificatePaymentOrder.unexpected", error);
      await failLocalOrder("Unexpected server error before Cashfree checkout could start.");
      return {
        ok: false as const,
        error_code: "CASHFREE_ORDER_FAILED",
        error: "The payment could not be started right now. Please try again in a moment.",
      };
    }
  });

const reconcilePaymentSchema = z.object({
  internshipId: z.string().uuid(),
  merchantOrderId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,45}$/)
    .optional()
    .or(z.literal("")),
});

/**
 * Reconcile a student's own checkout return against Cashfree's genuine
 * GET /orders/{order_id} API. The browser-supplied order id is only a lookup
 * hint: the local order must belong to the authenticated student's internship,
 * and Cashfree must confirm exact ownership, order id, amount, currency and
 * PAID status plus a matching successful payment. Verified facts enter through
 * the same append-only ledger/idempotent settlement path as webhooks.
 */
export const reconcileCertificatePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(reconcilePaymentSchema)
  .handler(async ({ context, data }) => {
    const cohort = await loadTrustedCertificateCohort(context, data.internshipId);
    if (!cohort.ok) return cohortUnavailableResult();
    if (!cohort.paid2027) return paymentNotApplicableResult();
    if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED) {
      return certificatePaymentReleaseUnavailable();
    }

    const readState = async () => {
      const { data: stateData, error: stateError } = await (context.supabase as any).rpc(
        "get_my_certificate_payment_state",
        { p_internship_id: data.internshipId },
      );
      if (stateError) {
        logRpcError("reconcileCertificatePayment.state", stateError);
        return null;
      }
      return (stateData ?? null) as Record<string, any> | null;
    };

    const state = await readState();
    if (!state) {
      return {
        ok: false as const,
        error_code: "STATE_UNAVAILABLE",
        error: "Could not load your certificate fee status. Please try again.",
      };
    }
    if (state.status === "settled") {
      return {
        ok: true as const,
        settled: true,
        already_settled: true,
        outcome: "already_settled",
        state,
      };
    }

    let config: ReturnType<typeof loadCashfreeConfig>;
    try {
      config = loadCashfreeConfig(process.env);
    } catch (error) {
      if (error instanceof CashfreeConfigError) {
        console.error(
          "[reconcileCertificatePayment] Cashfree not configured:",
          error.missing.join(", "),
        );
      } else {
        logRpcError("reconcileCertificatePayment.config", error);
      }
      return {
        ok: false as const,
        error_code: "PAYMENTS_NOT_CONFIGURED",
        error: "Online certificate payment verification is not configured right now.",
      };
    }

    let orderQuery = (supabaseAdmin as any)
      .from("certificate_payment_orders")
      .select("merchant_order_id, cf_order_id, amount_paise, currency, status")
      .eq("internship_id", data.internshipId)
      .eq("student_id", context.userId);
    if (data.merchantOrderId) {
      orderQuery = orderQuery.eq("merchant_order_id", data.merchantOrderId);
    }
    const { data: orderData, error: orderError } = await orderQuery
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (orderError) {
      logRpcError("reconcileCertificatePayment.order", orderError);
      return {
        ok: false as const,
        error_code: "RECONCILIATION_FAILED",
        error: "We could not verify your payment with Cashfree right now. Please try again.",
      };
    }
    if (!orderData) {
      return {
        ok: true as const,
        settled: false,
        outcome: "no_order",
        state,
      };
    }

    const localOrder = orderData as any;
    const merchantOrderId = String(localOrder.merchant_order_id ?? "");
    const amountPaise = Number(localOrder.amount_paise);
    const currency = String(localOrder.currency ?? "INR");

    let reconciled: Awaited<ReturnType<typeof reconcileCashfreeOrder>>;
    try {
      reconciled = await reconcileCashfreeOrder(config, {
        merchantOrderId,
        cfOrderId: localOrder.cf_order_id ?? null,
        amountPaise,
        currency,
        studentId: context.userId,
      });
    } catch (error) {
      if (error instanceof CashfreeApiError) {
        console.error("[reconcileCertificatePayment] provider verification failed:", {
          status: error.status,
          providerCode: error.providerCode,
          reason: error.message,
        });
      } else {
        logRpcError("reconcileCertificatePayment.verify", error);
      }
      return {
        ok: false as const,
        error_code: "RECONCILIATION_FAILED",
        error: "We could not verify your payment with Cashfree right now. Please try again.",
      };
    }

    if (!reconciled.paid || !reconciled.cfPaymentId) {
      return {
        ok: true as const,
        settled: false,
        outcome: "awaiting_provider_confirmation",
        order_status: reconciled.orderStatus,
        state,
      };
    }

    const dedupeKey = `cf:reconcile:${merchantOrderId}:${reconciled.cfPaymentId}`;
    const { data: ledgerData, error: ledgerError } = await (supabaseAdmin as any).rpc(
      "record_certificate_payment_event",
      {
        p_dedupe_key: dedupeKey,
        p_event_type: "PAYMENT_SUCCESS_RECONCILIATION",
        p_merchant_order_id: merchantOrderId,
        p_cf_order_id: reconciled.cfOrderId,
        p_cf_payment_id: reconciled.cfPaymentId,
        p_payment_status: "SUCCESS",
        p_amount_paise: reconciled.amountPaise,
        p_currency: reconciled.currency,
        p_payload: reconciled.evidence,
      },
    );
    if (ledgerError) {
      logRpcError("reconcileCertificatePayment.ledger", ledgerError);
      return {
        ok: false as const,
        error_code: "RECONCILIATION_FAILED",
        error: "We could not save the payment verification result right now. Please try again.",
      };
    }
    const ledger = ledgerData as any;
    if (!ledger?.ok) {
      return {
        ok: false as const,
        error_code: "RECONCILIATION_FAILED",
        error: "We could not save the payment verification result right now. Please try again.",
      };
    }

    const nextState = (await readState()) ?? state;
    const settled = nextState?.status === "settled";
    return {
      ok: true as const,
      settled,
      outcome: String(ledger.outcome ?? "unknown"),
      state: nextState,
    };
  });

const completeRegistrationSchema = z.object({
  domainId: z.string().uuid().optional(),
  duration: z.enum(["1 Month", "2 Months", "3 Months"]).optional(),
  couponCode: z.string().trim().max(64).optional().or(z.literal("")),
});

/**
 * Shared post-signup completion used by BOTH /auth and /apply.
 *
 * The signup database trigger normally creates the profile, role and
 * internship. If the account is authenticated but has no internship yet, this
 * function creates exactly one for the caller using the domain/duration from
 * the signup form. It then optionally applies a coupon through the same
 * user-scoped RPC as the dashboard. A bad coupon never rolls back or blocks
 * registration; the student can apply a coupon later from the dashboard.
 */
export const completeStudentRegistration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(completeRegistrationSchema)
  .handler(async ({ context, data }) => {
    const userId = context.userId;

    const { data: profileData, error: profileError } = await context.supabase
      .from("profiles")
      .select("id, duration, selected_domain, internship_id")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) {
      logRpcError("completeStudentRegistration.profile", profileError);
      return {
        ok: false as const,
        error_code: "PROFILE_UNAVAILABLE",
        error:
          "Your account was created, but enrollment is still being prepared. Please refresh your dashboard.",
      };
    }
    if (!profileData) {
      return {
        ok: false as const,
        error_code: "PROFILE_NOT_READY",
        error:
          "Your account was created, but enrollment is still being prepared. Please refresh your dashboard.",
      };
    }
    const profile = profileData as any;

    let internshipId: string | null = null;
    let internshipRegisteredAt: unknown = null;
    const { data: existing, error: existingError } = await context.supabase
      .from("internships")
      .select("id, created_at")
      .eq("student_id", userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existingError) {
      logRpcError("completeStudentRegistration.internshipLookup", existingError);
      return {
        ok: false as const,
        error_code: "ENROLLMENT_LOOKUP_FAILED",
        error:
          "Your account was created, but enrollment could not be loaded yet. Please refresh your dashboard.",
      };
    }
    if (existing?.id) {
      internshipId = String(existing.id);
      internshipRegisteredAt = (existing as any).created_at;
    }

    if (!internshipId) {
      const domainId = data.domainId ?? profile.selected_domain ?? null;
      if (!domainId || !z.string().uuid().safeParse(domainId).success) {
        return {
          ok: false as const,
          error_code: "ENROLLMENT_NOT_READY",
          error:
            "Your account was created, but enrollment is still being prepared. Please refresh your dashboard.",
        };
      }

      const { data: domain, error: domainError } = await context.supabase
        .from("domains")
        .select("id")
        .eq("id", domainId)
        .eq("active", true)
        .maybeSingle();

      if (domainError) {
        logRpcError("completeStudentRegistration.domain", domainError);
        return {
          ok: false as const,
          error_code: "ENROLLMENT_LOOKUP_FAILED",
          error:
            "Your account was created, but enrollment could not be completed yet. Please contact support.",
        };
      }
      if (!domain) {
        return {
          ok: false as const,
          error_code: "INVALID_DOMAIN",
          error:
            "Your account was created, but the selected domain is not available. Please contact support.",
        };
      }

      const allowedDurations = ["1 Month", "2 Months", "3 Months"] as const;
      const durationCandidate = data.duration ?? profile.duration ?? "1 Month";
      const duration = (allowedDurations as readonly string[]).includes(String(durationCandidate))
        ? String(durationCandidate)
        : "1 Month";

      // Service-role fallback only creates the caller's own first internship
      // when the signup trigger did not create one. The row's server-set
      // created_at is the authoritative original registration timestamp.
      const { data: created, error: createError } = await supabaseAdmin
        .from("internships")
        .insert({
          student_id: userId,
          domain_id: domainId,
          duration,
          status: "active",
          started_at: new Date().toISOString(),
        })
        .select("id, created_at")
        .single();

      if (createError || !created?.id) {
        logRpcError("completeStudentRegistration.createInternship", createError);
        return {
          ok: false as const,
          error_code: "ENROLLMENT_CREATE_FAILED",
          error:
            "Your account was created, but enrollment could not be completed yet. Please contact support.",
        };
      }
      internshipId = String(created.id);
      internshipRegisteredAt = (created as any).created_at;

      const { error: updateProfileError } = await supabaseAdmin
        .from("profiles")
        .update({
          internship_id: internshipId,
          duration,
          selected_domain: domainId,
        })
        .eq("id", userId);
      if (updateProfileError) {
        logRpcError("completeStudentRegistration.updateProfile", updateProfileError);
      }
    }

    // Only the 2027 paid cohort may touch entitlement/coupon RPCs. Derive the
    // cohort from the internship row's original created_at; never from the
    // profile timestamp. Legacy (pre-2027) and post-2027 registrations are free:
    // complete enrollment without calling any payment API or requiring the new
    // payment migrations. An unverifiable timestamp is a recoverable error.
    const registrationCohort = resolveCertificateCohort(internshipRegisteredAt);
    if (!registrationCohort.ok) {
      return cohortUnavailableResult();
    }
    const mayUseCertificatePayments = registrationCohort.cohort === "2027";

    let state: Record<string, any> | null = null;
    let coupon: Record<string, any> | null = null;
    const couponCode = String(data.couponCode ?? "").trim();

    if (mayUseCertificatePayments) {
      if (!CERTIFICATE_2027_PAYMENT_RELEASE_ENABLED) {
        // Registration completes, but no payment RPC or coupon redemption is
        // attempted while the verified payment release is not available.
        if (couponCode) {
          coupon = certificatePaymentReleaseUnavailable({ couponDeferred: true });
        }
      } else {
        const { data: initialState, error: stateError } = await (context.supabase as any).rpc(
          "get_my_certificate_payment_state",
          { p_internship_id: internshipId },
        );
        if (stateError) {
          logRpcError("completeStudentRegistration.initialState", stateError);
        } else {
          state = (initialState ?? null) as Record<string, any> | null;
        }

        if (couponCode) {
          const { data: couponResult, error: couponError } = await (context.supabase as any).rpc(
            "apply_certificate_coupon",
            {
              p_internship_id: internshipId,
              p_coupon_code: couponCode,
            },
          );

          if (couponError) {
            logRpcError("completeStudentRegistration.applyCoupon", couponError);
            coupon = {
              ok: false,
              error_code: "COUPON_FAILED",
              error:
                "We could not check that coupon right now. You can try it again from the Certificate tab.",
            };
          } else {
            coupon = (couponResult ?? null) as Record<string, any> | null;
            if (coupon?.state) {
              state = coupon.state as Record<string, any>;
            }
          }
        }
      }
    } else if (couponCode) {
      // Free cohorts do not need or accept coupons; this only suppresses the
      // misleading "coupon could not be applied" notice on signup.
      coupon = {
        ok: false,
        error_code: "PAYMENT_NOT_APPLICABLE",
        error: "No certificate fee or coupon applies to your registration cohort.",
      };
    }

    return {
      ok: true as const,
      internship_id: internshipId,
      state,
      coupon,
    };
  });
