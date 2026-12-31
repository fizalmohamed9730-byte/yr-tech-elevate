/* eslint-disable @typescript-eslint/no-explicit-any -- Database RPC payloads are validated by SECURITY DEFINER functions; responses are narrowed before use. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  CERTIFICATE_COHORT_UNAVAILABLE_CODE,
  CERTIFICATE_COHORT_UNAVAILABLE_MESSAGE,
  resolveCertificateCohort,
} from "@/lib/certificate-cohort";
import {
  MANUAL_UPI_EVIDENCE_BUCKET,
  MANUAL_UPI_EVIDENCE_URL_TTL_SECONDS,
  MANUAL_UPI_MAX_QR_BYTES,
  MANUAL_UPI_MAX_SCREENSHOT_BYTES,
  MANUAL_UPI_QR_BUCKET,
  MANUAL_UPI_QR_UNAVAILABLE_MESSAGE,
  MANUAL_UPI_QR_URL_TTL_SECONDS,
  executeManualUpiSubmissionWithCleanup,
  isAllowedManualUpiImageType,
  normalizeManualUpiUtr,
  type ManualUpiImageMimeType,
} from "@/lib/manual-upi";
import {
  isManualUpiServerReleaseEnabled,
  manualUpiPaymentUnavailable,
} from "@/lib/manual-upi-release";

function logRpcError(scope: string, error: unknown) {
  const err = error as { code?: string; message?: string } | null;
  console.error(`[${scope}]`, {
    code: err?.code ?? "unknown",
    message: err?.message ?? "unknown error",
  });
}

const internshipIdSchema = z.object({
  internshipId: z.string().uuid(),
});

function cohortUnavailableResult() {
  return {
    ok: false as const,
    error_code: CERTIFICATE_COHORT_UNAVAILABLE_CODE,
    error: CERTIFICATE_COHORT_UNAVAILABLE_MESSAGE,
  };
}

function paymentNotApplicableResult() {
  return {
    ok: false as const,
    error_code: "PAYMENT_NOT_APPLICABLE",
    error: "No manual UPI certificate fee applies to your registration cohort.",
  };
}

function adminRequiredResult() {
  return {
    ok: false as const,
    error_code: "ADMIN_REQUIRED",
    error: "Admin access is required for manual UPI payment management.",
  };
}

/**
 * Server-side cohort check for every student manual-UPI request. The cohort is
 * derived only from the caller's own internship.created_at, never from browser
 * fields, profile timestamps or stored role data.
 */
async function loadTrustedManualUpiCohort(
  context: { supabase: any; userId: string },
  internshipId: string,
): Promise<{ ok: true; is2027: boolean } | { ok: false }> {
  const { data, error } = await context.supabase
    .from("internships")
    .select("created_at")
    .eq("id", internshipId)
    .eq("student_id", context.userId)
    .maybeSingle();

  if (error) {
    logRpcError("manualUpi.cohort.internship", error);
    return { ok: false };
  }

  const cohort = resolveCertificateCohort((data as { created_at?: unknown } | null)?.created_at);
  if (!cohort.ok) {
    console.error("[manualUpi.cohort]", {
      internshipId,
      found: Boolean(data),
      reason: cohort.errorCode,
    });
    return { ok: false };
  }

  return { ok: true, is2027: cohort.cohort === "2027" };
}

async function isAdminContext(context: { supabase: any; userId: string }): Promise<boolean> {
  const { data, error } = await (context.supabase as any).rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error) {
    logRpcError("manualUpi.isAdmin", error);
    return false;
  }
  return data === true;
}

interface ParsedImage {
  ok: true;
  mimeType: ManualUpiImageMimeType;
  extension: "jpg" | "png" | "webp";
  bytes: Buffer;
}

function imageMagicMatches(mimeType: ManualUpiImageMimeType, bytes: Buffer): boolean {
  if (mimeType === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  return (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  );
}

function parseImageDataUrl(
  value: unknown,
  maxBytes: number,
): ParsedImage | { ok: false; error_code: string; error: string } {
  if (typeof value !== "string") {
    return {
      ok: false,
      error_code: "INVALID_IMAGE",
      error: "Select a valid image file.",
    };
  }
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(value.trim());
  if (!match) {
    return {
      ok: false,
      error_code: "INVALID_IMAGE",
      error: "The selected file must be a JPEG, PNG or WebP image.",
    };
  }
  const mimeType = match[1].toLowerCase();
  if (!isAllowedManualUpiImageType(mimeType)) {
    return {
      ok: false,
      error_code: "INVALID_IMAGE",
      error: "The selected file must be a JPEG, PNG or WebP image.",
    };
  }
  const base64 = match[2].replace(/\s+/g, "");
  if (!base64 || base64.length > Math.ceil(maxBytes / 3) * 4 + 8) {
    return {
      ok: false,
      error_code: "IMAGE_TOO_LARGE",
      error: "The selected image is too large.",
    };
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(base64, "base64");
  } catch {
    return {
      ok: false,
      error_code: "INVALID_IMAGE",
      error: "The selected image could not be read.",
    };
  }

  if (bytes.length <= 0 || bytes.length > maxBytes) {
    return {
      ok: false,
      error_code: "IMAGE_TOO_LARGE",
      error: "The selected image is too large.",
    };
  }
  if (!imageMagicMatches(mimeType, bytes)) {
    return {
      ok: false,
      error_code: "INVALID_IMAGE",
      error: "The selected file contents do not match a JPEG, PNG or WebP image.",
    };
  }

  return {
    ok: true,
    mimeType,
    extension: mimeType === "image/jpeg" ? "jpg" : mimeType === "image/png" ? "png" : "webp",
    bytes,
  };
}

async function removeStorageObject(bucket: string, path: string) {
  try {
    const { error } = await supabaseAdmin.storage.from(bucket).remove([path]);
    if (error) logRpcError("manualUpi.storage.remove", error);
  } catch (error) {
    logRpcError("manualUpi.storage.remove", error);
  }
}

async function signStorageObject(bucket: string, path: string, ttlSeconds: number) {
  try {
    const { data, error } = await supabaseAdmin.storage
      .from(bucket)
      .createSignedUrl(path, ttlSeconds);
    if (error || !data?.signedUrl) {
      logRpcError("manualUpi.storage.sign", error);
      return null;
    }
    return {
      url: data.signedUrl,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
    };
  } catch (error) {
    logRpcError("manualUpi.storage.sign", error);
    return null;
  }
}

async function readQrSettings(): Promise<{ qr_object_path: string; qr_mime_type: string } | null> {
  try {
    const { data, error } = await (supabaseAdmin as any)
      .from("manual_upi_payment_settings")
      .select("qr_object_path, qr_mime_type")
      .eq("id", "default")
      .maybeSingle();
    if (error) {
      logRpcError("manualUpi.qrSettings", error);
      return null;
    }
    if (!data?.qr_object_path) return null;
    return data as { qr_object_path: string; qr_mime_type: string };
  } catch (error) {
    logRpcError("manualUpi.qrSettings", error);
    return null;
  }
}

async function enrichStateWithQr(state: Record<string, any>) {
  if (!state?.ok || state.eligible_for_qr !== true || state.qr_configured !== true) {
    return { ...state, qr_url: null, qr_url_expires_at: null };
  }
  const settings = await readQrSettings();
  if (!settings) {
    return { ...state, qr_url: null, qr_url_expires_at: null };
  }
  const signed = await signStorageObject(
    MANUAL_UPI_QR_BUCKET,
    settings.qr_object_path,
    MANUAL_UPI_QR_URL_TTL_SECONDS,
  );
  return {
    ...state,
    qr_mime_type: settings.qr_mime_type,
    qr_url: signed?.url ?? null,
    qr_url_expires_at: signed?.expiresAt ?? null,
  };
}

async function loadStudentState(context: { supabase: any; userId: string }, internshipId: string) {
  const { data: result, error } = await (context.supabase as any).rpc(
    "get_my_manual_upi_payment_state",
    { p_internship_id: internshipId },
  );
  if (error) {
    logRpcError("manualUpi.state", error);
    return null;
  }
  return result as Record<string, any>;
}

async function requireStudentManualUpi(
  context: { supabase: any; userId: string },
  internshipId: string,
) {
  const cohort = await loadTrustedManualUpiCohort(context, internshipId);
  if (!cohort.ok) return { ok: false as const, response: cohortUnavailableResult() };
  if (!cohort.is2027) return { ok: false as const, response: paymentNotApplicableResult() };
  if (!isManualUpiServerReleaseEnabled()) {
    return { ok: false as const, response: manualUpiPaymentUnavailable() };
  }
  return { ok: true as const };
}

async function requireAdminManualUpi(context: { supabase: any; userId: string }) {
  if (!(await isAdminContext(context))) {
    return { ok: false as const, response: adminRequiredResult() };
  }
  if (!isManualUpiServerReleaseEnabled()) {
    return { ok: false as const, response: manualUpiPaymentUnavailable() };
  }
  return { ok: true as const };
}

/* -------------------------------------------------------------------------- */
/* Student server functions                                                    */
/* -------------------------------------------------------------------------- */

export const getMyManualUpiPaymentState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(internshipIdSchema)
  .handler(async ({ context, data }) => {
    const guard = await requireStudentManualUpi(context as any, data.internshipId);
    if (!guard.ok) return guard.response;

    const state = await loadStudentState(context as any, data.internshipId);
    if (!state) {
      return {
        ok: false as const,
        error_code: "STATE_UNAVAILABLE",
        error: "Could not load your manual UPI payment status. Please try again.",
      };
    }
    if (!state.ok) return state;

    return { ok: true as const, state: await enrichStateWithQr(state) };
  });

export const getMyManualUpiQrUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(internshipIdSchema)
  .handler(async ({ context, data }) => {
    const guard = await requireStudentManualUpi(context as any, data.internshipId);
    if (!guard.ok) return guard.response;

    const state = await loadStudentState(context as any, data.internshipId);
    if (!state) {
      return {
        ok: false as const,
        error_code: "STATE_UNAVAILABLE",
        error: "Could not verify your manual UPI eligibility. Please try again.",
      };
    }
    if (!state.ok) return state;
    if (state.eligible_for_qr !== true) {
      return {
        ok: false as const,
        error_code: "NOT_ELIGIBLE",
        error:
          "The official payment QR is available only to eligible 2027 students with all required tasks approved.",
      };
    }
    if (state.qr_configured !== true) {
      return {
        ok: false as const,
        error_code: "QR_NOT_CONFIGURED",
        error: MANUAL_UPI_QR_UNAVAILABLE_MESSAGE,
      };
    }

    const settings = await readQrSettings();
    if (!settings) {
      return {
        ok: false as const,
        error_code: "QR_NOT_CONFIGURED",
        error: MANUAL_UPI_QR_UNAVAILABLE_MESSAGE,
      };
    }
    const signed = await signStorageObject(
      MANUAL_UPI_QR_BUCKET,
      settings.qr_object_path,
      MANUAL_UPI_QR_URL_TTL_SECONDS,
    );
    if (!signed) {
      return {
        ok: false as const,
        error_code: "QR_UNAVAILABLE",
        error: "The official payment QR is temporarily unavailable. Please try again.",
      };
    }
    return {
      ok: true as const,
      qr_url: signed.url,
      qr_url_expires_at: signed.expiresAt,
      qr_mime_type: settings.qr_mime_type,
    };
  });

export const applyMyManualUpiCoupon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      internshipId: z.string().uuid(),
      couponCode: z.string().trim().min(1).max(64),
    }),
  )
  .handler(async ({ context, data }) => {
    const guard = await requireStudentManualUpi(context as any, data.internshipId);
    if (!guard.ok) return guard.response;

    const { data: result, error } = await (context.supabase as any).rpc(
      "apply_certificate_coupon",
      {
        p_internship_id: data.internshipId,
        p_coupon_code: data.couponCode,
      },
    );
    if (error) {
      logRpcError("manualUpi.applyCoupon", error);
      return {
        ok: false as const,
        error_code: "COUPON_FAILED",
        error: "We could not apply that coupon right now. Please try again.",
      };
    }
    return result as Record<string, any>;
  });

export const submitManualUpiPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      internshipId: z.string().uuid(),
      utrReference: z.string().trim().min(6).max(80),
      screenshotDataUrl: z.string().min(32).max(8_000_000),
    }),
  )
  .handler(async ({ context, data }) => {
    const guard = await requireStudentManualUpi(context as any, data.internshipId);
    if (!guard.ok) return guard.response;

    const utr = normalizeManualUpiUtr(data.utrReference);
    if (!utr) {
      return {
        ok: false as const,
        error_code: "INVALID_UTR",
        error: "Enter a valid UPI transaction reference / UTR (6-64 letters, numbers or hyphens).",
      };
    }

    const parsed = parseImageDataUrl(data.screenshotDataUrl, MANUAL_UPI_MAX_SCREENSHOT_BYTES);
    if (!parsed.ok) return parsed;

    const state = await loadStudentState(context as any, data.internshipId);
    if (!state) {
      return {
        ok: false as const,
        error_code: "STATE_UNAVAILABLE",
        error: "Could not verify your manual UPI eligibility. Please try again.",
      };
    }
    if (!state.ok) return state;
    if (state.can_submit !== true) {
      if (state.block_reason === "ALREADY_SETTLED") {
        return {
          ok: false as const,
          error_code: "ALREADY_SETTLED",
          error:
            "The certificate fee is already covered for this internship. No payment is required.",
        };
      }
      if (state.block_reason === "TASKS_INCOMPLETE") {
        return {
          ok: false as const,
          error_code: "TASKS_INCOMPLETE",
          error: `Complete and get approval for all required tasks before submitting a certificate payment (${state.tasks_approved ?? 0} of ${state.tasks_required ?? 0} approved).`,
          approved_tasks: state.tasks_approved ?? null,
          required_tasks: state.tasks_required ?? null,
          remaining_tasks: state.tasks_remaining ?? null,
        };
      }
      if (state.block_reason === "QR_NOT_CONFIGURED") {
        return {
          ok: false as const,
          error_code: "QR_NOT_CONFIGURED",
          error: MANUAL_UPI_QR_UNAVAILABLE_MESSAGE,
        };
      }
      if (state.block_reason === "SUBMISSION_PENDING") {
        return {
          ok: false as const,
          error_code: "SUBMISSION_PENDING",
          error: "A payment submission is already awaiting admin verification.",
        };
      }
      return {
        ok: false as const,
        error_code: "NOT_ELIGIBLE",
        error: "You are not currently eligible to submit a manual UPI payment.",
      };
    }

    const path = `evidence/${context.userId}/${crypto.randomUUID()}.${parsed.extension}`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from(MANUAL_UPI_EVIDENCE_BUCKET)
      .upload(path, parsed.bytes, {
        contentType: parsed.mimeType,
        upsert: false,
      });
    if (uploadError) {
      logRpcError("manualUpi.submit.upload", uploadError);
      return {
        ok: false as const,
        error_code: "UPLOAD_FAILED",
        error: "The payment screenshot could not be uploaded. Please try again.",
      };
    }

    return executeManualUpiSubmissionWithCleanup({
      uploadedPath: path,
      submitRpc: () =>
        (context.supabase as any).rpc("submit_manual_upi_payment", {
          p_internship_id: data.internshipId,
          p_utr_reference: utr,
          p_screenshot_path: path,
          p_screenshot_mime_type: parsed.mimeType,
        }),
      removeUploadedObject: (uploadedPath) =>
        removeStorageObject(MANUAL_UPI_EVIDENCE_BUCKET, uploadedPath),
      onRpcError: (error) => logRpcError("manualUpi.submit.rpc", error),
      onCleanupError: (error) => logRpcError("manualUpi.submit.cleanup", error),
    });
  });

/* -------------------------------------------------------------------------- */
/* Admin server functions                                                      */
/* -------------------------------------------------------------------------- */

export const adminListManualUpiPayments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const guard = await requireAdminManualUpi(context as any);
    if (!guard.ok) return guard.response;

    const { data: result, error } = await (context.supabase as any).rpc(
      "admin_list_manual_upi_payments",
    );
    if (error) {
      logRpcError("manualUpi.admin.list", error);
      return {
        ok: false as const,
        error_code: "LIST_FAILED",
        error: "Could not load manual UPI payment submissions right now.",
      };
    }
    const payload = result as Record<string, any>;
    if (!payload?.ok) return payload;

    const payments = await Promise.all(
      ((payload.payments ?? []) as Record<string, any>[]).map(async (payment) => {
        const { screenshot_path: screenshotPath, ...rest } = payment;
        let screenshotUrl: string | null = null;
        let screenshotUrlExpiresAt: string | null = null;
        if (typeof screenshotPath === "string" && screenshotPath.length > 0) {
          const signed = await signStorageObject(
            MANUAL_UPI_EVIDENCE_BUCKET,
            screenshotPath,
            MANUAL_UPI_EVIDENCE_URL_TTL_SECONDS,
          );
          screenshotUrl = signed?.url ?? null;
          screenshotUrlExpiresAt = signed?.expiresAt ?? null;
        }
        return {
          ...rest,
          screenshot_url: screenshotUrl,
          screenshot_url_expires_at: screenshotUrlExpiresAt,
        };
      }),
    );

    const rawSettings = (payload.settings ?? {}) as Record<string, any>;
    const { qr_object_path: qrObjectPath, ...settingsRest } = rawSettings;
    let qrUrl: string | null = null;
    let qrUrlExpiresAt: string | null = null;
    if (rawSettings.qr_configured === true && typeof qrObjectPath === "string") {
      const signed = await signStorageObject(
        MANUAL_UPI_QR_BUCKET,
        qrObjectPath,
        MANUAL_UPI_EVIDENCE_URL_TTL_SECONDS,
      );
      qrUrl = signed?.url ?? null;
      qrUrlExpiresAt = signed?.expiresAt ?? null;
    }

    return {
      ok: true as const,
      payments,
      settings: {
        ...settingsRest,
        qr_url: qrUrl,
        qr_url_expires_at: qrUrlExpiresAt,
      },
      summary: payload.summary ?? {
        total: 0,
        submitted: 0,
        approved: 0,
        rejected: 0,
      },
    };
  });

export const adminSetManualUpiQr = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      imageDataUrl: z.string().min(32).max(4_000_000),
    }),
  )
  .handler(async ({ context, data }) => {
    const guard = await requireAdminManualUpi(context as any);
    if (!guard.ok) return guard.response;

    const parsed = parseImageDataUrl(data.imageDataUrl, MANUAL_UPI_MAX_QR_BYTES);
    if (!parsed.ok) return parsed;

    const path = `qr/${crypto.randomUUID()}.${parsed.extension}`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from(MANUAL_UPI_QR_BUCKET)
      .upload(path, parsed.bytes, {
        contentType: parsed.mimeType,
        upsert: false,
      });
    if (uploadError) {
      logRpcError("manualUpi.admin.uploadQr", uploadError);
      return {
        ok: false as const,
        error_code: "UPLOAD_FAILED",
        error: "The QR image could not be uploaded. Please try again.",
      };
    }

    const { data: result, error } = await (context.supabase as any).rpc("admin_set_manual_upi_qr", {
      p_object_path: path,
      p_mime_type: parsed.mimeType,
    });
    if (error) {
      logRpcError("manualUpi.admin.setQr", error);
      await removeStorageObject(MANUAL_UPI_QR_BUCKET, path);
      return {
        ok: false as const,
        error_code: "QR_SAVE_FAILED",
        error: "The QR image could not be saved. Please try again.",
      };
    }
    const saved = result as Record<string, any>;
    if (!saved?.ok) {
      await removeStorageObject(MANUAL_UPI_QR_BUCKET, path);
      return saved;
    }

    const previousPath = saved.previous_object_path;
    if (typeof previousPath === "string" && previousPath.length > 0 && previousPath !== path) {
      await removeStorageObject(MANUAL_UPI_QR_BUCKET, previousPath);
    }

    const signed = await signStorageObject(
      MANUAL_UPI_QR_BUCKET,
      path,
      MANUAL_UPI_EVIDENCE_URL_TTL_SECONDS,
    );

    return {
      ok: true as const,
      settings: {
        qr_configured: true,
        qr_mime_type: parsed.mimeType,
        updated_at: saved.settings?.updated_at ?? new Date().toISOString(),
        qr_url: signed?.url ?? null,
        qr_url_expires_at: signed?.expiresAt ?? null,
      },
    };
  });

export const adminReviewManualUpiPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      paymentId: z.string().uuid(),
      decision: z.enum(["approve", "reject"]),
      reason: z.string().trim().max(500).optional().or(z.literal("")),
      bankCreditConfirmed: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const guard = await requireAdminManualUpi(context as any);
    if (!guard.ok) return guard.response;

    if (data.decision === "approve" && data.bankCreditConfirmed !== true) {
      return {
        ok: false as const,
        error_code: "BANK_CREDIT_CONFIRMATION_REQUIRED",
        error:
          "Confirm that the actual INR 99 credit was verified in the official company UPI/bank account before approving.",
      };
    }

    const { data: result, error } = await (context.supabase as any).rpc(
      "admin_review_manual_upi_payment",
      {
        p_payment_id: data.paymentId,
        p_decision: data.decision,
        p_reason: data.reason ?? "",
        p_bank_credit_confirmed: data.decision === "approve" && data.bankCreditConfirmed === true,
      },
    );
    if (error) {
      logRpcError("manualUpi.admin.review", error);
      return {
        ok: false as const,
        error_code: "REVIEW_FAILED",
        error: "The payment decision could not be saved. Please try again.",
      };
    }
    return result as Record<string, any>;
  });

export const adminGetManualUpiScreenshotUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ paymentId: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const guard = await requireAdminManualUpi(context as any);
    if (!guard.ok) return guard.response;

    const { data: result, error } = await (context.supabase as any).rpc(
      "admin_get_manual_upi_payment_evidence",
      { p_payment_id: data.paymentId },
    );
    if (error) {
      logRpcError("manualUpi.admin.evidence", error);
      return {
        ok: false as const,
        error_code: "EVIDENCE_FAILED",
        error: "Could not load the payment screenshot authorization.",
      };
    }
    const evidence = result as Record<string, any>;
    if (!evidence?.ok) return evidence;
    const signed = await signStorageObject(
      MANUAL_UPI_EVIDENCE_BUCKET,
      String(evidence.screenshot_path ?? ""),
      MANUAL_UPI_EVIDENCE_URL_TTL_SECONDS,
    );
    if (!signed) {
      return {
        ok: false as const,
        error_code: "EVIDENCE_UNAVAILABLE",
        error: "The payment screenshot is temporarily unavailable.",
      };
    }
    return {
      ok: true as const,
      payment_id: evidence.payment_id,
      screenshot_url: signed.url,
      screenshot_url_expires_at: signed.expiresAt,
      screenshot_mime_type: evidence.screenshot_mime_type,
    };
  });
