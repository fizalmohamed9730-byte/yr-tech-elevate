import {
  CERTIFICATE_VERIFICATION_RESULT,
  invalidCertificateOutcome,
  normalizeCertificateCode,
  readCertificateCodeFromSearchParams,
  sanitizeCertificateVerificationOutcome,
  unavailableCertificateOutcome,
  type CertificateVerificationOutcome,
} from "./certificate-verification.ts";

type VerificationRpcResponse = {
  data: unknown;
  error: unknown;
};

export type VerifyCertificateRpc = (certificateCode: string) => Promise<VerificationRpcResponse>;

type RpcCapableClient = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<VerificationRpcResponse>;
};

async function defaultVerifyCertificateRpc(
  certificateCode: string,
): Promise<VerificationRpcResponse> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const client = supabaseAdmin as unknown as RpcCapableClient;
  return client.rpc("verify_certificate", { p_certificate_code: certificateCode });
}

function describeFailure(error: unknown): string {
  if (error && typeof error === "object") {
    const record = error as { code?: unknown; message?: unknown };
    const code = typeof record.code === "string" ? record.code : "error";
    const message = typeof record.message === "string" ? record.message.slice(0, 160) : "unknown";
    return `${code}: ${message}`;
  }
  if (typeof error === "string") return error.slice(0, 160);
  return "unknown";
}

/**
 * Verify a certificate identifier against the database's public verification
 * RPC. Database, transport and malformed-response failures all resolve to
 * "Verification Temporarily Unavailable"; only an explicit negative answer
 * from the RPC resolves to "Invalid Certificate".
 */
export async function verifyCertificateCode(
  rawCertificateCode: unknown,
  rpc: VerifyCertificateRpc = defaultVerifyCertificateRpc,
): Promise<CertificateVerificationOutcome> {
  const certificateCode = normalizeCertificateCode(rawCertificateCode);
  if (!certificateCode) {
    return invalidCertificateOutcome();
  }

  let response: VerificationRpcResponse;
  try {
    response = await rpc(certificateCode);
  } catch (error) {
    console.error("[certificate-verification] verification query threw:", describeFailure(error));
    return unavailableCertificateOutcome();
  }

  if (!response || response.error) {
    console.error(
      "[certificate-verification] verification query failed:",
      describeFailure(response?.error),
    );
    return unavailableCertificateOutcome();
  }

  const outcome = sanitizeCertificateVerificationOutcome(response.data);
  if (
    outcome.result === CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE &&
    typeof response.data === "object" &&
    response.data !== null &&
    (response.data as { result?: unknown }).result !== CERTIFICATE_VERIFICATION_RESULT.INVALID
  ) {
    console.error("[certificate-verification] verification query returned an unexpected payload");
  }
  return outcome;
}

function jsonResponse(outcome: CertificateVerificationOutcome): Response {
  const unavailable = outcome.result === CERTIFICATE_VERIFICATION_RESULT.UNAVAILABLE;
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, max-age=0",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex, nofollow",
  };
  if (unavailable) headers["retry-after"] = "5";

  return new Response(JSON.stringify(outcome), {
    status: unavailable ? 503 : 200,
    headers,
  });
}

/**
 * Public GET /api/verify-certificate handler. Works without authentication,
 * accepts ?certificate=<id> (or ?code=<id>), and only ever serializes the
 * allow-listed public outcome.
 */
export async function handleCertificateVerificationRequest(
  request: Request,
  verify: (
    rawCertificateCode: unknown,
  ) => Promise<CertificateVerificationOutcome> = verifyCertificateCode,
): Promise<Response> {
  let outcome: CertificateVerificationOutcome;
  try {
    const url = new URL(request.url);
    const rawCertificateCode = readCertificateCodeFromSearchParams(url.searchParams);
    outcome = sanitizeCertificateVerificationOutcome(await verify(rawCertificateCode));
  } catch (error) {
    console.error(
      "[certificate-verification] public verification API failed:",
      describeFailure(error),
    );
    outcome = unavailableCertificateOutcome();
  }
  return jsonResponse(outcome);
}
