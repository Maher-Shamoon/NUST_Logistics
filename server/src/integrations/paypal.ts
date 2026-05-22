import { Client, Environment, PaymentsController } from "@paypal/paypal-server-sdk";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { withRetry } from "../lib/retry.js";

let client: Client | null = null;
let payments: PaymentsController | null = null;

function getPayments(): PaymentsController | null {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) return null;
  if (!client) {
    client = new Client({
      clientCredentialsAuthCredentials: {
        oAuthClientId: env.PAYPAL_CLIENT_ID,
        oAuthClientSecret: env.PAYPAL_CLIENT_SECRET,
      },
      environment: env.PAYPAL_ENV === "live" ? Environment.Production : Environment.Sandbox,
      timeout: 10_000,
    });
    payments = new PaymentsController(client);
  }
  return payments;
}

export interface RefundResult {
  ok: boolean;
  refundId?: string;
  status?: string;
  error?: string;
  skipped?: "dry-run" | "no-credentials" | "no-capture";
}

/**
 * Refund a captured payment. Honors AGENT_DRY_RUN. Returns a structured result
 * — never throws — so the dispatcher's audit row is always written.
 *
 * §7 guardrails (caps, idempotency, circuit breaker, approval threshold) are
 * enforced UPSTREAM by lib/refundGuardrails.ts. This module is the thin client.
 */
export async function refundCapture(args: {
  captureId: string;
  amountUsd: number;
  idempotencyKey: string;
  noteToPayer?: string;
}): Promise<RefundResult> {
  if (env.AGENT_DRY_RUN) {
    logger.info(
      { captureId: args.captureId, amount: args.amountUsd, key: args.idempotencyKey },
      "[paypal] dry-run skip",
    );
    return { ok: true, skipped: "dry-run" };
  }
  if (!args.captureId) {
    logger.warn({ key: args.idempotencyKey }, "[paypal] no captureId — skipping (sandbox stub)");
    return { ok: true, skipped: "no-capture" };
  }
  const p = getPayments();
  if (!p) {
    logger.warn({ key: args.idempotencyKey }, "[paypal] no credentials — skipping");
    return { ok: true, skipped: "no-credentials" };
  }
  try {
    const res = await withRetry(
      () =>
        p.refundCapturedPayment({
          captureId: args.captureId,
          paypalRequestId: args.idempotencyKey,
          body: {
            amount: { value: args.amountUsd.toFixed(2), currencyCode: "USD" },
            noteToPayer: args.noteToPayer,
          },
        }),
      { retries: 3, onAttemptError: (err, attempt) =>
          logger.warn({ err, attempt }, "paypal refund failed; retrying"),
      },
    );
    return {
      ok: true,
      refundId: res.result.id ?? undefined,
      status: res.result.status ?? undefined,
    };
  } catch (err) {
    logger.error({ err }, "paypal refund failed after retries");
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
