/**
 * Certificate pricing cohort derived from the authoritative original
 * internship registration timestamp: public.internships.created_at.
 *
 * Evidence in the existing data model:
 *   - public.internships is the one-per-student enrollment record
 *     (unique index internships_one_per_student on student_id).
 *   - public.internships.created_at is set by the database when the internship
 *     row is inserted during registration / enrollment completion.
 *   - public.profiles.created_at is account/profile creation time, not
 *     internship registration time. It can predate or postdate the internship
 *     row and must never be used as a fallback.
 *   - started_at, updated_at, offer-letter and certificate timestamps are
 *     mutable or reissue-related and are not original registration dates.
 *
 * Rules (Asia/Kolkata calendar dates, matching the database migration):
 *   - legacy: registered before 2027-01-01 00:00 IST
 *   - 2027:   registered from 2027-01-01 00:00 IST through 2027-12-31 23:59:59.999 IST
 *   - 2028:   registered on/after 2028-01-01 00:00 IST (free, never paid)
 *
 * Only "2027" requires a certificate fee or waiver. "legacy" and "2028" keep
 * the original free workflow and must never mount payment UI or call payment
 * APIs. Missing, malformed, timezone-less or otherwise unverifiable timestamps
 * produce an explicit unavailable result. They must never silently become a
 * free or paid entitlement.
 */

export const PAID_COHORT_START_IST = "2027-01-01T00:00:00+05:30";
export const PAID_COHORT_END_IST = "2028-01-01T00:00:00+05:30";

export const CERTIFICATE_COHORT_UNAVAILABLE_CODE = "COHORT_UNAVAILABLE";
export const CERTIFICATE_COHORT_UNAVAILABLE_MESSAGE =
  "We could not verify your internship registration date. Please retry in a moment or contact support.";

const PAID_COHORT_START_MS = Date.parse(PAID_COHORT_START_IST);
const PAID_COHORT_END_MS = Date.parse(PAID_COHORT_END_IST);

// Require an explicit timezone so a timestamp cannot be reinterpreted in the
// viewer's local timezone near the cohort boundary.
const TIMESTAMP_WITH_ZONE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|([+-])(\d{2}):?(\d{2}))$/i;

export type CertificateCohort = "legacy" | "2027" | "2028";

export type CertificateCohortResolution =
  | { ok: true; cohort: CertificateCohort; registeredAt: string }
  | {
      ok: false;
      errorCode: typeof CERTIFICATE_COHORT_UNAVAILABLE_CODE;
      error: typeof CERTIFICATE_COHORT_UNAVAILABLE_MESSAGE;
    };

function unavailableCohort(): CertificateCohortResolution {
  return {
    ok: false,
    errorCode: CERTIFICATE_COHORT_UNAVAILABLE_CODE,
    error: CERTIFICATE_COHORT_UNAVAILABLE_MESSAGE,
  };
}

function isValidCalendarTimestamp(value: string): boolean {
  const match = TIMESTAMP_WITH_ZONE_PATTERN.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[8] ? Number(match[9]) : 0;
  const offsetMinute = match[8] ? Number(match[10]) : 0;

  if (year < 1000 || month < 1 || month > 12) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (offsetHour > 23 || offsetMinute > 59) return false;

  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= maxDay;
}

export function resolveCertificateCohort(registeredAt: unknown): CertificateCohortResolution {
  if (typeof registeredAt !== "string") return unavailableCohort();
  const trimmed = registeredAt.trim();
  if (!trimmed || !isValidCalendarTimestamp(trimmed)) return unavailableCohort();

  const registeredMs = Date.parse(trimmed);
  if (!Number.isFinite(registeredMs)) return unavailableCohort();

  return {
    ok: true,
    cohort:
      registeredMs < PAID_COHORT_START_MS
        ? "legacy"
        : registeredMs < PAID_COHORT_END_MS
          ? "2027"
          : "2028",
    registeredAt: trimmed,
  };
}

/**
 * Resolve the cohort from the trusted internship row's original created_at.
 * Any profile timestamp on the object is intentionally ignored.
 */
export function resolveInternshipCertificateCohort(
  internship: { created_at?: unknown } | null | undefined,
): CertificateCohortResolution {
  return resolveCertificateCohort(internship?.created_at);
}

/**
 * Legacy-compatible helper returning null when unverifiable. Callers that
 * route money or certificate eligibility must use resolveCertificateCohort /
 * resolveInternshipCertificateCohort so they can show a recoverable error.
 */
export function deriveCertificateCohort(registeredAt: unknown): CertificateCohort | null {
  const result = resolveCertificateCohort(registeredAt);
  return result.ok ? result.cohort : null;
}

export function requiresCertificatePayment(registeredAt: unknown): boolean {
  const result = resolveCertificateCohort(registeredAt);
  return result.ok && result.cohort === "2027";
}
