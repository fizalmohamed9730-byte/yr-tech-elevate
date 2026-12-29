/**
 * Public certificate verification contract shared by the QR-aware certificate
 * PDF generators, the public verification page, server function and public API.
 *
 * Only these three public results may ever leave the verification flow:
 *   - "Certificate Verified"
 *   - "Invalid Certificate"
 *   - "Verification Temporarily Unavailable"
 *
 * Verified details are rebuilt from an explicit allow-list so unexpected
 * database or transport fields can never reach a public page or API response.
 */

export const CERTIFICATE_VERIFICATION_RESULT = {
  VERIFIED: "Certificate Verified",
  INVALID: "Invalid Certificate",
  UNAVAILABLE: "Verification Temporarily Unavailable",
} as const;

export type CertificateVerificationResult =
  (typeof CERTIFICATE_VERIFICATION_RESULT)[keyof typeof CERTIFICATE_VERIFICATION_RESULT];

export const OFFICIAL_SITE_URL = "https://yrnovatech.in";
export const CERTIFICATE_VERIFICATION_PATH = "/verify";
export const CERTIFICATE_VERIFICATION_API_PATH = "/api/verify-certificate";
export const CERTIFICATE_VERIFICATION_QUERY_PARAM = "certificate";
export const CERTIFICATE_CODE_MAX_LENGTH = 64;

const CERTIFICATE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{3,63}$/;

export interface PublicCertificateDetails {
  certificateId: string;
  internName: string;
  internshipId: string;
  domain: string;
  duration: string;
  issuedAt: string | null;
}

export type CertificateVerificationOutcome =
  | {
      result: typeof CERTIFICATE_VERIFICATION_RESULT.VERIFIED;
      certificate: PublicCertificateDetails;
    }
  | { result: typeof CERTIFICATE_VERIFICATION_RESULT.INVALID }
  | { result: typeof CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE };

export function invalidCertificateOutcome(): CertificateVerificationOutcome {
  return { result: CERTIFICATE_VERIFICATION_RESULT.INVALID };
}

export function unavailableCertificateOutcome(): CertificateVerificationOutcome {
  return { result: CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE };
}

/**
 * Canonicalize a certificate identifier entered by a person or carried in a
 * QR link. Returns null for empty, over-long or malformed input so those
 * identifiers are classified as Invalid Certificate without touching the DB.
 */
export function normalizeCertificateCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  if (!code || code.length > CERTIFICATE_CODE_MAX_LENGTH) return null;
  if (!CERTIFICATE_CODE_PATTERN.test(code)) return null;
  return code;
}

function normalizeSiteUrl(siteUrl: string | null | undefined): string {
  const trimmed = typeof siteUrl === "string" ? siteUrl.trim() : "";
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        const path = parsed.pathname.replace(/\/+$/, "");
        return `${parsed.origin}${path}`;
      }
    } catch {
      // Fall through to the canonical production origin.
    }
  }
  return OFFICIAL_SITE_URL;
}

/**
 * Build the official verification URL encoded into each certificate QR code.
 * The certificate identifier is the only variable component, so every issued
 * certificate receives its own unique verification link.
 */
export function buildCertificateVerificationUrl(
  certificateCode: string,
  siteUrl?: string | null,
): string {
  const code = typeof certificateCode === "string" ? certificateCode.trim() : "";
  const base = normalizeSiteUrl(siteUrl);
  return `${base}${CERTIFICATE_VERIFICATION_PATH}?${CERTIFICATE_VERIFICATION_QUERY_PARAM}=${encodeURIComponent(code)}`;
}

export function readCertificateCodeFromSearchParams(params: URLSearchParams): string {
  return params.get(CERTIFICATE_VERIFICATION_QUERY_PARAM) ?? params.get("code") ?? "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripControlCharacters(value: string): string {
  let cleaned = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    cleaned += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return cleaned;
}

function readCleanString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = stripControlCharacters(value).replace(/\s+/g, " ").trim().slice(0, maxLength);
  return cleaned || null;
}

/**
 * Rebuild a verification outcome using only the approved public fields.
 * Unknown shapes fail closed as "Verification Temporarily Unavailable" so a
 * malformed server/database response is never mistaken for an invalid
 * certificate, and extra fields are dropped.
 */
export function sanitizeCertificateVerificationOutcome(
  value: unknown,
): CertificateVerificationOutcome {
  if (!isRecord(value)) return unavailableCertificateOutcome();

  const result = value.result;
  if (result === CERTIFICATE_VERIFICATION_RESULT.INVALID) {
    return invalidCertificateOutcome();
  }
  if (result === CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE) {
    return unavailableCertificateOutcome();
  }
  if (result !== CERTIFICATE_VERIFICATION_RESULT.VERIFIED) {
    return unavailableCertificateOutcome();
  }

  const certificate = value.certificate;
  if (!isRecord(certificate)) return unavailableCertificateOutcome();

  const certificateId = readCleanString(certificate.certificateId, 80);
  const internshipId = readCleanString(certificate.internshipId, 80);
  if (!certificateId || !internshipId) return unavailableCertificateOutcome();

  const issuedAtRaw = certificate.issuedAt;
  const issuedAt =
    typeof issuedAtRaw === "string" && !Number.isNaN(Date.parse(issuedAtRaw)) ? issuedAtRaw : null;

  return {
    result: CERTIFICATE_VERIFICATION_RESULT.VERIFIED,
    certificate: {
      certificateId,
      internName: readCleanString(certificate.internName, 200) ?? "",
      internshipId,
      domain: readCleanString(certificate.domain, 200) ?? "",
      duration: readCleanString(certificate.duration, 80) ?? "",
      issuedAt,
    },
  };
}
