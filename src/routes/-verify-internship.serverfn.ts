import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  unavailableCertificateOutcome,
  type CertificateVerificationOutcome,
} from "@/lib/certificate-verification";
import { verifyCertificateCode } from "@/lib/certificate-verification.server";

const verifyCertificateInput = z.object({
  // Never fail validation for odd input: malformed or over-long identifiers
  // must resolve to "Invalid Certificate", not to a transport/service error.
  certificateCode: z.string().catch(""),
});

export const verifyCertificate = createServerFn({ method: "POST" })
  .validator(verifyCertificateInput)
  .handler(async ({ data }): Promise<CertificateVerificationOutcome> => {
    try {
      return await verifyCertificateCode(data.certificateCode);
    } catch (error) {
      console.error(
        "[verifyCertificate] unexpected verification failure:",
        error instanceof Error ? error.message.slice(0, 160) : "unknown",
      );
      return unavailableCertificateOutcome();
    }
  });
