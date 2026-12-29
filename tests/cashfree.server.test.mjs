import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import {
  CASHFREE_API_VERSION,
  CASHFREE_PRODUCTION_BASE_URL,
  CASHFREE_SANDBOX_BASE_URL,
  CashfreeApiError,
  CashfreeConfigError,
  buildCashfreeCustomerId,
  buildCashfreeNotifyUrl,
  buildCashfreeOrderPayload,
  buildCashfreeWebhookDedupeKey,
  buildCertificateReturnUrl,
  createCashfreeOrder,
  getCashfreeMode,
  getCashfreeOrder,
  getCashfreeOrderPayments,
  getCashfreeWebhookSecret,
  handleCashfreeWebhook,
  loadCashfreeConfig,
  parseCashfreeOrderResponse,
  parseCashfreePayment,
  parseCashfreePaymentsResponse,
  parseCashfreeWebhook,
  reconcileCashfreeOrder,
  resolveAppOrigin,
  rupeesToPaise,
  verifyCashfreeWebhookSignature,
} from "../src/lib/cashfree.server.ts";
import { formatPaiseAsInr } from "../src/lib/certificate-fee.ts";

const APP_ID = "test-app-id";
const SECRET = "test-secret-key-do-not-use";
const TIMESTAMP = "1767225600000";
const VALID_ENV = {
  CASHFREE_APP_ID: APP_ID,
  CASHFREE_SECRET_KEY: SECRET,
  CASHFREE_ENV: "sandbox",
};

function sign(rawBody, { secret = SECRET, timestamp = TIMESTAMP } = {}) {
  return createHmac("sha256", secret)
    .update(String(timestamp) + rawBody, "utf8")
    .digest("base64");
}

function headersFrom(map) {
  const lower = new Map(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name) => lower.get(String(name).toLowerCase()) ?? null };
}

function webhookBody(overrides = {}) {
  const root = {
    type: "PAYMENT_SUCCESS_WEBHOOK",
    event_time: "2026-12-26T10:00:00Z",
    data: {
      order: {
        order_id: "CERT-ORDER-1",
        cf_order_id: "cf_order_123",
        order_amount: 99,
        order_currency: "INR",
      },
      payment: {
        cf_payment_id: "cf_pay_123",
        payment_status: "SUCCESS",
        payment_amount: 99,
        payment_currency: "INR",
      },
      ...overrides,
    },
  };
  return JSON.stringify(root);
}

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

test("loadCashfreeConfig fails closed when nothing is configured", () => {
  assert.throws(
    () => loadCashfreeConfig({}),
    (error) => {
      assert.ok(error instanceof CashfreeConfigError);
      assert.deepEqual(error.missing, ["CASHFREE_APP_ID", "CASHFREE_SECRET_KEY", "CASHFREE_ENV"]);
      assert.match(error.message, /CASHFREE_APP_ID, CASHFREE_SECRET_KEY, CASHFREE_ENV/);
      return true;
    },
  );
});

test("loadCashfreeConfig reports only missing variable names and never values", () => {
  assert.throws(
    () => loadCashfreeConfig({ CASHFREE_APP_ID: "app", CASHFREE_SECRET_KEY: "super-secret" }),
    (error) => {
      assert.ok(error instanceof CashfreeConfigError);
      assert.deepEqual(error.missing, ["CASHFREE_ENV"]);
      assert.ok(!error.message.includes("super-secret"));
      return true;
    },
  );
});

test("loadCashfreeConfig rejects non-exact environments", () => {
  for (const value of ["prod", "live", "test", "sandbox;production", "staging"]) {
    assert.throws(
      () => loadCashfreeConfig({ ...VALID_ENV, CASHFREE_ENV: value }),
      (error) => {
        assert.ok(error instanceof CashfreeConfigError);
        assert.deepEqual(error.missing, ["CASHFREE_ENV"]);
        return true;
      },
      `expected ${value} to be rejected`,
    );
  }
});

test("loadCashfreeConfig accepts sandbox and production with expected base URLs", () => {
  const sandbox = loadCashfreeConfig({ ...VALID_ENV, CASHFREE_ENV: " Sandbox " });
  assert.equal(sandbox.mode, "sandbox");
  assert.equal(sandbox.baseUrl, CASHFREE_SANDBOX_BASE_URL);
  assert.equal(sandbox.baseUrl, "https://sandbox.cashfree.com/pg");
  assert.equal(sandbox.apiVersion, CASHFREE_API_VERSION);
  assert.equal(sandbox.apiVersion, "2025-01-01");
  assert.equal(sandbox.appId, APP_ID);
  assert.equal(sandbox.secretKey, SECRET);

  const production = loadCashfreeConfig({ ...VALID_ENV, CASHFREE_ENV: "PRODUCTION" });
  assert.equal(production.mode, "production");
  assert.equal(production.baseUrl, CASHFREE_PRODUCTION_BASE_URL);
  assert.equal(production.baseUrl, "https://api.cashfree.com/pg");
});

test("webhook secret and mode helpers fail closed", () => {
  assert.equal(getCashfreeWebhookSecret({}), null);
  assert.equal(getCashfreeWebhookSecret({ CASHFREE_SECRET_KEY: "   " }), null);
  assert.equal(getCashfreeWebhookSecret({ CASHFREE_SECRET_KEY: ` ${SECRET} ` }), SECRET);

  assert.equal(getCashfreeMode({}), null);
  assert.equal(getCashfreeMode({ CASHFREE_ENV: "prod" }), null);
  assert.equal(getCashfreeMode({ CASHFREE_ENV: "Production" }), "production");
});

/* -------------------------------------------------------------------------- */
/* Order payload + money conversion                                           */
/* -------------------------------------------------------------------------- */

test("rupeesToPaise converts valid amounts exactly", () => {
  assert.equal(rupeesToPaise(99), 9900);
  assert.equal(rupeesToPaise(0), 0);
  assert.equal(rupeesToPaise("99"), 9900);
  assert.equal(rupeesToPaise("99.5"), 9950);
  assert.equal(rupeesToPaise("99.05"), 9905);
  assert.equal(rupeesToPaise("0.01"), 1);
  assert.equal(rupeesToPaise(" 1234.56 "), 123456);
});

test("rupeesToPaise rejects invalid, negative, over-precise and unsafe amounts", () => {
  for (const value of [
    -1,
    -0.01,
    "-1",
    "",
    " ",
    "01",
    ".5",
    "99.",
    "99.999",
    "1e2",
    "1,000",
    "abc",
    NaN,
    Infinity,
    -Infinity,
    99.999,
    null,
    undefined,
    {},
    [],
    1e16,
  ]) {
    assert.equal(rupeesToPaise(value), null, `expected ${String(value)} to be rejected`);
  }
});

test("buildCashfreeOrderPayload builds an exact INR order from paise", () => {
  const payload = buildCashfreeOrderPayload({
    merchantOrderId: "CERT_2027_ABC-123",
    amountPaise: 9900,
    currency: "INR",
    customer: {
      studentId: "user-123/../id with spaces",
      fullName: "  Asha Sharma  ",
      email: " asha@example.com ",
      phone: "+91 98765 43210",
    },
    returnUrl: "https://www.yrnovatech.in/dashboard?tab=certificate&order_id={order_id}",
    notifyUrl: "https://www.yrnovatech.in/api/webhooks/cashfree",
  });

  assert.deepEqual(payload, {
    order_id: "CERT_2027_ABC-123",
    order_amount: 99,
    order_currency: "INR",
    customer_details: {
      customer_id: "user123idwithspaces",
      customer_name: "Asha Sharma",
      customer_email: "asha@example.com",
      customer_phone: "+919876543210",
    },
    order_meta: {
      return_url: "https://www.yrnovatech.in/dashboard?tab=certificate&order_id={order_id}",
      notify_url: "https://www.yrnovatech.in/api/webhooks/cashfree",
    },
    order_note: "YR NOVATECH certificate fee",
    order_tags: { product: "certificate" },
  });
});

test("buildCashfreeOrderPayload sanitizes absent customer details and omits empty notify URL", () => {
  const payload = buildCashfreeOrderPayload({
    merchantOrderId: "order-123",
    amountPaise: 9900,
    currency: "INR",
    customer: { studentId: "!!!", fullName: "   ", email: "", phone: "123" },
    returnUrl: "https://www.yrnovatech.in/dashboard?tab=certificate&order_id={order_id}",
  });
  assert.equal(payload.customer_details.customer_id, "yrnovatechstudent");
  assert.equal(payload.customer_details.customer_name, null);
  assert.equal(payload.customer_details.customer_email, null);
  assert.equal(payload.customer_details.customer_phone, "9999999999");
  assert.equal("notify_url" in payload.order_meta, false);
});

test("buildCashfreeOrderPayload enforces server-side amount, currency, order id and URLs", () => {
  const base = {
    merchantOrderId: "order-123",
    amountPaise: 9900,
    currency: "INR",
    customer: { studentId: "student-1" },
    returnUrl: "https://www.yrnovatech.in/dashboard?tab=certificate&order_id={order_id}",
  };
  assert.throws(() => buildCashfreeOrderPayload({ ...base, merchantOrderId: "ab" }));
  assert.throws(() => buildCashfreeOrderPayload({ ...base, merchantOrderId: "bad id!" }));
  assert.throws(() => buildCashfreeOrderPayload({ ...base, amountPaise: 0 }));
  assert.throws(() => buildCashfreeOrderPayload({ ...base, amountPaise: 99.5 }));
  assert.throws(() => buildCashfreeOrderPayload({ ...base, currency: "USD" }));
  assert.throws(() => buildCashfreeOrderPayload({ ...base, returnUrl: "javascript:alert(1)" }));
  assert.throws(() => buildCashfreeOrderPayload({ ...base, returnUrl: "" }));
  assert.throws(() =>
    buildCashfreeOrderPayload({ ...base, notifyUrl: "http://yrnovatech.in/api/webhooks/cashfree" }),
  );
});

test("formatPaiseAsInr renders integer and fractional rupee values", () => {
  assert.equal(formatPaiseAsInr(9900), "₹99");
  assert.equal(formatPaiseAsInr(0), "₹0");
  assert.equal(formatPaiseAsInr(123456), "₹1,234.56");
  assert.equal(formatPaiseAsInr(null), "₹0");
});

/* -------------------------------------------------------------------------- */
/* Webhook signature + parsing                                                */
/* -------------------------------------------------------------------------- */

test("verifyCashfreeWebhookSignature accepts a genuine HMAC over timestamp + raw body", () => {
  const rawBody = webhookBody();
  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody,
      signature: sign(rawBody),
      timestamp: TIMESTAMP,
      secretKey: SECRET,
    }),
    true,
  );
});

test("verifyCashfreeWebhookSignature rejects tampering, wrong secret and malformed headers", () => {
  const rawBody = webhookBody();
  const signature = sign(rawBody);

  // Re-serialized JSON (different whitespace) must not verify.
  const reserialized = JSON.stringify(JSON.parse(rawBody), null, 2);
  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody: reserialized,
      signature,
      timestamp: TIMESTAMP,
      secretKey: SECRET,
    }),
    false,
  );
  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody,
      signature: sign(rawBody, { secret: "some-other-secret" }),
      timestamp: TIMESTAMP,
      secretKey: SECRET,
    }),
    false,
  );
  assert.equal(
    verifyCashfreeWebhookSignature({ rawBody, signature, timestamp: "", secretKey: SECRET }),
    false,
  );
  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody,
      signature: "",
      timestamp: TIMESTAMP,
      secretKey: SECRET,
    }),
    false,
  );
  assert.equal(
    verifyCashfreeWebhookSignature({ rawBody, signature, timestamp: TIMESTAMP, secretKey: "" }),
    false,
  );
  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody,
      signature,
      timestamp: "1767225600000;drop",
      secretKey: SECRET,
    }),
    false,
  );
  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody,
      signature: signature.slice(0, -2),
      timestamp: TIMESTAMP,
      secretKey: SECRET,
    }),
    false,
  );
  // Signature bound to a different timestamp must fail with the new timestamp.
  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody,
      signature,
      timestamp: "1767225600001",
      secretKey: SECRET,
    }),
    false,
  );
});

test("parseCashfreeWebhook extracts order and payment fields in paise", () => {
  const rawBody = webhookBody();
  const parsed = parseCashfreeWebhook(rawBody);
  assert.ok(parsed);
  assert.equal(parsed?.eventType, "PAYMENT_SUCCESS_WEBHOOK");
  assert.equal(parsed?.merchantOrderId, "CERT-ORDER-1");
  assert.equal(parsed?.cfOrderId, "cf_order_123");
  assert.equal(parsed?.cfPaymentId, "cf_pay_123");
  assert.equal(parsed?.paymentStatus, "SUCCESS");
  assert.equal(parsed?.paymentAmountPaise, 9900);
  assert.equal(parsed?.currency, "INR");
  assert.equal(parsed?.orderAmountPaise, 9900);
  assert.equal(parsed?.orderCurrency, "INR");
  assert.deepEqual(parsed?.payload, JSON.parse(rawBody));
});

test("parseCashfreeWebhook tolerates missing nested data but rejects non-objects", () => {
  assert.equal(parseCashfreeWebhook("not json"), null);
  assert.equal(parseCashfreeWebhook("[1,2,3]"), null);
  assert.equal(parseCashfreeWebhook("null"), null);

  const parsed = parseCashfreeWebhook(JSON.stringify({ type: "PAYMENT_FAILED_WEBHOOK" }));
  assert.ok(parsed);
  assert.equal(parsed?.eventType, "PAYMENT_FAILED_WEBHOOK");
  assert.equal(parsed?.merchantOrderId, null);
  assert.equal(parsed?.paymentStatus, null);
  assert.equal(parsed?.paymentAmountPaise, null);
  assert.equal(parsed?.currency, null);

  // payment_currency never falls back to order_currency.
  const noPaymentCurrency = parseCashfreeWebhook(
    JSON.stringify({
      type: "PAYMENT_SUCCESS_WEBHOOK",
      data: {
        order: { order_id: "o1", order_amount: 99, order_currency: "INR" },
        payment: { cf_payment_id: 987654321, payment_status: "SUCCESS", payment_amount: "99.00" },
      },
    }),
  );
  assert.equal(noPaymentCurrency?.cfPaymentId, "987654321");
  assert.equal(noPaymentCurrency?.paymentAmountPaise, 9900);
  assert.equal(noPaymentCurrency?.currency, null);
});

test("buildCashfreeWebhookDedupeKey prefers idempotency headers and is stable", () => {
  const body = webhookBody();
  const h1 = headersFrom({ "x-idempotency-key": "idem-1", "x-idempotency-header": "idem-2" });
  const h2 = headersFrom({ "x-idempotency-key": "idem-1" });
  const k1 = buildCashfreeWebhookDedupeKey(h1, body);
  const k2 = buildCashfreeWebhookDedupeKey(h2, body);
  assert.equal(k1, k2);
  assert.match(k1, /^cf:idem:[0-9a-f]{64}$/);

  const h3 = headersFrom({ "x-idempotency-header": "idem-2" });
  assert.match(buildCashfreeWebhookDedupeKey(h3, body), /^cf:idem:[0-9a-f]{64}$/);
  assert.notEqual(k1, buildCashfreeWebhookDedupeKey(h3, body));

  const fallbackA = buildCashfreeWebhookDedupeKey(headersFrom({}), body);
  const fallbackB = buildCashfreeWebhookDedupeKey(headersFrom({}), body);
  assert.match(fallbackA, /^cf:body:[0-9a-f]{64}$/);
  assert.equal(fallbackA, fallbackB);
  assert.notEqual(fallbackA, buildCashfreeWebhookDedupeKey(headersFrom({}), `${body} `));
});

/* -------------------------------------------------------------------------- */
/* Webhook pipeline outcomes                                                  */
/* -------------------------------------------------------------------------- */

function webhookRequest(body, { secret = SECRET, timestamp = TIMESTAMP, signature } = {}) {
  return {
    rawBody: body,
    headers: headersFrom({
      "x-webhook-signature": signature ?? sign(body, { secret, timestamp }),
      "x-webhook-timestamp": timestamp,
    }),
    secretKey: secret,
  };
}

test("webhook returns 503 when the secret is not configured and never calls the ledger", async () => {
  let called = false;
  const result = await handleCashfreeWebhook({
    ...webhookRequest(webhookBody()),
    secretKey: null,
    recordEvent: async () => {
      called = true;
      return { ok: true, outcome: "settled" };
    },
  });
  assert.equal(result.status, 503);
  assert.deepEqual(result.body, { ok: false, error: "not_configured" });
  assert.equal(called, false);
});

test("webhook returns 401 for an invalid signature and never calls the ledger", async () => {
  let called = false;
  const body = webhookBody();
  const result = await handleCashfreeWebhook({
    // Signed with a different key than the server's configured secret.
    ...webhookRequest(body, { signature: sign(body, { secret: "wrong-secret" }) }),
    recordEvent: async () => {
      called = true;
      return { ok: true };
    },
  });
  assert.equal(result.status, 401);
  assert.deepEqual(result.body, { ok: false, error: "invalid_signature" });
  assert.equal(called, false);
});

test("webhook returns 400 for a correctly signed non-JSON body", async () => {
  const result = await handleCashfreeWebhook({
    ...webhookRequest("not-json"),
    recordEvent: async () => ({ ok: true, outcome: "ignored" }),
  });
  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { ok: false, error: "invalid_payload" });
});

test("webhook returns 200 with settled outcome and passes verified fields to the ledger", async () => {
  const body = webhookBody();
  const calls = [];
  const result = await handleCashfreeWebhook({
    ...webhookRequest(body),
    recordEvent: async (event) => {
      calls.push(event);
      return { ok: true, outcome: "settled" };
    },
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, outcome: "settled", duplicate: false });
  assert.equal(calls.length, 1);
  assert.match(calls[0].dedupeKey, /^cf:body:[0-9a-f]{64}$/);
  assert.equal(calls[0].eventType, "PAYMENT_SUCCESS_WEBHOOK");
  assert.equal(calls[0].merchantOrderId, "CERT-ORDER-1");
  assert.equal(calls[0].cfOrderId, "cf_order_123");
  assert.equal(calls[0].cfPaymentId, "cf_pay_123");
  assert.equal(calls[0].paymentStatus, "SUCCESS");
  assert.equal(calls[0].amountPaise, 9900);
  assert.equal(calls[0].currency, "INR");
});

test("webhook returns 200 for duplicate, ignored and review outcomes", async () => {
  for (const [ledgerResult, expected] of [
    [
      { ok: true, outcome: "duplicate_event", duplicate_event: true },
      { ok: true, outcome: "duplicate_event", duplicate: true },
    ],
    [
      { ok: true, outcome: "duplicate_event" },
      { ok: true, outcome: "duplicate_event", duplicate: true },
    ],
    [
      { ok: true, outcome: "ignored" },
      { ok: true, outcome: "ignored", duplicate: false },
    ],
    [
      { ok: true, outcome: "duplicate_payment" },
      { ok: true, outcome: "duplicate_payment", duplicate: false },
    ],
    [
      { ok: true, outcome: "already_settled" },
      { ok: true, outcome: "already_settled", duplicate: false },
    ],
    [{ ok: true }, { ok: true, outcome: "ignored", duplicate: false }],
  ]) {
    const result = await handleCashfreeWebhook({
      ...webhookRequest(webhookBody()),
      recordEvent: async () => ledgerResult,
    });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, expected);
  }
});

test("webhook returns 503 when the ledger write fails or is not ok, so Cashfree retries", async () => {
  const throwing = await handleCashfreeWebhook({
    ...webhookRequest(webhookBody()),
    recordEvent: async () => {
      throw new Error("database unavailable");
    },
  });
  assert.equal(throwing.status, 503);
  assert.deepEqual(throwing.body, { ok: false, error: "processing_failed" });

  for (const ledgerResult of [null, undefined, { ok: false }]) {
    const result = await handleCashfreeWebhook({
      ...webhookRequest(webhookBody()),
      recordEvent: async () => ledgerResult,
    });
    assert.equal(result.status, 503);
    assert.deepEqual(result.body, { ok: false, error: "processing_failed" });
  }
});

/* -------------------------------------------------------------------------- */
/* createCashfreeOrder (Cashfree POST /orders)                                */
/* -------------------------------------------------------------------------- */

const CONFIG = loadCashfreeConfig(VALID_ENV);
const PAYLOAD = buildCashfreeOrderPayload({
  merchantOrderId: "CERT-ORDER-1",
  amountPaise: 9900,
  currency: "INR",
  customer: { studentId: "student-1", fullName: "Asha", email: "asha@example.com" },
  returnUrl: "https://www.yrnovatech.in/dashboard?tab=certificate&order_id={order_id}",
  notifyUrl: "https://www.yrnovatech.in/api/webhooks/cashfree",
});

function fakeFetch({ status = 200, body, throws } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (throws) throw throws;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetchImpl, calls };
}

test("createCashfreeOrder sends POST /orders with auth headers and idempotency key", async () => {
  const { fetchImpl, calls } = fakeFetch({
    body: {
      cf_order_id: "cf_order_123",
      order_id: "CERT-ORDER-1",
      payment_session_id: "session_abc",
      order_status: "ACTIVE",
      order_amount: 99,
      order_currency: "INR",
      order_expiry_time: "2026-12-26T12:00:00+05:30",
    },
  });
  const created = await createCashfreeOrder(CONFIG, PAYLOAD, fetchImpl);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://sandbox.cashfree.com/pg/orders");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(calls[0].init.headers, {
    "content-type": "application/json",
    accept: "application/json",
    "x-client-id": APP_ID,
    "x-client-secret": SECRET,
    "x-api-version": "2025-01-01",
    "x-idempotency-key": "CERT-ORDER-1",
  });
  assert.deepEqual(JSON.parse(calls[0].init.body), PAYLOAD);
  assert.ok(calls[0].init.signal instanceof AbortSignal);

  assert.equal(created.cfOrderId, "cf_order_123");
  assert.equal(created.paymentSessionId, "session_abc");
  assert.equal(created.orderStatus, "ACTIVE");
  assert.equal(created.expiresAt, "2026-12-26T06:30:00.000Z");
});

test("createCashfreeOrder uses the production base URL when configured for production", async () => {
  const { fetchImpl, calls } = fakeFetch({
    body: {
      cf_order_id: 123456,
      payment_session_id: "session_prod",
      order_amount: "99.00",
    },
  });
  const productionConfig = loadCashfreeConfig({ ...VALID_ENV, CASHFREE_ENV: "production" });
  const created = await createCashfreeOrder(productionConfig, PAYLOAD, fetchImpl);
  assert.equal(calls[0].url, "https://api.cashfree.com/pg/orders");
  assert.equal(created.cfOrderId, "123456");
  assert.equal(created.orderStatus, "ACTIVE");
  assert.equal(created.expiresAt, null);
});

test("createCashfreeOrder rejects responses that do not match the server snapshot", async () => {
  const valid = {
    cf_order_id: "cf_order_123",
    order_id: "CERT-ORDER-1",
    payment_session_id: "session_abc",
    order_amount: 99,
    order_currency: "INR",
  };
  const cases = [
    [{ ...valid, cf_order_id: undefined }, /usable payment session/],
    [{ ...valid, payment_session_id: "  " }, /usable payment session/],
    [{ ...valid, order_id: "OTHER-ORDER" }, /different order id/],
    [{ ...valid, order_amount: 50 }, /different order amount/],
    [{ ...valid, order_amount: 99.01 }, /different order amount/],
    [{ ...valid, order_currency: "USD" }, /different order currency/],
    ["not json", /unreadable order response/],
  ];
  for (const [body, pattern] of cases) {
    const { fetchImpl } = fakeFetch({ body });
    await assert.rejects(
      () => createCashfreeOrder(CONFIG, PAYLOAD, fetchImpl),
      (error) => {
        assert.ok(error instanceof CashfreeApiError);
        assert.match(error.message, pattern);
        assert.ok(!error.message.includes(SECRET));
        return true;
      },
    );
  }
});

test("createCashfreeOrder surfaces provider errors without leaking the secret", async () => {
  const { fetchImpl } = fakeFetch({
    status: 400,
    body: { code: "invalid_request_error", message: "order_amount must be at least 1" },
  });
  await assert.rejects(
    () => createCashfreeOrder(CONFIG, PAYLOAD, fetchImpl),
    (error) => {
      assert.ok(error instanceof CashfreeApiError);
      assert.equal(error.status, 400);
      assert.equal(error.providerCode, "invalid_request_error");
      assert.match(error.message, /HTTP 400/);
      assert.ok(!error.message.includes(SECRET));
      return true;
    },
  );
});

test("createCashfreeOrder maps network failures and timeouts to CashfreeApiError", async () => {
  const network = fakeFetch({ throws: new TypeError("fetch failed") });
  await assert.rejects(
    () => createCashfreeOrder(CONFIG, PAYLOAD, network.fetchImpl),
    (error) => {
      assert.ok(error instanceof CashfreeApiError);
      assert.equal(error.status, null);
      assert.equal(error.message, "Unable to reach Cashfree.");
      return true;
    },
  );

  const abort = new Error("aborted");
  abort.name = "AbortError";
  const timeout = fakeFetch({ throws: abort });
  await assert.rejects(
    () => createCashfreeOrder(CONFIG, PAYLOAD, timeout.fetchImpl),
    (error) => {
      assert.ok(error instanceof CashfreeApiError);
      assert.equal(error.message, "Cashfree order creation timed out.");
      return true;
    },
  );
});

/* -------------------------------------------------------------------------- */
/* Origin + return URL                                                        */
/* -------------------------------------------------------------------------- */

test("resolveAppOrigin requires explicit trusted origins and canonical HTTPS in production", () => {
  const previewRequest = { url: "https://preview-123.vercel.app/api/webhooks/cashfree" };
  const localRequest = { url: "http://localhost:5173/api/webhooks/cashfree" };
  const isConfigError = (error) => {
    assert.ok(error instanceof CashfreeConfigError);
    assert.deepEqual(error.missing, ["VITE_SITE_URL"]);
    return true;
  };

  // Production requires VITE_SITE_URL to resolve to the canonical HTTPS origin.
  assert.equal(
    resolveAppOrigin(previewRequest, {
      CASHFREE_ENV: "production",
      VITE_SITE_URL: "https://www.yrnovatech.in/",
    }),
    "https://www.yrnovatech.in",
  );
  assert.equal(
    resolveAppOrigin(localRequest, {
      CASHFREE_ENV: "production",
      VITE_SITE_URL: "https://www.yrnovatech.in",
    }),
    "https://www.yrnovatech.in",
  );

  // Production never falls back to VERCEL_URL, localhost, the request host, or the apex domain.
  for (const env of [
    { CASHFREE_ENV: "production" },
    { CASHFREE_ENV: "production", VERCEL_URL: "preview-123.vercel.app" },
    { CASHFREE_ENV: "production", VITE_SITE_URL: "https://yrnovatech.in" },
    { CASHFREE_ENV: "production", VITE_SITE_URL: "http://www.yrnovatech.in" },
    { CASHFREE_ENV: "production", VITE_SITE_URL: "https://www.yrnovatech.in.evil.example" },
    { CASHFREE_ENV: "production", VITE_SITE_URL: "https://user:pass@www.yrnovatech.in" },
  ]) {
    assert.throws(() => resolveAppOrigin(previewRequest, env), isConfigError);
    assert.throws(() => resolveAppOrigin(localRequest, env), isConfigError);
  }

  // Non-production accepts an explicit trusted HTTPS or localhost VITE_SITE_URL.
  assert.equal(
    resolveAppOrigin(previewRequest, { VITE_SITE_URL: "https://www.yrnovatech.in/" }),
    "https://www.yrnovatech.in",
  );
  assert.equal(
    resolveAppOrigin(previewRequest, { VITE_SITE_URL: "https://preview.example.com/some/path" }),
    "https://preview.example.com",
  );
  assert.equal(
    resolveAppOrigin(previewRequest, { VITE_SITE_URL: "http://localhost:5173/" }),
    "http://localhost:5173",
  );
  assert.throws(
    () => resolveAppOrigin(previewRequest, { VERCEL_URL: "preview-abc.vercel.app" }),
    isConfigError,
  );

  // Invalid configured origins fail closed even outside production.
  for (const bad of [
    "http://yrnovatech.in",
    "javascript:alert(1)",
    "not a url",
    "ftp://preview.example.com",
    "https://user:pass@preview.example.com",
  ]) {
    assert.throws(() => resolveAppOrigin(previewRequest, { VITE_SITE_URL: bad }), (error) => {
      assert.ok(error instanceof CashfreeConfigError);
      return true;
    });
  }

  // Non-local callbacks without VITE_SITE_URL fail closed; arbitrary request hosts are never used.
  for (const env of [{}, { CASHFREE_ENV: "sandbox" }, { VERCEL_URL: "https://preview-abc.vercel.app/" }]) {
    assert.throws(() => resolveAppOrigin(previewRequest, env), isConfigError);
    assert.throws(
      () => resolveAppOrigin({ url: "https://evil.example/api/webhooks/cashfree" }, env),
      isConfigError,
    );
  }

  // Local development may use the local request origin when VITE_SITE_URL is absent.
  assert.equal(resolveAppOrigin(localRequest, {}), "http://localhost:5173");
  assert.equal(
    resolveAppOrigin({ url: "http://127.0.0.1:4173/api/webhooks/cashfree" }, {}),
    "http://127.0.0.1:4173",
  );
});

test("buildCertificateReturnUrl targets the certificate tab and keeps Cashfree placeholder", () => {
  assert.equal(
    buildCertificateReturnUrl("https://www.yrnovatech.in/"),
    "https://www.yrnovatech.in/dashboard?tab=certificate&order_id={order_id}",
  );
  assert.equal(
    buildCertificateReturnUrl("http://localhost:5173"),
    "http://localhost:5173/dashboard?tab=certificate&order_id={order_id}",
  );
});

/* -------------------------------------------------------------------------- */
/* Server-side reconciliation (GET /orders/{order_id}) and notify URL         */
/* -------------------------------------------------------------------------- */

const RECON_STUDENT_ID = "11111111-1111-4111-8111-111111111111";
const RECON_CUSTOMER_ID = buildCashfreeCustomerId(RECON_STUDENT_ID);
const RECON_ORDER_ID = "CERT-ORDER-RECON-1";

function providerOrder(overrides = {}) {
  return {
    order_id: RECON_ORDER_ID,
    cf_order_id: "cf_order_recon_1",
    order_amount: 99,
    order_currency: "INR",
    order_status: "PAID",
    customer_details: { customer_id: RECON_CUSTOMER_ID },
    order_tags: { product: "certificate" },
    payments: [
      {
        cf_payment_id: "cf_pay_recon_1",
        payment_status: "SUCCESS",
        payment_amount: 99,
        payment_currency: "INR",
      },
    ],
    ...overrides,
  };
}

function reconExpectation(overrides = {}) {
  return {
    merchantOrderId: RECON_ORDER_ID,
    cfOrderId: "cf_order_recon_1",
    amountPaise: 9900,
    currency: "INR",
    studentId: RECON_STUDENT_ID,
    ...overrides,
  };
}

function fakeSequenceFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (next.throws) throw next.throws;
    return new Response(typeof next.body === "string" ? next.body : JSON.stringify(next.body), {
      status: next.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetchImpl, calls };
}

test("buildCashfreeNotifyUrl only emits an HTTPS webhook URL derived from the origin", () => {
  assert.equal(
    buildCashfreeNotifyUrl("https://www.yrnovatech.in"),
    "https://www.yrnovatech.in/api/webhooks/cashfree",
  );
  assert.equal(
    buildCashfreeNotifyUrl("https://preview.example.com/some/path?x=1"),
    "https://preview.example.com/api/webhooks/cashfree",
  );
  assert.equal(buildCashfreeNotifyUrl("http://localhost:5173"), null);
  assert.equal(buildCashfreeNotifyUrl("http://yrnovatech.in"), null);
  assert.equal(buildCashfreeNotifyUrl("javascript:alert(1)"), null);
  assert.equal(buildCashfreeNotifyUrl("not a url"), null);
  assert.equal(buildCashfreeNotifyUrl(""), null);
  assert.equal(buildCashfreeNotifyUrl(null), null);
  assert.equal(PAYLOAD.order_meta.notify_url, "https://www.yrnovatech.in/api/webhooks/cashfree");
});

test("buildCashfreeCustomerId sanitizes to Cashfree's accepted character space", () => {
  assert.equal(buildCashfreeCustomerId(RECON_STUDENT_ID), RECON_STUDENT_ID.replace(/-/g, ""));
  assert.equal(buildCashfreeCustomerId("ab-12 / 34"), "ab1234");
  assert.equal(buildCashfreeCustomerId("!!!"), "yrnovatechstudent");
  assert.equal(buildCashfreeCustomerId(""), "yrnovatechstudent");
  assert.equal(buildCashfreeCustomerId("a".repeat(80)).length, 50);
});

test("parseCashfreePayment and parseCashfreePaymentsResponse normalize paise and status", () => {
  assert.deepEqual(
    parseCashfreePayment({
      cf_payment_id: 123,
      payment_status: "success",
      payment_amount: "99.00",
      payment_currency: "inr",
    }),
    {
      cfPaymentId: "123",
      paymentStatus: "SUCCESS",
      amountPaise: 9900,
      currency: "INR",
    },
  );
  assert.deepEqual(parseCashfreePayment({ payment_amount: 99.999 }), {
    cfPaymentId: null,
    paymentStatus: null,
    amountPaise: null,
    currency: null,
  });
  assert.equal(parseCashfreePayment(null), null);
  assert.equal(parseCashfreePayment("not an object"), null);

  const payment = {
    cf_payment_id: "p1",
    payment_status: "SUCCESS",
    payment_amount: 99,
    payment_currency: "INR",
  };
  assert.deepEqual(parseCashfreePaymentsResponse([payment, null]), [
    {
      cfPaymentId: "p1",
      paymentStatus: "SUCCESS",
      amountPaise: 9900,
      currency: "INR",
    },
  ]);
  assert.equal(parseCashfreePaymentsResponse({ data: [payment] })?.length, 1);
  assert.equal(parseCashfreePaymentsResponse({ payments: [payment] })?.length, 1);
  assert.deepEqual(parseCashfreePaymentsResponse([]), []);
  assert.equal(parseCashfreePaymentsResponse(null), null);
  assert.equal(parseCashfreePaymentsResponse({ data: "nope" }), null);
});

test("parseCashfreeOrderResponse extracts order snapshot and embedded payments", () => {
  assert.equal(parseCashfreeOrderResponse(null), null);
  assert.equal(parseCashfreeOrderResponse("not an object"), null);
  assert.deepEqual(parseCashfreeOrderResponse({}), {
    merchantOrderId: null,
    cfOrderId: null,
    amountPaise: null,
    currency: null,
    orderStatus: null,
    customerId: null,
    orderTags: null,
    embeddedPayments: [],
  });

  const parsed = parseCashfreeOrderResponse({
    order_id: RECON_ORDER_ID,
    cf_order_id: "cf_order_recon_1",
    order_amount: 99,
    order_currency: "inr",
    order_status: "paid",
    customer_details: { customer_id: RECON_CUSTOMER_ID },
    order_tags: { product: "certificate", attempt: 2, ignored: { nested: true } },
    payment: {
      cf_payment_id: "cf_pay_recon_1",
      payment_status: "success",
      payment_amount: "99.00",
      payment_currency: "inr",
    },
  });
  assert.deepEqual(parsed, {
    merchantOrderId: RECON_ORDER_ID,
    cfOrderId: "cf_order_recon_1",
    amountPaise: 9900,
    currency: "INR",
    orderStatus: "PAID",
    customerId: RECON_CUSTOMER_ID,
    orderTags: { product: "certificate", attempt: "2" },
    embeddedPayments: [
      {
        cfPaymentId: "cf_pay_recon_1",
        paymentStatus: "SUCCESS",
        amountPaise: 9900,
        currency: "INR",
      },
    ],
  });
});

test("getCashfreeOrder calls GET /orders/{order_id} with server auth headers", async () => {
  const { fetchImpl, calls } = fakeFetch({ body: providerOrder() });
  const order = await getCashfreeOrder(CONFIG, RECON_ORDER_ID, fetchImpl);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://sandbox.cashfree.com/pg/orders/${RECON_ORDER_ID}`);
  assert.equal(calls[0].init.method, "GET");
  assert.deepEqual(calls[0].init.headers, {
    accept: "application/json",
    "x-client-id": APP_ID,
    "x-client-secret": SECRET,
    "x-api-version": "2025-01-01",
  });
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(order.merchantOrderId, RECON_ORDER_ID);
  assert.equal(order.cfOrderId, "cf_order_recon_1");
  assert.equal(order.amountPaise, 9900);
  assert.equal(order.orderStatus, "PAID");
  assert.equal(order.customerId, RECON_CUSTOMER_ID);
});

test("getCashfreeOrderPayments calls GET /orders/{order_id}/payments", async () => {
  const { fetchImpl, calls } = fakeFetch({
    body: {
      data: [
        {
          cf_payment_id: 456,
          payment_status: "SUCCESS",
          payment_amount: 99,
          payment_currency: "INR",
        },
      ],
    },
  });
  const payments = await getCashfreeOrderPayments(CONFIG, RECON_ORDER_ID, fetchImpl);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://sandbox.cashfree.com/pg/orders/${RECON_ORDER_ID}/payments`);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(payments.length, 1);
  assert.equal(payments[0].cfPaymentId, "456");
});

test("Cashfree GET helpers reject invalid order ids and unreadable or failed responses", async () => {
  const { fetchImpl, calls } = fakeFetch({ body: providerOrder() });
  for (const badId of ["", "ab", "bad id!", "x".repeat(46)]) {
    await assert.rejects(
      () => getCashfreeOrder(CONFIG, badId, fetchImpl),
      (error) =>
        error instanceof CashfreeApiError && /Invalid Cashfree order id/.test(error.message),
    );
    await assert.rejects(
      () => getCashfreeOrderPayments(CONFIG, badId, fetchImpl),
      (error) =>
        error instanceof CashfreeApiError && /Invalid Cashfree order id/.test(error.message),
    );
  }
  assert.equal(calls.length, 0);

  const unreadableOrder = fakeFetch({ body: "not json" });
  await assert.rejects(
    () => getCashfreeOrder(CONFIG, RECON_ORDER_ID, unreadableOrder.fetchImpl),
    (error) => error instanceof CashfreeApiError && /unreadable order response/.test(error.message),
  );

  const unreadablePayments = fakeFetch({ body: "not json" });
  await assert.rejects(
    () => getCashfreeOrderPayments(CONFIG, RECON_ORDER_ID, unreadablePayments.fetchImpl),
    (error) =>
      error instanceof CashfreeApiError && /unreadable payments response/.test(error.message),
  );

  const providerError = fakeFetch({
    status: 404,
    body: { code: "order_not_found", message: "Order not found" },
  });
  await assert.rejects(
    () => getCashfreeOrder(CONFIG, RECON_ORDER_ID, providerError.fetchImpl),
    (error) => {
      assert.ok(error instanceof CashfreeApiError);
      assert.equal(error.status, 404);
      assert.equal(error.providerCode, "order_not_found");
      assert.match(error.message, /HTTP 404/);
      assert.ok(!error.message.includes(SECRET));
      return true;
    },
  );

  const network = fakeSequenceFetch([{ throws: new TypeError("fetch failed") }]);
  await assert.rejects(
    () => getCashfreeOrder(CONFIG, RECON_ORDER_ID, network.fetchImpl),
    (error) => error instanceof CashfreeApiError && error.message === "Unable to reach Cashfree.",
  );

  const abort = new Error("aborted");
  abort.name = "AbortError";
  const timeout = fakeSequenceFetch([{ throws: abort }]);
  await assert.rejects(
    () => getCashfreeOrder(CONFIG, RECON_ORDER_ID, timeout.fetchImpl),
    (error) => error instanceof CashfreeApiError && /order lookup timed out/.test(error.message),
  );
});

test("reconcileCashfreeOrder settles a verified PAID order with a matching embedded payment", async () => {
  const { fetchImpl, calls } = fakeFetch({ body: providerOrder() });
  const result = await reconcileCashfreeOrder(CONFIG, reconExpectation(), fetchImpl);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(result.paid, true);
  assert.equal(result.orderStatus, "PAID");
  assert.equal(result.cfOrderId, "cf_order_recon_1");
  assert.equal(result.cfPaymentId, "cf_pay_recon_1");
  assert.equal(result.amountPaise, 9900);
  assert.equal(result.currency, "INR");
  assert.deepEqual(result.evidence, {
    source: "cashfree_order_api",
    order: {
      order_id: RECON_ORDER_ID,
      cf_order_id: "cf_order_recon_1",
      order_amount: 99,
      order_currency: "INR",
      order_status: "PAID",
      customer_id: RECON_CUSTOMER_ID,
    },
    payment: {
      cf_payment_id: "cf_pay_recon_1",
      payment_status: "SUCCESS",
      payment_amount: 99,
      payment_currency: "INR",
    },
  });
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes(SECRET));
  assert.ok(!serialized.includes(APP_ID));
});

test("reconcileCashfreeOrder fetches /payments when the PAID order has no embedded payments", async () => {
  const { fetchImpl, calls } = fakeSequenceFetch([
    { body: providerOrder({ payments: [] }) },
    {
      body: [
        {
          cf_payment_id: "cf_pay_pending",
          payment_status: "PENDING",
          payment_amount: 99,
          payment_currency: "INR",
        },
        {
          cf_payment_id: "cf_pay_fetched",
          payment_status: "SUCCESS",
          payment_amount: 99,
          payment_currency: "INR",
        },
      ],
    },
  ]);

  const result = await reconcileCashfreeOrder(
    CONFIG,
    reconExpectation({ cfOrderId: null }),
    fetchImpl,
  );

  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, `https://sandbox.cashfree.com/pg/orders/${RECON_ORDER_ID}/payments`);
  assert.equal(calls[1].init.method, "GET");
  assert.equal(result.paid, true);
  assert.equal(result.cfPaymentId, "cf_pay_fetched");
});

test("reconcileCashfreeOrder never settles non-PAID, unpaid or pending-only orders", async () => {
  const active = fakeSequenceFetch([
    { body: providerOrder({ order_status: "ACTIVE", payments: [] }) },
  ]);
  const activeResult = await reconcileCashfreeOrder(CONFIG, reconExpectation(), active.fetchImpl);
  assert.equal(active.calls.length, 1);
  assert.equal(activeResult.paid, false);
  assert.equal(activeResult.orderStatus, "ACTIVE");
  assert.equal(activeResult.cfPaymentId, null);
  assert.equal(activeResult.amountPaise, 9900);
  assert.deepEqual(activeResult.evidence.payment, null);

  const pending = fakeSequenceFetch([
    { body: providerOrder({ payments: [] }) },
    {
      body: [
        {
          cf_payment_id: "cf_pay_pending",
          payment_status: "PENDING",
          payment_amount: 99,
          payment_currency: "INR",
        },
      ],
    },
  ]);
  const pendingResult = await reconcileCashfreeOrder(CONFIG, reconExpectation(), pending.fetchImpl);
  assert.equal(pending.calls.length, 2);
  assert.equal(pendingResult.paid, false);
  assert.equal(pendingResult.orderStatus, "PAID");
  assert.equal(pendingResult.cfPaymentId, null);

  const noPayments = fakeSequenceFetch([{ body: providerOrder({ payments: [] }) }, { body: [] }]);
  const noPaymentsResult = await reconcileCashfreeOrder(
    CONFIG,
    reconExpectation(),
    noPayments.fetchImpl,
  );
  assert.equal(noPaymentsResult.paid, false);
  assert.equal(noPaymentsResult.cfPaymentId, null);
});

test("reconcileCashfreeOrder fails closed on order identity, customer, amount, currency and tag mismatches", async () => {
  const cases = [
    [providerOrder({ order_id: "OTHER-ORDER" }), /order id did not match/],
    [providerOrder({ cf_order_id: "" }), /verifiable order id/],
    [providerOrder({ order_amount: 98 }), /amount did not match/],
    [providerOrder({ order_currency: "USD" }), /currency did not match/],
    [
      providerOrder({ customer_details: { customer_id: "other-customer" } }),
      /customer did not match/,
    ],
    [providerOrder({ order_tags: { product: "other-product" } }), /product tag did not match/],
    ["not json", /unreadable order response/],
  ];

  for (const [body, pattern] of cases) {
    const { fetchImpl, calls } = fakeFetch({ body });
    await assert.rejects(
      () => reconcileCashfreeOrder(CONFIG, reconExpectation(), fetchImpl),
      (error) => {
        assert.ok(error instanceof CashfreeApiError);
        assert.match(error.message, pattern);
        assert.ok(!error.message.includes(SECRET));
        return true;
      },
    );
    assert.equal(calls.length, 1);
  }

  const snapshot = fakeFetch({ body: providerOrder() });
  await assert.rejects(
    () =>
      reconcileCashfreeOrder(
        CONFIG,
        reconExpectation({ cfOrderId: "cf_order_other" }),
        snapshot.fetchImpl,
      ),
    (error) => error instanceof CashfreeApiError && /order snapshot/.test(error.message),
  );
  assert.equal(snapshot.calls.length, 1);
});

test("reconcileCashfreeOrder fails closed on payment mismatches and multiple successful payments", async () => {
  const mismatchCases = [
    [
      providerOrder({
        payments: [
          {
            cf_payment_id: "cf_pay_recon_1",
            payment_status: "SUCCESS",
            payment_amount: 98,
            payment_currency: "INR",
          },
        ],
      }),
      /payment amount or currency did not match/,
    ],
    [
      providerOrder({
        payments: [
          {
            cf_payment_id: "cf_pay_recon_1",
            payment_status: "SUCCESS",
            payment_amount: 99,
            payment_currency: "USD",
          },
        ],
      }),
      /payment amount or currency did not match/,
    ],
    [
      providerOrder({
        payments: [
          {
            cf_payment_id: "cf_pay_ok",
            payment_status: "SUCCESS",
            payment_amount: 99,
            payment_currency: "INR",
          },
          {
            cf_payment_id: "cf_pay_bad_amount",
            payment_status: "SUCCESS",
            payment_amount: 98,
            payment_currency: "INR",
          },
        ],
      }),
      /payment amount or currency did not match/,
    ],
    [
      providerOrder({
        payments: [
          {
            cf_payment_id: "cf_pay_one",
            payment_status: "SUCCESS",
            payment_amount: 99,
            payment_currency: "INR",
          },
          {
            cf_payment_id: "cf_pay_two",
            payment_status: "SUCCESS",
            payment_amount: 99,
            payment_currency: "INR",
          },
        ],
      }),
      /Multiple successful Cashfree payments/,
    ],
    [
      providerOrder({
        payments: [
          {
            cf_payment_id: null,
            payment_status: "SUCCESS",
            payment_amount: 99,
            payment_currency: "INR",
          },
        ],
      }),
      /payment amount or currency did not match/,
    ],
  ];

  for (const [body, pattern] of mismatchCases) {
    const { fetchImpl, calls } = fakeFetch({ body });
    await assert.rejects(
      () => reconcileCashfreeOrder(CONFIG, reconExpectation(), fetchImpl),
      (error) => {
        assert.ok(error instanceof CashfreeApiError);
        assert.match(error.message, pattern);
        assert.ok(!error.message.includes(SECRET));
        return true;
      },
    );
    assert.equal(calls.length, 1);
  }
});

test("reconcileCashfreeOrder validates local expectation and surfaces payment lookup failures", async () => {
  const { fetchImpl, calls } = fakeFetch({ body: providerOrder() });
  for (const [override, pattern] of [
    [{ merchantOrderId: "bad id!" }, /Invalid Cashfree order id/],
    [{ amountPaise: 0 }, /Invalid local certificate order amount/],
    [{ amountPaise: 99.5 }, /Invalid local certificate order amount/],
    [{ currency: "USD" }, /Invalid local certificate order currency/],
  ]) {
    await assert.rejects(
      () => reconcileCashfreeOrder(CONFIG, reconExpectation(override), fetchImpl),
      (error) => error instanceof CashfreeApiError && pattern.test(error.message),
    );
  }
  assert.equal(calls.length, 0);

  const paymentLookupFailure = fakeSequenceFetch([
    { body: providerOrder({ payments: [] }) },
    { status: 503, body: { code: "service_unavailable", message: "Try later" } },
  ]);
  await assert.rejects(
    () => reconcileCashfreeOrder(CONFIG, reconExpectation(), paymentLookupFailure.fetchImpl),
    (error) => {
      assert.ok(error instanceof CashfreeApiError);
      assert.equal(error.status, 503);
      assert.equal(error.providerCode, "service_unavailable");
      assert.ok(!error.message.includes(SECRET));
      return true;
    },
  );
  assert.equal(paymentLookupFailure.calls.length, 2);
});
