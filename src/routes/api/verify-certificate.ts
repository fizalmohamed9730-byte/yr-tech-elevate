import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { handleCertificateVerificationRequest } from "@/lib/certificate-verification.server";

/**
 * Public certificate verification API.
 *
 * GET /api/verify-certificate?certificate=<certificate-id>
 * No login required; responses are always one of the three public results.
 */
export const Route = createFileRoute("/api/verify-certificate")({
  server: {
    handlers: {
      GET: ({ request }) => handleCertificateVerificationRequest(request),
    },
  },
});
