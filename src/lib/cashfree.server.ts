/* eslint-disable @typescript-eslint/no-explicit-any -- Cashfree responses and webhook payloads are validated at runtime before use. */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Server-only Cashfree Payment Gateway helpers.
 *
 * This module intentionally has no Supabase or framework imports so it can be
 * unit tested in isolation. Never import it from browser code: it handles the
 * Cashfree secret key and webhook signatures.
 */

export const CASHFREE_API_VERSION = "2025-01-01" as const;
export const CASHFREE_SANDBOX_BASE_URL = "https://sandbox.cashfree.com/pg";
export const CASHFREE_PRODUCTION_BASE_URL = "https://api.cashfree.com/pg";
export const CASHFREE_CHECKOUT_SCRIPT_URL = "https://sdk.cashfree.com/js/v3/cashfree.js";
export const CERTIFICATE_FEE_PAISE = 9900;
export const CERTIFICATE_FEE_CURRENCY = "INR";
export const CANONICAL_PRODUCTION_ORIGIN = "https://www.yrnovatech.in";

export type CashfreeMode = "sandbox" | "production";

export interface CashfreeConfig {
  appId: string;
  secretKey: string;
  mode: CashfreeMode;
  baseUrl: string;
  apiVersion: typeof CASHFREE_API_VERSION;
}

export class CashfreeConfigError extends Error {
  readonly missing: string[];

  constructor(message: string, missing: string[] = []) {
    super(message);
    this.name = "CashfreeConfigError";
    this.missing = missing;
  }
}

export class CashfreeApiError extends Error {
  readonly status: number | null;
  readonly providerCode: string | null;

  constructor(
    message: string,
    options: { status?: number | null; providerCode?: string | null } = {},
  ) {
    super(message);
    this.name = "CashfreeApiError";
    this.status = options.status ?? null;
    this.providerCode = options.providerCode ?? null;
  }
}

function cleanEnvValue(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isCashfreeMode(value: unknown): value is CashfreeMode {
  return value === "sandbox" || value === "production";
}

/**
 * Load and validate Cashfree configuration. Fails closed when any required
 * variable is missing or CASHFREE_ENV is not exactly sandbox/production.
 * Error messages list variable names only and never include secret values.
 */
export function loadCashfreeConfig(
  env: Record<string, string | undefined> = process.env,
): CashfreeConfig {
  const appId = cleanEnvValue(env.CASHFREE_APP_ID);
  const secretKey = cleanEnvValue(env.CASHFREE_SECRET_KEY);
  const modeRaw = cleanEnvValue(env.CASHFREE_ENV).toLowerCase();

  const missing: string[] = [];
  if (!appId) missing.push("CASHFREE_APP_ID");
  if (!secretKey) missing.push("CASHFREE_SECRET_KEY");
  if (!modeRaw) missing.push("CASHFREE_ENV");

  if (missing.length > 0) {
    throw new CashfreeConfigError(
      `Cashfree payments are not configured. Missing: ${missing.join(", ")}.`,
      missing,
    );
  }

  if (!isCashfreeMode(modeRaw)) {
    throw new CashfreeConfigError("CASHFREE_ENV must be exactly 'sandbox' or 'production'.", [
      "CASHFREE_ENV",
    ]);
  }

  // Fail closed if deployment environment and credential mode disagree. A
  // Vercel Preview deployment (even one pointed at production-like data) must
  // never be able to create live Cashfree orders, and Production must never
  // silently serve sandbox checkout.
  const deploymentEnv = cleanEnvValue(env.VERCEL_ENV).toLowerCase();
  if (deploymentEnv === "production" && modeRaw !== "production") {
    throw new CashfreeConfigError(
      "Production deployments must use live Cashfree credentials (CASHFREE_ENV=production).",
      ["CASHFREE_ENV"],
    );
  }
  if (deploymentEnv === "preview" && modeRaw !== "sandbox") {
    throw new CashfreeConfigError(
      "Preview deployments must use Cashfree sandbox credentials (CASHFREE_ENV=sandbox).",
      ["CASHFREE_ENV"],
    );
  }

  return {
    appId,
    secretKey,
    mode: modeRaw,
    baseUrl: modeRaw === "production" ? CASHFREE_PRODUCTION_BASE_URL : CASHFREE_SANDBOX_BASE_URL,
    apiVersion: CASHFREE_API_VERSION,
  };
}

/** The webhook endpoint only needs the client secret, but still fails closed. */
export function getCashfreeWebhookSecret(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const secret = cleanEnvValue(env.CASHFREE_SECRET_KEY);
  return secret || null;
}

export function getCashfreeMode(
  env: Record<string, string | undefined> = process.env,
): CashfreeMode | null {
  const mode = cleanEnvValue(env.CASHFREE_ENV).toLowerCase();
  return isCashfreeMode(mode) ? mode : null;
}

export interface CashfreeCustomerInput {
  studentId: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface CashfreeOrderPayload {
  order_id: string;
  order_amount: number;
  order_currency: "INR";
  customer_details: {
    customer_id: string;
    customer_name: string | null;
    customer_email: string | null;
    customer_phone: string;
  };
  order_meta: {
    return_url: string;
    notify_url?: string;
  };
  order_note: string;
  order_tags: Record<string, string>;
}

function sanitizeCustomerId(value: string): string {
  const cleaned = String(value ?? "").replace(/[^A-Za-z0-9]/g, "");
  return cleaned.slice(0, 50) || "yrnovatechstudent";
}

function sanitizePhone(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 7) {
    // Cashfree accepts dummy contact details when the use case does not need
    // real customer contact data. Students can update their phone later.
    return "9999999999";
  }
  if (raw.startsWith("+")) {
    return `+${digits}`.slice(0, 21);
  }
  return digits.slice(0, 20);
}

function sanitizeOptionalText(value: string | null | undefined, maxLength: number): string | null {
  const trimmed = String(value ?? "").trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Build the exact Cashfree POST /orders payload. The certificate amount is
 * always supplied in integer paise by the server-side RPC snapshot, never by
 * the browser.
 */
export function buildCashfreeOrderPayload(input: {
  merchantOrderId: string;
  amountPaise: number;
  currency: string;
  customer: CashfreeCustomerInput;
  returnUrl: string;
  notifyUrl?: string;
}): CashfreeOrderPayload {
  const merchantOrderId = String(input.merchantOrderId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{3,45}$/.test(merchantOrderId)) {
    throw new Error("Invalid certificate merchant order id.");
  }
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error("Certificate order amount must be a positive integer in paise.");
  }
  if (input.currency !== CERTIFICATE_FEE_CURRENCY) {
    throw new Error("Certificate orders must be in INR.");
  }

  const returnUrl = String(input.returnUrl ?? "").trim();
  if (!returnUrl || returnUrl.length > 250 || !isHttpUrl(returnUrl)) {
    throw new Error("Invalid Cashfree return URL.");
  }
  const notifyUrl = String(input.notifyUrl ?? "").trim();
  if (notifyUrl && (notifyUrl.length > 250 || !/^https:\/\//i.test(notifyUrl))) {
    throw new Error("Invalid Cashfree notify URL.");
  }

  const customerId = sanitizeCustomerId(input.customer.studentId);
  const payload: CashfreeOrderPayload = {
    order_id: merchantOrderId,
    order_amount: input.amountPaise / 100,
    order_currency: CERTIFICATE_FEE_CURRENCY,
    customer_details: {
      customer_id: customerId,
      customer_name: sanitizeOptionalText(input.customer.fullName, 100),
      customer_email: sanitizeOptionalText(input.customer.email, 254),
      customer_phone: sanitizePhone(input.customer.phone),
    },
    order_meta: {
      return_url: returnUrl,
      ...(notifyUrl ? { notify_url: notifyUrl } : {}),
    },
    order_note: "YR NOVATECH certificate fee",
    order_tags: {
      product: "certificate",
    },
  };
  return payload;
}

export interface CashfreeCreatedOrder {
  cfOrderId: string;
  paymentSessionId: string;
  orderStatus: string;
  expiresAt: string | null;
}

function parseJsonSafely(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function asObject(value: unknown): Record<string, any> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : null;
}

function asIdString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isSafeInteger(value) ? String(value) : String(value);
  }
  return null;
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

/**
 * Convert a rupee amount (number or decimal string) into integer paise.
 * More than two decimal places, negatives, NaN and unsafe values are rejected.
 */
export function rupeesToPaise(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    const scaled = value * 100;
    const rounded = Math.round(scaled);
    if (!Number.isSafeInteger(rounded)) return null;
    if (Math.abs(scaled - rounded) > 1e-6) return null;
    return rounded === 0 ? 0 : rounded;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/.test(trimmed)) return null;
    const [whole, fraction = ""] = trimmed.split(".");
    const paise = Number(whole) * 100 + Number(`${fraction}00`.slice(0, 2));
    return Number.isSafeInteger(paise) ? paise : null;
  }
  return null;
}

/**
 * Call Cashfree POST /orders from the server. The secret key never leaves the
 * server, and the returned order is validated against the local snapshot.
 */
export async function createCashfreeOrder(
  config: CashfreeConfig,
  payload: CashfreeOrderPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<CashfreeCreatedOrder> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  let response: Response;

  try {
    response = await fetchImpl(`${config.baseUrl}/orders`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "x-client-id": config.appId,
        "x-client-secret": config.secretKey,
        "x-api-version": config.apiVersion,
        "x-idempotency-key": payload.order_id,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (error: any) {
    throw new CashfreeApiError(
      error?.name === "AbortError"
        ? "Cashfree order creation timed out."
        : "Unable to reach Cashfree.",
      { status: null },
    );
  } finally {
    clearTimeout(timeout);
  }

  const rawText = await response.text().catch(() => "");
  const parsed = parseJsonSafely(rawText);
  const body = asObject(parsed);

  if (!response.ok) {
    const providerCode = asNonEmptyString(body?.code);
    const providerMessage = asNonEmptyString(body?.message);
    throw new CashfreeApiError(
      `Cashfree order creation failed (HTTP ${response.status})${providerCode ? `: ${providerCode}` : ""}${providerMessage ? ` - ${providerMessage.slice(0, 200)}` : ""}.`,
      { status: response.status, providerCode },
    );
  }

  if (!body) {
    throw new CashfreeApiError("Cashfree returned an unreadable order response.", {
      status: response.status,
    });
  }

  const cfOrderId = asIdString(body.cf_order_id);
  const paymentSessionId = asNonEmptyString(body.payment_session_id);
  const returnedOrderId = asIdString(body.order_id);
  const orderStatus = asNonEmptyString(body.order_status) ?? "ACTIVE";

  if (!cfOrderId || !paymentSessionId) {
    throw new CashfreeApiError("Cashfree did not return a usable payment session.", {
      status: response.status,
    });
  }
  if (returnedOrderId && returnedOrderId !== payload.order_id) {
    throw new CashfreeApiError("Cashfree returned a different order id.", {
      status: response.status,
    });
  }
  if (body.order_amount !== undefined && body.order_amount !== null) {
    const returnedPaise = rupeesToPaise(body.order_amount);
    if (returnedPaise !== Math.round(payload.order_amount * 100)) {
      throw new CashfreeApiError("Cashfree returned a different order amount.", {
        status: response.status,
      });
    }
  }
  if (
    typeof body.order_currency === "string" &&
    body.order_currency.trim().toUpperCase() !== payload.order_currency
  ) {
    throw new CashfreeApiError("Cashfree returned a different order currency.", {
      status: response.status,
    });
  }

  const expiryRaw = asNonEmptyString(body.order_expiry_time);
  const expiresAt =
    expiryRaw && Number.isFinite(Date.parse(expiryRaw)) ? new Date(expiryRaw).toISOString() : null;

  return {
    cfOrderId,
    paymentSessionId,
    orderStatus,
    expiresAt,
  };
}

/* -------------------------------------------------------------------------- */
/* Server-side order reconciliation (GET /orders/{order_id})                  */
/* -------------------------------------------------------------------------- */

export interface CashfreePaymentDetails {
  cfPaymentId: string | null;
  paymentStatus: string | null;
  amountPaise: number | null;
  currency: string | null;
}

export interface CashfreeOrderDetails {
  merchantOrderId: string | null;
  cfOrderId: string | null;
  amountPaise: number | null;
  currency: string | null;
  orderStatus: string | null;
  customerId: string | null;
  orderTags: Record<string, string> | null;
  embeddedPayments: CashfreePaymentDetails[];
}

export function parseCashfreePayment(value: unknown): CashfreePaymentDetails | null {
  const payment = asObject(value);
  if (!payment) return null;
  return {
    cfPaymentId: asIdString(payment.cf_payment_id),
    paymentStatus: asNonEmptyString(payment.payment_status)?.toUpperCase() ?? null,
    amountPaise: rupeesToPaise(payment.payment_amount),
    currency: asNonEmptyString(payment.payment_currency)?.toUpperCase() ?? null,
  };
}

export function parseCashfreeOrderResponse(value: unknown): CashfreeOrderDetails | null {
  const root = asObject(value);
  if (!root) return null;

  const customer = asObject(root.customer_details);
  const rawTags = asObject(root.order_tags);
  let orderTags: Record<string, string> | null = null;
  if (rawTags) {
    orderTags = {};
    for (const [key, raw] of Object.entries(rawTags)) {
      if (typeof raw === "string") orderTags[key] = raw;
      else if (typeof raw === "number" || typeof raw === "boolean") orderTags[key] = String(raw);
    }
  }

  const embeddedPayments: CashfreePaymentDetails[] = [];
  for (const candidate of Array.isArray(root.payments)
    ? root.payments
    : root.payment
      ? [root.payment]
      : []) {
    const parsed = parseCashfreePayment(candidate);
    if (parsed) embeddedPayments.push(parsed);
  }

  return {
    merchantOrderId: asIdString(root.order_id),
    cfOrderId: asIdString(root.cf_order_id),
    amountPaise: rupeesToPaise(root.order_amount),
    currency: asNonEmptyString(root.order_currency)?.toUpperCase() ?? null,
    orderStatus: asNonEmptyString(root.order_status)?.toUpperCase() ?? null,
    customerId: customer ? asIdString(customer.customer_id) : null,
    orderTags,
    embeddedPayments,
  };
}

export function parseCashfreePaymentsResponse(value: unknown): CashfreePaymentDetails[] | null {
  const list = Array.isArray(value)
    ? value
    : asObject(value) && Array.isArray(asObject(value)?.payments)
      ? (asObject(value)?.payments as unknown[])
      : asObject(value) && Array.isArray(asObject(value)?.data)
        ? (asObject(value)?.data as unknown[])
        : null;
  if (!list) return null;
  const parsed: CashfreePaymentDetails[] = [];
  for (const item of list) {
    const payment = parseCashfreePayment(item);
    if (payment) parsed.push(payment);
  }
  return parsed;
}

async function cashfreeGetJson(
  config: CashfreeConfig,
  path: string,
  actionLabel: string,
  fetchImpl: typeof fetch,
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  let response: Response;

  try {
    response = await fetchImpl(`${config.baseUrl}${path}`, {
      method: "GET",
      headers: {
        accept: "application/json",
        "x-client-id": config.appId,
        "x-client-secret": config.secretKey,
        "x-api-version": config.apiVersion,
      },
      signal: controller.signal,
    });
  } catch (error: any) {
    throw new CashfreeApiError(
      error?.name === "AbortError"
        ? `Cashfree ${actionLabel} timed out.`
        : "Unable to reach Cashfree.",
      { status: null },
    );
  } finally {
    clearTimeout(timeout);
  }

  const rawText = await response.text().catch(() => "");
  const parsed = parseJsonSafely(rawText);
  const body = asObject(parsed);

  if (!response.ok) {
    const providerCode = asNonEmptyString(body?.code);
    const providerMessage = asNonEmptyString(body?.message);
    throw new CashfreeApiError(
      `Cashfree ${actionLabel} failed (HTTP ${response.status})${providerCode ? `: ${providerCode}` : ""}${providerMessage ? ` - ${providerMessage.slice(0, 200)}` : ""}.`,
      { status: response.status, providerCode },
    );
  }

  return { status: response.status, body: parsed };
}

function assertCashfreeOrderId(orderId: string): string {
  const normalized = String(orderId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{3,45}$/.test(normalized)) {
    throw new CashfreeApiError("Invalid Cashfree order id.");
  }
  return normalized;
}

/**
 * Fetch a Cashfree order by merchant order id using the genuine
 * GET /orders/{order_id} endpoint. Callers must still validate ownership,
 * amount, currency and status against their local server snapshot.
 */
export async function getCashfreeOrder(
  config: CashfreeConfig,
  merchantOrderId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CashfreeOrderDetails> {
  const orderId = assertCashfreeOrderId(merchantOrderId);
  const { status, body } = await cashfreeGetJson(
    config,
    `/orders/${encodeURIComponent(orderId)}`,
    "order lookup",
    fetchImpl,
  );
  const order = parseCashfreeOrderResponse(body);
  if (!order) {
    throw new CashfreeApiError("Cashfree returned an unreadable order response.", { status });
  }
  return order;
}

/** Fetch payments for a Cashfree order (GET /orders/{order_id}/payments). */
export async function getCashfreeOrderPayments(
  config: CashfreeConfig,
  merchantOrderId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CashfreePaymentDetails[]> {
  const orderId = assertCashfreeOrderId(merchantOrderId);
  const { status, body } = await cashfreeGetJson(
    config,
    `/orders/${encodeURIComponent(orderId)}/payments`,
    "payment lookup",
    fetchImpl,
  );
  const payments = parseCashfreePaymentsResponse(body);
  if (!payments) {
    throw new CashfreeApiError("Cashfree returned an unreadable payments response.", { status });
  }
  return payments;
}

export interface CashfreeReconciliationExpectation {
  merchantOrderId: string;
  cfOrderId?: string | null;
  amountPaise: number;
  currency: string;
  studentId: string;
}

export interface CashfreeReconciliationResult {
  paid: boolean;
  orderStatus: string;
  cfOrderId: string;
  cfPaymentId: string | null;
  amountPaise: number;
  currency: string;
  evidence: Record<string, unknown>;
}

/**
 * Reconcile a student's local order against Cashfree's server-side order API.
 * Settlement facts are accepted only when the provider order matches the local
 * server snapshot exactly:
 *   - order_id and (when known) cf_order_id,
 *   - sanitized customer_id derived from the authenticated student id,
 *   - exact integer-paise amount and INR currency,
 *   - successful order status AND a matching successful provider payment.
 * Any mismatch fails closed. A non-PAID order is simply not settled.
 */
export async function reconcileCashfreeOrder(
  config: CashfreeConfig,
  expected: CashfreeReconciliationExpectation,
  fetchImpl: typeof fetch = fetch,
): Promise<CashfreeReconciliationResult> {
  const expectedOrderId = assertCashfreeOrderId(expected.merchantOrderId);
  const expectedAmount = expected.amountPaise;
  if (!Number.isSafeInteger(expectedAmount) || expectedAmount <= 0) {
    throw new CashfreeApiError("Invalid local certificate order amount.");
  }
  const expectedCurrency = String(expected.currency ?? "")
    .trim()
    .toUpperCase();
  if (expectedCurrency !== CERTIFICATE_FEE_CURRENCY) {
    throw new CashfreeApiError("Invalid local certificate order currency.");
  }

  const order = await getCashfreeOrder(config, expectedOrderId, fetchImpl);

  if (!order.merchantOrderId || order.merchantOrderId !== expectedOrderId) {
    throw new CashfreeApiError("Cashfree order id did not match the local order.");
  }
  if (!order.cfOrderId) {
    throw new CashfreeApiError("Cashfree order response did not include a verifiable order id.");
  }
  const expectedCfOrderId = asNonEmptyString(expected.cfOrderId);
  if (expectedCfOrderId && order.cfOrderId !== expectedCfOrderId) {
    throw new CashfreeApiError("Cashfree order id did not match the local order snapshot.");
  }
  if (order.customerId !== buildCashfreeCustomerId(expected.studentId)) {
    throw new CashfreeApiError("Cashfree order customer did not match the local student.");
  }
  if (order.amountPaise === null || order.amountPaise !== expectedAmount) {
    throw new CashfreeApiError("Cashfree order amount did not match the local order.");
  }
  if (order.currency !== expectedCurrency) {
    throw new CashfreeApiError("Cashfree order currency did not match the local order.");
  }
  if (order.orderTags?.product && order.orderTags.product !== "certificate") {
    throw new CashfreeApiError("Cashfree order product tag did not match.");
  }

  const orderStatus = order.orderStatus ?? "UNKNOWN";
  const evidenceBase = {
    source: "cashfree_order_api",
    order: {
      order_id: order.merchantOrderId,
      cf_order_id: order.cfOrderId,
      order_amount: order.amountPaise / 100,
      order_currency: order.currency,
      order_status: orderStatus,
      customer_id: order.customerId,
    },
  };

  if (orderStatus !== "PAID") {
    return {
      paid: false,
      orderStatus,
      cfOrderId: order.cfOrderId,
      cfPaymentId: null,
      amountPaise: expectedAmount,
      currency: expectedCurrency,
      evidence: { ...evidenceBase, payment: null },
    };
  }

  let payments = order.embeddedPayments;
  if (payments.length === 0) {
    payments = await getCashfreeOrderPayments(config, expectedOrderId, fetchImpl);
  }

  const successfulPayments = payments.filter((payment) => payment.paymentStatus === "SUCCESS");
  if (successfulPayments.length === 0) {
    return {
      paid: false,
      orderStatus,
      cfOrderId: order.cfOrderId,
      cfPaymentId: null,
      amountPaise: expectedAmount,
      currency: expectedCurrency,
      evidence: { ...evidenceBase, payment: null },
    };
  }

  const matchingPayments = successfulPayments.filter(
    (payment) =>
      payment.cfPaymentId &&
      payment.amountPaise === expectedAmount &&
      payment.currency === expectedCurrency,
  );
  if (matchingPayments.length !== successfulPayments.length || matchingPayments.length === 0) {
    throw new CashfreeApiError(
      "Cashfree payment amount or currency did not match the local order.",
    );
  }

  const uniquePaymentIds = new Set(matchingPayments.map((payment) => payment.cfPaymentId));
  if (uniquePaymentIds.size !== 1) {
    throw new CashfreeApiError("Multiple successful Cashfree payments require manual review.");
  }

  const payment = matchingPayments[0];
  return {
    paid: true,
    orderStatus,
    cfOrderId: order.cfOrderId,
    cfPaymentId: payment.cfPaymentId,
    amountPaise: expectedAmount,
    currency: expectedCurrency,
    evidence: {
      ...evidenceBase,
      payment: {
        cf_payment_id: payment.cfPaymentId,
        payment_status: payment.paymentStatus,
        payment_amount: payment.amountPaise === null ? null : payment.amountPaise / 100,
        payment_currency: payment.currency,
      },
    },
  };
}

export interface VerifyCashfreeWebhookSignatureInput {
  rawBody: string;
  signature: string | null | undefined;
  timestamp: string | null | undefined;
  secretKey: string;
}

/**
 * Cashfree signature algorithm (all Payment Gateway webhook versions):
 *   Base64(HMAC-SHA256(clientSecret, x-webhook-timestamp + rawBody))
 *
 * The raw body is required; re-serialising parsed JSON can change bytes and
 * invalidate a genuine signature. Timestamp freshness is intentionally not
 * enforced because Cashfree retries genuine events with their original signed
 * timestamp; replay protection comes from the unique dedupe_key ledger.
 */
export function verifyCashfreeWebhookSignature(
  input: VerifyCashfreeWebhookSignatureInput,
): boolean {
  const secret = String(input.secretKey ?? "");
  const signature = String(input.signature ?? "").trim();
  const timestamp = String(input.timestamp ?? "").trim();

  if (!secret || !signature || !timestamp) return false;
  if (typeof input.rawBody !== "string") return false;
  // Cashfree currently sends epoch milliseconds (13 digits); accept 10-20
  // digits so second-based or future formats remain compatible, but reject
  // non-numeric or absurdly long header values.
  if (!/^\d{10,20}$/.test(timestamp)) return false;

  const expected = createHmac("sha256", secret)
    .update(timestamp + input.rawBody, "utf8")
    .digest("base64");
  const expectedBuffer = Buffer.from(expected, "utf8");
  const providedBuffer = Buffer.from(signature, "utf8");

  if (expectedBuffer.length !== providedBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, providedBuffer);
}

export interface ParsedCashfreeWebhook {
  eventType: string | null;
  merchantOrderId: string | null;
  cfOrderId: string | null;
  cfPaymentId: string | null;
  paymentStatus: string | null;
  /** payment.payment_amount converted to integer paise, or null if invalid. */
  paymentAmountPaise: number | null;
  /** payment.payment_currency (never falls back to order_currency). */
  currency: string | null;
  orderAmountPaise: number | null;
  orderCurrency: string | null;
  payload: Record<string, unknown>;
}

/**
 * Parse a verified Cashfree webhook body. Returns null only when the body is
 * not a JSON object at all. Missing nested fields are preserved as null so the
 * event can still be ledgered and marked ignored/unmatched by the database.
 */
export function parseCashfreeWebhook(rawBody: string): ParsedCashfreeWebhook | null {
  const parsed = parseJsonSafely(rawBody);
  const root = asObject(parsed);
  if (!root) return null;

  const data = asObject(root.data);
  const order = asObject(data?.order);
  const payment = asObject(data?.payment);

  return {
    eventType: asNonEmptyString(root.type),
    merchantOrderId: asIdString(order?.order_id),
    cfOrderId: asIdString(order?.cf_order_id),
    cfPaymentId: asIdString(payment?.cf_payment_id),
    paymentStatus: asNonEmptyString(payment?.payment_status),
    paymentAmountPaise: rupeesToPaise(payment?.payment_amount),
    currency: asNonEmptyString(payment?.payment_currency)?.toUpperCase() ?? null,
    orderAmountPaise: rupeesToPaise(order?.order_amount),
    orderCurrency: asNonEmptyString(order?.order_currency)?.toUpperCase() ?? null,
    payload: root,
  };
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export interface HeaderReader {
  get(name: string): string | null;
}

/**
 * Derive a bounded, unique dedupe key for the append-only webhook ledger.
 * Prefer Cashfree's documented x-idempotency-key header; older/alternate
 * configurations may send x-idempotency-header. When neither is present, a
 * hash of the raw body makes provider retries of the same event idempotent.
 */
export function buildCashfreeWebhookDedupeKey(headers: HeaderReader, rawBody: string): string {
  const idempotencyKey =
    headers.get("x-idempotency-key")?.trim() || headers.get("x-idempotency-header")?.trim();
  if (idempotencyKey) {
    return `cf:idem:${sha256Hex(idempotencyKey)}`;
  }
  return `cf:body:${sha256Hex(rawBody)}`;
}

export interface RecordCashfreeWebhookEventInput {
  dedupeKey: string;
  eventType: string | null;
  merchantOrderId: string | null;
  cfOrderId: string | null;
  cfPaymentId: string | null;
  paymentStatus: string | null;
  amountPaise: number | null;
  currency: string | null;
  payload: Record<string, unknown>;
}

export type RecordCashfreeWebhookEvent = (
  input: RecordCashfreeWebhookEventInput,
) => Promise<{ ok?: boolean; outcome?: string; duplicate_event?: boolean } | null | undefined>;

export interface CashfreeWebhookResult {
  status: number;
  body: {
    ok: boolean;
    error?: string;
    outcome?: string;
    duplicate?: boolean;
  };
}

/**
 * Framework-independent webhook pipeline:
 *   config check (503) -> signature check (401) -> parse (400) ->
 *   transactional ledger/RPC (503 on failure, 200 for every verified event).
 */
export async function handleCashfreeWebhook(input: {
  rawBody: string;
  headers: HeaderReader;
  secretKey: string | null | undefined;
  recordEvent: RecordCashfreeWebhookEvent;
}): Promise<CashfreeWebhookResult> {
  const secret = String(input.secretKey ?? "").trim();
  if (!secret) {
    return { status: 503, body: { ok: false, error: "not_configured" } };
  }

  const signature = input.headers.get("x-webhook-signature");
  const timestamp = input.headers.get("x-webhook-timestamp");
  if (
    !verifyCashfreeWebhookSignature({
      rawBody: input.rawBody,
      signature,
      timestamp,
      secretKey: secret,
    })
  ) {
    return { status: 401, body: { ok: false, error: "invalid_signature" } };
  }

  const parsed = parseCashfreeWebhook(input.rawBody);
  if (!parsed) {
    return { status: 400, body: { ok: false, error: "invalid_payload" } };
  }

  const dedupeKey = buildCashfreeWebhookDedupeKey(input.headers, input.rawBody);

  let result: Awaited<ReturnType<RecordCashfreeWebhookEvent>>;
  try {
    result = await input.recordEvent({
      dedupeKey,
      eventType: parsed.eventType,
      merchantOrderId: parsed.merchantOrderId,
      cfOrderId: parsed.cfOrderId,
      cfPaymentId: parsed.cfPaymentId,
      paymentStatus: parsed.paymentStatus,
      amountPaise: parsed.paymentAmountPaise,
      currency: parsed.currency,
      payload: parsed.payload,
    });
  } catch (error) {
    console.error("[cashfree-webhook] ledger write failed:", error);
    return { status: 503, body: { ok: false, error: "processing_failed" } };
  }

  if (!result || result.ok !== true) {
    return { status: 503, body: { ok: false, error: "processing_failed" } };
  }

  const outcome = result.outcome ?? "ignored";
  return {
    status: 200,
    body: {
      ok: true,
      outcome,
      duplicate: result.duplicate_event === true || outcome === "duplicate_event",
    },
  };
}

export interface RequestLike {
  url: string;
  headers: HeaderReader;
}

function validOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (url.protocol === "https:") return url.origin;
    if (url.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(url.hostname)) {
      return url.origin;
    }
  } catch {
    // ignore invalid values
  }
  return null;
}

function localRequestOrigin(request: RequestLike): string | null {
  try {
    const reqUrl = new URL(request.url);
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(reqUrl.hostname)) {
      return reqUrl.origin;
    }
  } catch {
    // ignore malformed request URLs
  }
  return null;
}

/**
 * Resolve a trusted public origin for Cashfree return and webhook URLs.
 *
 * Production (CASHFREE_ENV=production) requires an explicit VITE_SITE_URL that
 * resolves to the canonical HTTPS origin https://www.yrnovatech.in. Preview and
 * sandbox environments require an explicit VITE_SITE_URL for non-local
 * callbacks; localhost development may use the local request origin. Arbitrary
 * Host headers and VERCEL_URL are never trusted for payment callbacks.
 */
export function resolveAppOrigin(
  request: RequestLike,
  env: Record<string, string | undefined> = process.env,
): string {
  const mode = getCashfreeMode(env);
  const configured = cleanEnvValue(env.VITE_SITE_URL);
  const configuredOrigin = configured ? validOrigin(configured) : null;

  if (configured && !configuredOrigin) {
    throw new CashfreeConfigError(
      "VITE_SITE_URL must be an HTTPS origin (or a localhost HTTP origin for local sandbox development).",
      ["VITE_SITE_URL"],
    );
  }

  if (mode === "production") {
    if (configuredOrigin !== CANONICAL_PRODUCTION_ORIGIN) {
      throw new CashfreeConfigError(
        `Production payments require VITE_SITE_URL=${CANONICAL_PRODUCTION_ORIGIN}.`,
        ["VITE_SITE_URL"],
      );
    }
    return CANONICAL_PRODUCTION_ORIGIN;
  }

  if (configuredOrigin) return configuredOrigin;

  const localOrigin = localRequestOrigin(request);
  if (localOrigin) return localOrigin;

  throw new CashfreeConfigError("VITE_SITE_URL is required for non-local payment callbacks.", [
    "VITE_SITE_URL",
  ]);
}

export function buildCertificateReturnUrl(origin: string): string {
  const base = origin.replace(/\/+$/, "");
  // {order_id} is Cashfree's documented placeholder, replaced on redirect.
  // The dashboard never trusts this value as proof of payment; it only
  // triggers a fresh server-side reconciliation/entitlement read.
  return `${base}/dashboard?tab=certificate&order_id={order_id}`;
}

/**
 * Build the explicit server-derived webhook URL for Cashfree order metadata.
 * Cashfree requires an HTTPS notify URL, so local HTTP development origins
 * omit it rather than sending an invalid payload.
 */
export function buildCashfreeNotifyUrl(origin: string): string | null {
  const trimmed = String(origin ?? "").trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:") return null;
    return `${url.origin}/api/webhooks/cashfree`;
  } catch {
    return null;
  }
}

/**
 * Cashfree requires a customer_id in its own accepted character space. This
 * is also used to verify that a fetched order belongs to the local student.
 */
export function buildCashfreeCustomerId(studentId: string): string {
  return sanitizeCustomerId(studentId);
}
