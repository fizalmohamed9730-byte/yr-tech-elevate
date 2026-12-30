import test from "node:test";
import assert from "node:assert/strict";

import {
  REGISTRATION_COMPLETION_STORAGE_KEY,
  buildPendingRegistrationCompletion,
  clearPendingRegistrationCompletion,
  flushPendingRegistrationCompletion,
  normalizeRegistrationCouponCode,
  parsePendingRegistrationCompletion,
  readPendingRegistrationCompletion,
  registrationCouponNotice,
  runRegistrationCompletion,
  signInAndWaitForSession,
  waitForSessionUserId,
  writePendingRegistrationCompletion,
} from "../src/lib/registration-completion.ts";
import {
  CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE,
  CERTIFICATE_PAYMENT_UNAVAILABLE_CODE,
} from "../src/lib/certificate-payment-release.ts";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const DOMAIN_ID = "33333333-3333-4333-8333-333333333333";
const CREATED_AT = "2026-12-28T10:00:00.000Z";

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function createSleep() {
  const calls = [];
  return {
    calls,
    sleep: async (ms) => {
      calls.push(ms);
    },
  };
}

function sessionFor(userId) {
  return { data: { session: userId ? { user: { id: userId } } : null }, error: null };
}

function pendingJson(overrides = {}) {
  return JSON.stringify({
    version: 1,
    userId: USER_ID,
    email: "student@example.com",
    domainId: DOMAIN_ID,
    duration: "2 Months",
    couponCode: "SAVE100",
    createdAt: CREATED_AT,
    ...overrides,
  });
}

/* -------------------------------------------------------------------------- */
/* Pending intent parsing and storage                                         */
/* -------------------------------------------------------------------------- */

test("buildPendingRegistrationCompletion keeps only the minimal allow-listed intent", () => {
  const pending = buildPendingRegistrationCompletion({
    userId: USER_ID,
    email: "  Student@Example.COM ",
    domainId: DOMAIN_ID,
    duration: " 2 Months ",
    couponCode: " save100 ",
    createdAt: CREATED_AT,
  });

  assert.deepEqual(pending, {
    version: 1,
    userId: USER_ID,
    email: "student@example.com",
    domainId: DOMAIN_ID,
    duration: "2 Months",
    couponCode: "SAVE100",
    createdAt: CREATED_AT,
  });
  assert.deepEqual(Object.keys(pending).sort(), [
    "couponCode",
    "createdAt",
    "domainId",
    "duration",
    "email",
    "userId",
    "version",
  ]);
});

test("parsePendingRegistrationCompletion strips unknown fields such as passwords and entitlements", () => {
  const parsed = parsePendingRegistrationCompletion({
    version: 1,
    userId: USER_ID,
    email: "student@example.com",
    domainId: DOMAIN_ID,
    duration: "1 Month",
    couponCode: "SAVE100",
    createdAt: CREATED_AT,
    password: "super-secret-password",
    entitlement: { status: "settled", amount_paise: 0 },
    amount_paise: 0,
    payment_allowed: true,
  });

  assert.ok(parsed);
  assert.deepEqual(Object.keys(parsed).sort(), [
    "couponCode",
    "createdAt",
    "domainId",
    "duration",
    "email",
    "userId",
    "version",
  ]);
  assert.equal("password" in parsed, false);
  assert.equal("entitlement" in parsed, false);
  assert.equal("amount_paise" in parsed, false);
  assert.equal("payment_allowed" in parsed, false);
  assert.doesNotMatch(JSON.stringify(parsed), /super-secret|entitlement|amount_paise|settled/);
});

test("parsePendingRegistrationCompletion rejects malformed identities and drops invalid optional fields", () => {
  assert.equal(parsePendingRegistrationCompletion("not json"), null);
  assert.equal(parsePendingRegistrationCompletion(pendingJson({ version: 2 })), null);
  assert.equal(parsePendingRegistrationCompletion(pendingJson({ userId: "not-a-uuid" })), null);
  assert.equal(parsePendingRegistrationCompletion(pendingJson({ email: "not-an-email" })), null);
  assert.equal(parsePendingRegistrationCompletion(pendingJson({ createdAt: "not-a-date" })), null);

  const parsed = parsePendingRegistrationCompletion(
    pendingJson({
      domainId: "not-a-domain",
      duration: "12 Months",
      couponCode: "bad\ncode",
    }),
  );
  assert.ok(parsed);
  assert.equal(parsed.domainId, undefined);
  assert.equal(parsed.duration, undefined);
  assert.equal(parsed.couponCode, undefined);
  assert.equal(parsed.userId, USER_ID);
  assert.equal(parsed.email, "student@example.com");
});

test("pending registration storage round-trips and cleans up corrupt values", () => {
  const storage = createStorage();
  const pending = buildPendingRegistrationCompletion({
    userId: USER_ID,
    email: "student@example.com",
    domainId: DOMAIN_ID,
    duration: "3 Months",
    couponCode: "SAVE100",
    createdAt: CREATED_AT,
  });

  assert.equal(writePendingRegistrationCompletion(pending, storage), true);
  assert.deepEqual(readPendingRegistrationCompletion(storage), pending);
  clearPendingRegistrationCompletion(storage);
  assert.equal(readPendingRegistrationCompletion(storage), null);

  assert.equal(writePendingRegistrationCompletion(null, storage), false);
  storage.setItem(REGISTRATION_COMPLETION_STORAGE_KEY, "{broken");
  assert.equal(readPendingRegistrationCompletion(storage), null);
  assert.equal(storage.getItem(REGISTRATION_COMPLETION_STORAGE_KEY), null);
});

test("pending registration storage fails closed when storage throws or is unavailable", () => {
  const throwing = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("quota");
    },
    removeItem() {
      throw new Error("denied");
    },
  };
  const pending = buildPendingRegistrationCompletion({
    userId: USER_ID,
    email: "student@example.com",
  });
  assert.equal(writePendingRegistrationCompletion(pending, throwing), false);
  assert.equal(readPendingRegistrationCompletion(throwing), null);
  assert.doesNotThrow(() => clearPendingRegistrationCompletion(throwing));
  assert.doesNotThrow(() => clearPendingRegistrationCompletion(null));
  assert.equal(normalizeRegistrationCouponCode("  save100 "), "SAVE100");
  assert.equal(normalizeRegistrationCouponCode("bad\ncode"), undefined);
});

/* -------------------------------------------------------------------------- */
/* Session wait / sign-in retry                                               */
/* -------------------------------------------------------------------------- */

test("waitForSessionUserId retries until the expected user session is readable", async () => {
  const { calls, sleep } = createSleep();
  let reads = 0;
  const id = await waitForSessionUserId(
    async () => {
      reads++;
      if (reads === 1) throw new Error("storage busy");
      if (reads === 2) return sessionFor(OTHER_USER_ID);
      return sessionFor(USER_ID);
    },
    { attempts: 4, delayMs: 25, expectedUserId: USER_ID, sleep },
  );

  assert.equal(id, USER_ID);
  assert.equal(reads, 3);
  assert.deepEqual(calls, [25, 25]);
});

test("waitForSessionUserId returns null when the expected session never appears", async () => {
  const { calls, sleep } = createSleep();
  const id = await waitForSessionUserId(async () => sessionFor(OTHER_USER_ID), {
    attempts: 3,
    delayMs: 10,
    expectedUserId: USER_ID,
    sleep,
  });
  assert.equal(id, null);
  assert.deepEqual(calls, [10, 10]);
});

test("waitForSessionUserId times out a hanging session read without throwing", async () => {
  const id = await waitForSessionUserId(() => new Promise(() => {}), {
    attempts: 1,
    timeoutMs: 10,
  });
  assert.equal(id, null);
});

test("signInAndWaitForSession returns a ready session for the expected user", async () => {
  const { calls, sleep } = createSleep();
  let sessionReady = false;
  const outcome = await signInAndWaitForSession({
    signIn: async (credentials) => {
      assert.deepEqual(credentials, { email: "student@example.com", password: "pw" });
      sessionReady = true;
      return { data: { user: { id: USER_ID }, session: { access_token: "t" } }, error: null };
    },
    getSession: async () => (sessionReady ? sessionFor(USER_ID) : sessionFor(null)),
    email: "student@example.com",
    password: "pw",
    expectedUserId: USER_ID,
    sleep,
  });

  assert.deepEqual(outcome, {
    sessionReady: true,
    userId: USER_ID,
    error: null,
    timedOut: false,
  });
  assert.deepEqual(calls, []);
});

test("signInAndWaitForSession waits through a session propagation lag", async () => {
  const { calls, sleep } = createSleep();
  let reads = 0;
  const outcome = await signInAndWaitForSession({
    signIn: async () => ({
      data: { user: { id: USER_ID }, session: null },
      error: null,
    }),
    getSession: async () => {
      reads++;
      return reads >= 3 ? sessionFor(USER_ID) : sessionFor(null);
    },
    email: "student@example.com",
    password: "pw",
    expectedUserId: USER_ID,
    sessionAttempts: 5,
    sessionDelayMs: 30,
    sleep,
  });

  assert.equal(outcome.sessionReady, true);
  assert.equal(outcome.userId, USER_ID);
  assert.deepEqual(calls, [30, 30]);
});

test("signInAndWaitForSession retries a transient network failure", async () => {
  const { calls, sleep } = createSleep();
  let attempts = 0;
  let sessionReady = false;
  const outcome = await signInAndWaitForSession({
    signIn: async () => {
      attempts++;
      if (attempts === 1) throw new Error("Failed to fetch");
      sessionReady = true;
      return { data: { user: { id: USER_ID }, session: {} }, error: null };
    },
    getSession: async () => (sessionReady ? sessionFor(USER_ID) : sessionFor(null)),
    email: "student@example.com",
    password: "pw",
    expectedUserId: USER_ID,
    signInAttempts: 2,
    sessionAttempts: 1,
    retryDelayMs: 40,
    sleep,
  });

  assert.equal(attempts, 2);
  assert.equal(outcome.sessionReady, true);
  assert.deepEqual(calls, [40]);
});

test("signInAndWaitForSession does not retry invalid credentials", async () => {
  const { calls, sleep } = createSleep();
  let attempts = 0;
  const error = { code: "invalid_credentials", message: "Invalid login credentials", status: 400 };
  const outcome = await signInAndWaitForSession({
    signIn: async () => {
      attempts++;
      return { data: { user: null, session: null }, error };
    },
    getSession: async () => sessionFor(null),
    email: "student@example.com",
    password: "wrong",
    signInAttempts: 2,
    sessionAttempts: 3,
    retryDelayMs: 40,
    sleep,
  });

  assert.equal(attempts, 1);
  assert.equal(outcome.sessionReady, false);
  assert.equal(outcome.error, error);
  assert.deepEqual(calls, []);
});

test("signInAndWaitForSession reports a timeout without repeating the full wait", async () => {
  const { sleep } = createSleep();
  let attempts = 0;
  const outcome = await signInAndWaitForSession({
    signIn: () => {
      attempts++;
      return new Promise(() => {});
    },
    getSession: async () => sessionFor(null),
    email: "student@example.com",
    password: "pw",
    signInAttempts: 2,
    sessionAttempts: 1,
    timeoutMs: 10,
    sleep,
  });

  assert.equal(attempts, 1);
  assert.equal(outcome.sessionReady, false);
  assert.equal(outcome.timedOut, true);
});

test("signInAndWaitForSession rejects a session belonging to another user", async () => {
  const { sleep } = createSleep();
  const outcome = await signInAndWaitForSession({
    signIn: async () => ({ data: { user: { id: USER_ID }, session: null }, error: null }),
    getSession: async () => sessionFor(OTHER_USER_ID),
    email: "student@example.com",
    password: "pw",
    expectedUserId: USER_ID,
    signInAttempts: 1,
    sessionAttempts: 2,
    sleep,
  });

  assert.equal(outcome.sessionReady, false);
  assert.equal(outcome.userId, USER_ID);
});

/* -------------------------------------------------------------------------- */
/* Registration completion persistence and retry                              */
/* -------------------------------------------------------------------------- */

test("runRegistrationCompletion persists the intent and skips the server call when no session exists", async () => {
  const storage = createStorage();
  let called = 0;

  const result = await runRegistrationCompletion({
    userId: USER_ID,
    email: "Student@Example.com",
    intent: { domainId: DOMAIN_ID, duration: "2 Months", couponCode: " save100 " },
    sessionReady: false,
    complete: async () => {
      called++;
      return { ok: true };
    },
    storage,
    now: () => new Date(CREATED_AT),
  });

  assert.equal(result.status, "pending_session");
  assert.equal(result.errorCode, "SESSION_UNAVAILABLE");
  assert.equal(result.pendingSaved, true);
  assert.equal(called, 0);
  assert.deepEqual(readPendingRegistrationCompletion(storage), {
    version: 1,
    userId: USER_ID,
    email: "student@example.com",
    domainId: DOMAIN_ID,
    duration: "2 Months",
    couponCode: "SAVE100",
    createdAt: CREATED_AT,
  });
});

test("runRegistrationCompletion persists before calling the server and clears after success", async () => {
  const storage = createStorage();
  const payloads = [];
  let pendingDuringCall = null;

  const result = await runRegistrationCompletion({
    userId: USER_ID,
    email: "student@example.com",
    intent: { domainId: DOMAIN_ID, duration: "1 Month", couponCode: "SAVE100" },
    sessionReady: true,
    storage,
    complete: async (payload) => {
      payloads.push(payload);
      pendingDuringCall = readPendingRegistrationCompletion(storage);
      return { ok: true, internship_id: "internship-1", coupon: { ok: true, applied: true } };
    },
  });

  assert.equal(result.status, "completed");
  assert.equal(result.pendingSaved, true);
  assert.equal(result.errorCode, null);
  assert.deepEqual(payloads, [{ domainId: DOMAIN_ID, duration: "1 Month", couponCode: "SAVE100" }]);
  assert.equal(pendingDuringCall?.userId, USER_ID);
  assert.equal(readPendingRegistrationCompletion(storage), null);
});

test("runRegistrationCompletion retries retryable enrollment errors and keeps pending until success", async () => {
  const storage = createStorage();
  const { calls, sleep } = createSleep();
  let attempts = 0;

  const result = await runRegistrationCompletion({
    userId: USER_ID,
    email: "student@example.com",
    intent: { domainId: DOMAIN_ID, duration: "2 Months", couponCode: "SAVE100" },
    sessionReady: true,
    storage,
    sleep,
    completionAttempts: 2,
    retryDelayMs: 20,
    complete: async () => {
      attempts++;
      if (attempts === 1) return { ok: false, error_code: "PROFILE_NOT_READY" };
      return { ok: true, coupon: { ok: true, already_applied: true } };
    },
  });

  assert.equal(attempts, 2);
  assert.equal(result.status, "completed");
  assert.deepEqual(calls, [20]);
  assert.equal(readPendingRegistrationCompletion(storage), null);
});

test("runRegistrationCompletion keeps the pending intent after exhausted transient failures", async () => {
  const storage = createStorage();
  const { calls, sleep } = createSleep();
  let attempts = 0;

  const result = await runRegistrationCompletion({
    userId: USER_ID,
    email: "student@example.com",
    intent: { domainId: DOMAIN_ID, duration: "2 Months", couponCode: "SAVE100" },
    sessionReady: true,
    storage,
    sleep,
    completionAttempts: 2,
    retryDelayMs: 20,
    complete: async () => {
      attempts++;
      throw new Error("Unauthorized");
    },
  });

  assert.equal(attempts, 2);
  assert.equal(result.status, "pending_retry");
  assert.equal(result.errorCode, "REQUEST_FAILED");
  assert.deepEqual(calls, [20]);
  assert.equal(readPendingRegistrationCompletion(storage)?.couponCode, "SAVE100");
});

test("runRegistrationCompletion clears the pending intent on a permanent validation failure", async () => {
  const storage = createStorage();
  const result = await runRegistrationCompletion({
    userId: USER_ID,
    email: "student@example.com",
    intent: { domainId: DOMAIN_ID, duration: "2 Months" },
    sessionReady: true,
    storage,
    complete: async () => ({ ok: false, error_code: "INVALID_DOMAIN" }),
  });

  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "INVALID_DOMAIN");
  assert.equal(readPendingRegistrationCompletion(storage), null);
});

/* -------------------------------------------------------------------------- */
/* Flush on later sign-in and neutral coupon notices                          */
/* -------------------------------------------------------------------------- */

test("registrationCouponNotice handles success, deferred payment, neutral free-cohort, and error notices", () => {
  assert.deepEqual(registrationCouponNotice("save100", { ok: true, applied: true }), {
    kind: "success",
    message: "Coupon applied.",
  });
  assert.deepEqual(registrationCouponNotice("SAVE100", { ok: true, already_applied: true }), {
    kind: "success",
    message: "Coupon applied.",
  });
  assert.equal(registrationCouponNotice("SAVE100", { ok: true, already_covered: true }), null);
  assert.deepEqual(
    registrationCouponNotice("SAVE100", { ok: false, error_code: "COUPON_UNAVAILABLE" }),
    { kind: "error", message: "Coupon could not be applied." },
  );
  assert.deepEqual(registrationCouponNotice("SAVE100", null), {
    kind: "error",
    message: "Coupon could not be applied.",
  });
  assert.deepEqual(
    registrationCouponNotice("SAVE100", {
      ok: false,
      error_code: CERTIFICATE_PAYMENT_UNAVAILABLE_CODE,
      error: CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE,
      retryable: true,
    }),
    { kind: "info", message: CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE },
  );
  assert.equal(registrationCouponNotice("", { ok: true, applied: true }), null);
  assert.equal(registrationCouponNotice(undefined, { ok: true, applied: true }), null);
});

test("flushPendingRegistrationCompletion is a no-op when nothing is queued", async () => {
  const storage = createStorage();
  let called = 0;
  const result = await flushPendingRegistrationCompletion({
    userId: USER_ID,
    storage,
    complete: async () => {
      called++;
      return { ok: true };
    },
  });
  assert.deepEqual(result, {
    status: "none",
    completion: null,
    couponNotice: null,
    errorCode: null,
  });
  assert.equal(called, 0);
});

test("flushPendingRegistrationCompletion never applies another user's pending intent", async () => {
  const storage = createStorage({ [REGISTRATION_COMPLETION_STORAGE_KEY]: pendingJson() });
  let called = 0;
  const result = await flushPendingRegistrationCompletion({
    userId: OTHER_USER_ID,
    storage,
    complete: async () => {
      called++;
      return { ok: true };
    },
  });

  assert.equal(result.status, "foreign");
  assert.equal(called, 0);
  assert.equal(readPendingRegistrationCompletion(storage)?.userId, USER_ID);
});

test("flushPendingRegistrationCompletion completes the stored intent and clears it", async () => {
  const storage = createStorage({ [REGISTRATION_COMPLETION_STORAGE_KEY]: pendingJson() });
  const payloads = [];
  const result = await flushPendingRegistrationCompletion({
    userId: USER_ID,
    storage,
    complete: async (payload) => {
      payloads.push(payload);
      return {
        ok: true,
        coupon: { ok: true, applied: true },
      };
    },
  });

  assert.equal(result.status, "completed");
  assert.deepEqual(payloads, [
    { domainId: DOMAIN_ID, duration: "2 Months", couponCode: "SAVE100" },
  ]);
  assert.deepEqual(result.couponNotice, { kind: "success", message: "Coupon applied." });
  assert.equal(readPendingRegistrationCompletion(storage), null);
});

test("flushPendingRegistrationCompletion ignores tampered extra fields in stored JSON", async () => {
  const storage = createStorage({
    [REGISTRATION_COMPLETION_STORAGE_KEY]: JSON.stringify({
      ...JSON.parse(pendingJson()),
      password: "should-never-be-used",
      amount_paise: 0,
      entitlement: { status: "settled" },
    }),
  });
  const payloads = [];
  const result = await flushPendingRegistrationCompletion({
    userId: USER_ID,
    storage,
    complete: async (payload) => {
      payloads.push(payload);
      return { ok: true, coupon: { ok: true, applied: true } };
    },
  });

  assert.equal(result.status, "completed");
  assert.deepEqual(payloads, [
    { domainId: DOMAIN_ID, duration: "2 Months", couponCode: "SAVE100" },
  ]);
  assert.doesNotMatch(JSON.stringify(payloads), /password|amount|entitlement|settled/);
});

test("flushPendingRegistrationCompletion surfaces a rejected coupon as a neutral error", async () => {
  const storage = createStorage({ [REGISTRATION_COMPLETION_STORAGE_KEY]: pendingJson() });
  const result = await flushPendingRegistrationCompletion({
    userId: USER_ID,
    storage,
    complete: async () => ({
      ok: true,
      coupon: { ok: false, error_code: "COUPON_UNAVAILABLE" },
    }),
  });

  assert.equal(result.status, "completed");
  assert.deepEqual(result.couponNotice, {
    kind: "error",
    message: "Coupon could not be applied.",
  });
  assert.equal(readPendingRegistrationCompletion(storage), null);
});

test("flushPendingRegistrationCompletion keeps a pending intent when completion is still unavailable", async () => {
  const storage = createStorage({
    [REGISTRATION_COMPLETION_STORAGE_KEY]: pendingJson({ couponCode: undefined }),
  });
  const { calls, sleep } = createSleep();
  let attempts = 0;
  const result = await flushPendingRegistrationCompletion({
    userId: USER_ID,
    storage,
    sleep,
    completionAttempts: 2,
    retryDelayMs: 15,
    complete: async () => {
      attempts++;
      return { ok: false, error_code: "ENROLLMENT_NOT_READY" };
    },
  });

  assert.equal(attempts, 2);
  assert.equal(result.status, "pending_retry");
  assert.equal(result.couponNotice, null);
  assert.deepEqual(calls, [15]);
  assert.equal(readPendingRegistrationCompletion(storage)?.userId, USER_ID);
});
