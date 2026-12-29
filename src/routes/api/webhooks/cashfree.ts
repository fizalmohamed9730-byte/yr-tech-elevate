import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import {
  getCashfreeWebhookSecret,
  handleCashfreeWebhook,
  type CashfreeWebhookResult,
} from "@/lib/cashfree.server";

function jsonResponse(result: CashfreeWebhookResult): Response {
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

/**
 * Cashfree Payment Gateway webhook endpoint.
 *
 * Security properties:
 *  - The raw request body is read BEFORE any JSON parsing and verified with
 *    HMAC-SHA256 using CASHFREE_SECRET_KEY (server env only).
 *  - The browser return URL is never trusted; only this verified webhook can
 *    settle a payable certificate entitlement.
 *  - Provider retries are deduped by the database's unique dedupe_key.
 *  - Missing config / transient database errors return 503 so Cashfree retries.
 */
export const Route = createFileRoute("/api/webhooks/cashfree")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const secretKey = getCashfreeWebhookSecret(process.env);
          const rawBody = await request.text();

          const result = await handleCashfreeWebhook({
            rawBody,
            headers: request.headers,
            secretKey,
            recordEvent: async (event) => {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              type WebhookRpcResult = {
                data: {
                  ok?: boolean;
                  outcome?: string;
                  duplicate_event?: boolean;
                } | null;
                error: { code?: string; message?: string } | null;
              };
              const rpcClient = supabaseAdmin as unknown as {
                rpc: (fn: string, args: Record<string, unknown>) => Promise<WebhookRpcResult>;
              };
              const { data, error } = await rpcClient.rpc("record_certificate_payment_event", {
                p_dedupe_key: event.dedupeKey,
                p_event_type: event.eventType,
                p_merchant_order_id: event.merchantOrderId,
                p_cf_order_id: event.cfOrderId,
                p_cf_payment_id: event.cfPaymentId,
                p_payment_status: event.paymentStatus,
                p_amount_paise: event.amountPaise,
                p_currency: event.currency,
                p_payload: event.payload,
              });

              if (error) {
                console.error(
                  "[cashfree-webhook] record_certificate_payment_event failed:",
                  error.code ?? "database_error",
                );
                throw new Error("Webhook ledger write failed");
              }

              return data;
            },
          });

          return jsonResponse(result);
        } catch (error) {
          console.error("[cashfree-webhook] unexpected failure:", error);
          return jsonResponse({ status: 503, body: { ok: false, error: "processing_failed" } });
        }
      },
    },
  },
});
