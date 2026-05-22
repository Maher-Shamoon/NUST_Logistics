import { prisma } from "../db/client.js";
import { env } from "../config/env.js";
import { logger } from "./logger.js";
import {
  ApprovalCategory,
  ApprovalStatus,
  PaymentKind,
  PaymentStatus,
  RefundStatus,
} from "@logistics/shared";
import { refundCapture, type RefundResult } from "../integrations/paypal.js";

export interface GuardrailDecision {
  /** What actually happened, used by audit + UI. */
  outcome:
    | "issued"
    | "skipped_idempotent"
    | "queued_for_approval"
    | "queued_circuit_breaker"
    | "capped_then_issued"
    | "failed";
  /** Final amount after caps. */
  amountUsd: number;
  /** Whether external call was attempted. False in dry-run, breaker-tripped, queued, or idempotent skip. */
  apiCalled: boolean;
  /** PayPal response when apiCalled=true. */
  apiResult?: RefundResult;
  /** When queued, the Approval row id. */
  approvalId?: string;
  /** When issued, the Payment row id. */
  paymentId?: string;
  /** Human-readable detail for the audit. */
  detail: string;
}

export interface ProcessRefundArgs {
  shipmentId: string;
  amountUsd: number;
  reason: string;
  /** Deterministic key: same SLA-violation event → same key → idempotent. */
  idempotencyKey: string;
  /** Optional PayPal capture id from the original purchase. */
  captureId?: string | null;
}

/**
 * Apply all §7 guardrails before any PayPal call. Order matters:
 *   1. Idempotency lookup (cheapest, safest)
 *   2. Daily circuit breaker (system-wide halt)
 *   3. Per-shipment cap (silently clamps)
 *   4. Approval threshold (routes to queue, no external call)
 *   5. Execute via paypal.refundCapture (which itself respects AGENT_DRY_RUN)
 * Always writes either a Payment row (issued/failed) or an Approval row (queued)
 * — never both.
 */
export async function processRefund(args: ProcessRefundArgs): Promise<GuardrailDecision> {
  // (1) Idempotency: have we already attempted this exact violation?
  const prior = await prisma.payment.findUnique({ where: { idempotencyKey: args.idempotencyKey } });
  if (prior) {
    logger.info(
      { shipmentId: args.shipmentId, key: args.idempotencyKey, priorStatus: prior.status },
      "[guardrail] duplicate refund skipped (idempotent)",
    );
    return {
      outcome: "skipped_idempotent",
      amountUsd: prior.amount,
      apiCalled: false,
      paymentId: prior.id,
      detail: `existing refund ${prior.id} (status=${prior.status})`,
    };
  }

  // (2) Daily circuit breaker: total successful auto-refunds in last 24h.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const dailyCount = await prisma.payment.count({
    where: {
      kind: PaymentKind.Refund,
      status: PaymentStatus.Succeeded,
      createdAt: { gte: since },
    },
  });
  if (dailyCount >= env.REFUND_DAILY_CIRCUIT_BREAKER) {
    logger.error(
      { dailyCount, limit: env.REFUND_DAILY_CIRCUIT_BREAKER },
      "[guardrail] daily circuit breaker tripped — halting auto-refunds",
    );
    const approval = await prisma.approval.create({
      data: {
        shipmentId: args.shipmentId,
        category: ApprovalCategory.Refund,
        reason: `Circuit breaker tripped (${dailyCount} refunds/24h). ${args.reason}`,
        amountUsd: args.amountUsd,
        idempotencyKey: args.idempotencyKey,
        status: ApprovalStatus.Pending,
      },
    });
    await prisma.shipment.update({
      where: { id: args.shipmentId },
      data: { refundStatus: RefundStatus.AwaitingApproval },
    });
    return {
      outcome: "queued_circuit_breaker",
      amountUsd: args.amountUsd,
      apiCalled: false,
      approvalId: approval.id,
      detail: `circuit breaker (${dailyCount}/${env.REFUND_DAILY_CIRCUIT_BREAKER}) — queued for approval`,
    };
  }

  // (3) Per-shipment cap: silently clamp. Audit captures both requested + final.
  const capped = Math.min(args.amountUsd, env.REFUND_MAX_PER_SHIPMENT_USD);
  const wasCapped = capped < args.amountUsd;

  // (4) Approval threshold.
  if (capped > env.REFUND_AUTO_APPROVE_LIMIT_USD) {
    logger.info(
      { shipmentId: args.shipmentId, amount: capped, limit: env.REFUND_AUTO_APPROVE_LIMIT_USD },
      "[guardrail] over auto-approve limit — queueing for human approval",
    );
    const approval = await prisma.approval.create({
      data: {
        shipmentId: args.shipmentId,
        category: ApprovalCategory.Refund,
        reason: args.reason,
        amountUsd: capped,
        idempotencyKey: args.idempotencyKey,
        status: ApprovalStatus.Pending,
      },
    });
    await prisma.shipment.update({
      where: { id: args.shipmentId },
      data: { refundStatus: RefundStatus.AwaitingApproval },
    });
    return {
      outcome: "queued_for_approval",
      amountUsd: capped,
      apiCalled: false,
      approvalId: approval.id,
      detail: wasCapped
        ? `capped $${args.amountUsd}->$${capped} then queued (> $${env.REFUND_AUTO_APPROVE_LIMIT_USD})`
        : `queued (> $${env.REFUND_AUTO_APPROVE_LIMIT_USD})`,
    };
  }

  // (5) Execute. paypal.refundCapture handles dry-run + missing creds.
  return await executeRefund({
    shipmentId: args.shipmentId,
    amountUsd: capped,
    reason: args.reason,
    idempotencyKey: args.idempotencyKey,
    captureId: args.captureId,
    wasCapped,
  });
}

interface ExecuteArgs extends ProcessRefundArgs {
  wasCapped: boolean;
}

/**
 * Execute the actual refund. Called by processRefund directly (under-threshold)
 * and by the approvals route on operator approval. Writes Payment row first
 * with PENDING, then upgrades — so idempotency key is reserved even on crash
 * between call and DB write.
 */
export async function executeRefund(args: ExecuteArgs): Promise<GuardrailDecision> {
  // Reserve the idempotency key BEFORE the external call.
  const pending = await prisma.payment.create({
    data: {
      shipmentId: args.shipmentId,
      kind: PaymentKind.Refund,
      amount: args.amountUsd,
      currency: "USD",
      idempotencyKey: args.idempotencyKey,
      status: PaymentStatus.Pending,
      reason: args.reason,
    },
  });

  const apiResult = await refundCapture({
    captureId: args.captureId ?? "",
    amountUsd: args.amountUsd,
    idempotencyKey: args.idempotencyKey,
    noteToPayer: "SLA-based refund",
  });

  const finalStatus = apiResult.ok ? PaymentStatus.Succeeded : PaymentStatus.Failed;
  const final = await prisma.payment.update({
    where: { id: pending.id },
    data: { status: finalStatus, providerTxnId: apiResult.refundId },
  });

  await prisma.shipment.update({
    where: { id: args.shipmentId },
    data: { refundStatus: apiResult.ok ? RefundStatus.Issued : RefundStatus.Failed },
  });

  return {
    outcome: apiResult.ok ? (args.wasCapped ? "capped_then_issued" : "issued") : "failed",
    amountUsd: args.amountUsd,
    apiCalled: !apiResult.skipped,
    apiResult,
    paymentId: final.id,
    detail: apiResult.skipped
      ? `skipped (${apiResult.skipped})`
      : apiResult.ok
        ? `refund ${apiResult.refundId ?? "?"} ${apiResult.status ?? ""}`
        : `failed: ${apiResult.error}`,
  };
}
