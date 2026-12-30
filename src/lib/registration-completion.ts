/* eslint-disable @typescript-eslint/no-explicit-any -- Server function responses are validated structurally at runtime. */
/**
 * Shared post-signup completion helpers for /auth and /apply.
 *
 * Registration completion (ensuring the student's own internship exists and
 * optionally applying a coupon) needs an authenticated session. Immediately
 * after sign-up that session can lag or be unavailable. These helpers:
 *   1. retry/wait for a readable authenticated session after sign-in,
 *   2. persist a minimal pending intent in localStorage (never a password and
 *      never an entitlement/amount/status claim),
 *   3. flush the pending intent after a later successful sign-in or dashboard
 *      load using the same authenticated server function.
 *
 * The browser values stored here are only lookup/form hints. The server
 * derives the student from the session and validates the domain, duration,
 * coupon and entitlement against database state.
 */

import {
  CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE,
  CERTIFICATE_PAYMENT_UNAVAILABLE_CODE,
} from "./certificate-payment-release.ts";

export const REGISTRATION_COMPLETION_STORAGE_KEY = "yr.certificate.registration-completion.v1";

export const REGISTRATION_DURATIONS = ["1 Month", "2 Months", "3 Months"] as const;
export type RegistrationDuration = (typeof REGISTRATION_DURATIONS)[number];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// eslint-disable-next-line no-control-regex -- Reject ASCII control characters in stored form hints.
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

const RETRYABLE_COMPLETION_ERRORS = new Set([
  "PROFILE_NOT_READY",
  "PROFILE_UNAVAILABLE",
  "ENROLLMENT_NOT_READY",
  "ENROLLMENT_LOOKUP_FAILED",
  "ENROLLMENT_CREATE_FAILED",
  // An unverifiable internship registration timestamp must stay retryable so
  // a pending coupon/enrollment intent is not discarded. Eligibility remains
  // unavailable (never free or paid) until the timestamp can be verified.
  "COHORT_UNAVAILABLE",
]);

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PendingRegistrationCompletion {
  version: 1;
  userId: string;
  email: string;
  domainId?: string;
  duration?: RegistrationDuration;
  couponCode?: string;
  createdAt: string;
}

export interface RegistrationCompletionPayload {
  domainId?: string;
  duration?: RegistrationDuration;
  couponCode?: string;
}

export interface RegistrationCouponNotice {
  kind: "success" | "error" | "info";
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeRegistrationUserId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return UUID_PATTERN.test(trimmed) ? trimmed : undefined;
}

export function normalizeRegistrationEmail(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized.length > 255 || !EMAIL_PATTERN.test(normalized)) {
    return undefined;
  }
  return normalized;
}

export function normalizeRegistrationDomainId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return UUID_PATTERN.test(trimmed) ? trimmed : undefined;
}

export function normalizeRegistrationDuration(value: unknown): RegistrationDuration | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return (REGISTRATION_DURATIONS as readonly string[]).includes(trimmed)
    ? (trimmed as RegistrationDuration)
    : undefined;
}

/**
 * Normalize a coupon code for transport/storage. This is only a hint; the
 * database RPC remains the sole authority on validity, expiry and limits.
 */
export function normalizeRegistrationCouponCode(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toUpperCase();
  if (!normalized || normalized.length > 64 || CONTROL_CHAR_PATTERN.test(normalized)) {
    return undefined;
  }
  return normalized;
}

/**
 * Build a minimal, allow-listed pending completion record. Unknown fields
 * (including anything a tampered localStorage entry might add, such as a
 * password, entitlement, amount or status) are never copied.
 */
export function buildPendingRegistrationCompletion(input: {
  userId: unknown;
  email: unknown;
  domainId?: unknown;
  duration?: unknown;
  couponCode?: unknown;
  createdAt?: unknown;
}): PendingRegistrationCompletion | null {
  const userId = normalizeRegistrationUserId(input.userId);
  const email = normalizeRegistrationEmail(input.email);
  if (!userId || !email) return null;

  const createdAt =
    typeof input.createdAt === "string" && !Number.isNaN(Date.parse(input.createdAt))
      ? new Date(input.createdAt).toISOString()
      : new Date().toISOString();

  const pending: PendingRegistrationCompletion = {
    version: 1,
    userId,
    email,
    createdAt,
  };

  const domainId = normalizeRegistrationDomainId(input.domainId);
  if (domainId) pending.domainId = domainId;

  const duration = normalizeRegistrationDuration(input.duration);
  if (duration) pending.duration = duration;

  const couponCode = normalizeRegistrationCouponCode(input.couponCode);
  if (couponCode) pending.couponCode = couponCode;

  return pending;
}

export function parsePendingRegistrationCompletion(
  value: unknown,
): PendingRegistrationCompletion | null {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!isRecord(parsed) || parsed.version !== 1) return null;
  if (typeof parsed.createdAt !== "string" || Number.isNaN(Date.parse(parsed.createdAt))) {
    return null;
  }
  return buildPendingRegistrationCompletion({
    userId: parsed.userId,
    email: parsed.email,
    domainId: parsed.domainId,
    duration: parsed.duration,
    couponCode: parsed.couponCode,
    createdAt: parsed.createdAt,
  });
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readPendingRegistrationCompletion(
  storage: StorageLike | null = defaultStorage(),
): PendingRegistrationCompletion | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(REGISTRATION_COMPLETION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = parsePendingRegistrationCompletion(raw);
    if (!parsed) {
      try {
        storage.removeItem(REGISTRATION_COMPLETION_STORAGE_KEY);
      } catch {
        // ignore storage cleanup failures
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writePendingRegistrationCompletion(
  pending: PendingRegistrationCompletion | null,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!pending || !storage) return false;
  try {
    storage.setItem(REGISTRATION_COMPLETION_STORAGE_KEY, JSON.stringify(pending));
    return true;
  } catch {
    return false;
  }
}

export function clearPendingRegistrationCompletion(
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(REGISTRATION_COMPLETION_STORAGE_KEY);
  } catch {
    // ignore storage cleanup failures
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    }),
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function isTimeoutError(error: unknown): boolean {
  if (!isRecord(error) && !(error instanceof Error)) return false;
  const message = String((error as { message?: unknown }).message ?? "").toLowerCase();
  return message === "timeout" || (error as { name?: unknown }).name === "AbortError";
}

export function isTransientAuthError(error: unknown): boolean {
  if (!error) return false;
  const record = isRecord(error) ? error : {};
  const message = String(record.message ?? error ?? "").toLowerCase();
  if (
    message.includes("failed to fetch") ||
    message.includes("fetch failed") ||
    message.includes("networkerror") ||
    message.includes("network request") ||
    message.includes("network error") ||
    message.includes("load failed") ||
    message.includes("socket") ||
    message.includes("connection") ||
    message.includes("temporarily unavailable") ||
    message.includes("timed out") ||
    message.includes("timeout")
  ) {
    return true;
  }
  const status = Number(record.status);
  return Number.isFinite(status) && status >= 500;
}

export function isRetryableRegistrationError(value: unknown): boolean {
  if (!value) return false;
  if (isRecord(value)) {
    const code = value.error_code ?? value.code;
    if (typeof code === "string" && RETRYABLE_COMPLETION_ERRORS.has(code)) return true;
  }
  return isTransientAuthError(value);
}

export interface SessionReadResult {
  data?: {
    session?: {
      user?: { id?: string | null } | null;
    } | null;
  } | null;
  error?: unknown;
}

export interface WaitForSessionOptions {
  attempts?: number;
  delayMs?: number;
  timeoutMs?: number;
  expectedUserId?: string;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Wait until Supabase reports a readable session, optionally for one specific
 * user. Retries transient read failures without throwing.
 */
export async function waitForSessionUserId(
  getSession: () => Promise<SessionReadResult>,
  options: WaitForSessionOptions = {},
): Promise<string | null> {
  const attempts = Math.max(1, options.attempts ?? 5);
  const delayMs = Math.max(0, options.delayMs ?? 250);
  const timeoutMs = Math.max(1, options.timeoutMs ?? 5000);
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const result = await withTimeout(getSession(), timeoutMs);
      const id = result?.data?.session?.user?.id;
      if (
        typeof id === "string" &&
        id.length > 0 &&
        (!options.expectedUserId || id === options.expectedUserId)
      ) {
        return id;
      }
    } catch {
      // retry
    }
    if (attempt < attempts - 1 && delayMs > 0) await sleep(delayMs);
  }
  return null;
}

export interface SignInAndWaitOptions {
  signIn: (credentials: { email: string; password: string }) => Promise<{
    data?: { user?: { id?: string | null } | null; session?: unknown } | null;
    error?: unknown;
  }>;
  getSession: () => Promise<SessionReadResult>;
  email: string;
  password: string;
  expectedUserId?: string;
  timeoutMs?: number;
  signInAttempts?: number;
  sessionAttempts?: number;
  sessionDelayMs?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface SignInAndWaitResult {
  sessionReady: boolean;
  userId: string | null;
  error: unknown | null;
  timedOut: boolean;
}

/**
 * Attempt password sign-in, retrying transient transport failures, and wait
 * until the newly established session is actually readable. The password is
 * only passed to the Supabase client callback and is never stored or logged.
 */
export async function signInAndWaitForSession(
  options: SignInAndWaitOptions,
): Promise<SignInAndWaitResult> {
  const attempts = Math.max(1, options.signInAttempts ?? 2);
  const timeoutMs = Math.max(1, options.timeoutMs ?? 15000);
  const sessionAttempts = Math.max(1, options.sessionAttempts ?? 5);
  const sessionDelayMs = Math.max(0, options.sessionDelayMs ?? 250);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 300);
  const sleep = options.sleep ?? defaultSleep;

  let fallbackUserId: string | null = null;
  let lastError: unknown = null;
  let timedOut = false;

  for (let attempt = 0; attempt < attempts; attempt++) {
    let error: unknown = null;
    let reportedUserId: string | null = null;
    let attemptTimedOut = false;

    try {
      const result = await withTimeout(
        options.signIn({ email: options.email, password: options.password }),
        timeoutMs,
      );
      if (result?.error) {
        error = result.error;
      } else {
        const id = result?.data?.user?.id;
        if (typeof id === "string" && id.length > 0) reportedUserId = id;
      }
    } catch (caught) {
      error = caught;
      attemptTimedOut = isTimeoutError(caught);
    }

    lastError = error;
    timedOut = attemptTimedOut;
    if (reportedUserId) fallbackUserId = reportedUserId;

    const busyRetry = error == null || isTransientAuthError(error);
    const sessionUserId = await waitForSessionUserId(options.getSession, {
      attempts: busyRetry ? sessionAttempts : 1,
      delayMs: sessionDelayMs,
      timeoutMs: Math.min(timeoutMs, 5000),
      expectedUserId: options.expectedUserId ?? reportedUserId ?? undefined,
      sleep,
    });
    if (sessionUserId) {
      return { sessionReady: true, userId: sessionUserId, error: null, timedOut: false };
    }

    // Do not repeat a full timeout wait; waitForSession already gave an
    // in-flight request a chance to finish storing the session.
    if (!busyRetry || attemptTimedOut || attempt === attempts - 1) break;
    if (retryDelayMs > 0) await sleep(retryDelayMs);
  }

  return {
    sessionReady: false,
    userId: fallbackUserId,
    error: lastError,
    timedOut,
  };
}

function buildCompletionPayload(intent: {
  domainId?: unknown;
  duration?: unknown;
  couponCode?: unknown;
}): RegistrationCompletionPayload {
  const payload: RegistrationCompletionPayload = {};
  const domainId = normalizeRegistrationDomainId(intent.domainId);
  if (domainId) payload.domainId = domainId;
  const duration = normalizeRegistrationDuration(intent.duration);
  if (duration) payload.duration = duration;
  const couponCode = normalizeRegistrationCouponCode(intent.couponCode);
  if (couponCode) payload.couponCode = couponCode;
  return payload;
}

export type RegistrationCompletionStatus =
  "completed" | "pending_session" | "pending_retry" | "failed";

export interface RunRegistrationCompletionOptions {
  userId: string;
  email: string;
  intent: {
    domainId?: unknown;
    duration?: unknown;
    couponCode?: unknown;
  };
  sessionReady?: boolean;
  complete: (payload: RegistrationCompletionPayload) => Promise<any>;
  storage?: StorageLike | null;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  completionAttempts?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
}

export interface RunRegistrationCompletionResult {
  status: RegistrationCompletionStatus;
  completion: any | null;
  errorCode: string | null;
  pendingSaved: boolean;
}

/**
 * Persist the pending intent first, then call the authenticated server
 * completion function when a session is available. The pending record is
 * cleared only after the server confirms completion, so a closed tab or a
 * session race cannot silently lose the coupon redemption or enrollment step.
 */
export async function runRegistrationCompletion(
  options: RunRegistrationCompletionOptions,
): Promise<RunRegistrationCompletionResult> {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? defaultSleep;
  const attempts = Math.max(1, options.completionAttempts ?? 2);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 300);
  const timeoutMs = Math.max(1, options.timeoutMs ?? 20000);

  const pending = buildPendingRegistrationCompletion({
    userId: options.userId,
    email: options.email,
    domainId: options.intent.domainId,
    duration: options.intent.duration,
    couponCode: options.intent.couponCode,
    createdAt: now().toISOString(),
  });
  const pendingSaved = pending ? writePendingRegistrationCompletion(pending, storage) : false;

  if (options.sessionReady === false) {
    return {
      status: "pending_session",
      completion: null,
      errorCode: "SESSION_UNAVAILABLE",
      pendingSaved,
    };
  }

  const payload = buildCompletionPayload(options.intent);
  let lastErrorCode: string | null = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    let result: any;
    try {
      result = await withTimeout(options.complete(payload), timeoutMs);
    } catch (error) {
      lastErrorCode = isTimeoutError(error) ? "REQUEST_TIMEOUT" : "REQUEST_FAILED";
      if (attempt < attempts - 1) {
        if (retryDelayMs > 0) await sleep(retryDelayMs);
        continue;
      }
      return { status: "pending_retry", completion: null, errorCode: lastErrorCode, pendingSaved };
    }

    if (result?.ok === true) {
      clearPendingRegistrationCompletion(storage);
      return { status: "completed", completion: result, errorCode: null, pendingSaved };
    }

    const errorCode =
      typeof result?.error_code === "string" && result.error_code
        ? result.error_code
        : "COMPLETION_FAILED";
    lastErrorCode = errorCode;
    const retryable =
      RETRYABLE_COMPLETION_ERRORS.has(errorCode) || isRetryableRegistrationError(result);

    if (retryable) {
      if (attempt < attempts - 1) {
        if (retryDelayMs > 0) await sleep(retryDelayMs);
        continue;
      }
      return { status: "pending_retry", completion: null, errorCode, pendingSaved };
    }

    // A permanent validation failure (for example an unavailable domain) will
    // not become valid by retrying the same stored intent.
    clearPendingRegistrationCompletion(storage);
    return { status: "failed", completion: null, errorCode, pendingSaved };
  }

  return {
    status: "pending_retry",
    completion: null,
    errorCode: lastErrorCode ?? "COMPLETION_FAILED",
    pendingSaved,
  };
}

/**
 * Neutral coupon feedback. Registration pages must never explain fees or
 * waiver amounts; these are the only two coupon messages shown there.
 */
export function registrationCouponNotice(
  couponCode: unknown,
  coupon: unknown,
): RegistrationCouponNotice | null {
  const normalizedCode = normalizeRegistrationCouponCode(couponCode);
  if (!normalizedCode) return null;

  if (isRecord(coupon) && coupon.ok === true) {
    if (coupon.applied === true || coupon.already_applied === true) {
      return { kind: "success", message: "Coupon applied." };
    }
    if (coupon.already_covered === true) return null;
  }

  // Free cohorts (legacy / post-2027) ignore the optional coupon field; do not
  // tell those students their coupon "could not be applied".
  if (isRecord(coupon) && coupon.error_code === "PAYMENT_NOT_APPLICABLE") {
    return null;
  }

  // The 2027 payment release is paused until the full gate is verified. The
  // coupon was neither rejected nor consumed, so tell the student to keep it
  // and apply it once certificate release opens.
  if (isRecord(coupon) && coupon.error_code === CERTIFICATE_PAYMENT_UNAVAILABLE_CODE) {
    return { kind: "info", message: CERTIFICATE_2027_COUPON_DEFERRED_MESSAGE };
  }

  return { kind: "error", message: "Coupon could not be applied." };
}

export interface FlushPendingRegistrationCompletionOptions {
  userId: string;
  complete: (payload: RegistrationCompletionPayload) => Promise<any>;
  storage?: StorageLike | null;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  completionAttempts?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
}

export interface FlushPendingRegistrationCompletionResult {
  status: "none" | "foreign" | RegistrationCompletionStatus;
  completion: any | null;
  couponNotice: RegistrationCouponNotice | null;
  errorCode: string | null;
}

/**
 * Flush a stored registration intent after a later successful sign-in or
 * dashboard load. The pending record is only applied for the same authenticated
 * user id; a different account on the same browser leaves it untouched.
 */
export async function flushPendingRegistrationCompletion(
  options: FlushPendingRegistrationCompletionOptions,
): Promise<FlushPendingRegistrationCompletionResult> {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const currentUserId = normalizeRegistrationUserId(options.userId);
  if (!currentUserId) {
    return { status: "none", completion: null, couponNotice: null, errorCode: null };
  }

  const pending = readPendingRegistrationCompletion(storage);
  if (!pending) {
    return { status: "none", completion: null, couponNotice: null, errorCode: null };
  }
  if (pending.userId !== currentUserId) {
    return { status: "foreign", completion: null, couponNotice: null, errorCode: null };
  }

  const result = await runRegistrationCompletion({
    userId: pending.userId,
    email: pending.email,
    intent: {
      domainId: pending.domainId,
      duration: pending.duration,
      couponCode: pending.couponCode,
    },
    sessionReady: true,
    complete: options.complete,
    storage,
    sleep: options.sleep,
    now: options.now,
    completionAttempts: options.completionAttempts,
    retryDelayMs: options.retryDelayMs,
    timeoutMs: options.timeoutMs,
  });

  return {
    status: result.status,
    completion: result.completion,
    couponNotice:
      result.status === "completed"
        ? registrationCouponNotice(pending.couponCode, result.completion?.coupon)
        : null,
    errorCode: result.errorCode,
  };
}
