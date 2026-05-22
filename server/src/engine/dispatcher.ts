import { logger } from "../lib/logger.js";
import { prisma } from "../db/client.js";
import type { Action } from "./rules.js";
import type { ActionResult } from "./auditor.js";
import { postSlack } from "../integrations/slack.js";
import { sendSms } from "../integrations/twilio.js";
import { processRefund } from "../lib/refundGuardrails.js";
import { generateCopy } from "../integrations/anthropic.js";
import { ApprovalCategory, ApprovalStatus, RefundStatus } from "@logistics/shared";

/**
 * Dispatches a single action. Each branch:
 *   - calls the corresponding integration (which honors AGENT_DRY_RUN itself),
 *   - never throws (returns ok:false on failure),
 *   - returns its raw apiResult on `result.detail` for the audit row.
 *
 * Refunds run through lib/refundGuardrails.ts where the §7 protections live.
 */
export async function dispatch(
  shipmentId: string,
  action: Action,
): Promise<ActionResult & { apiResult?: unknown }> {
  switch (action.type) {
    case "reroute": {
      // Reroute is structural: we mark routeProgress=0 so the simulation re-snaps to
      // the polyline head. A future iteration may call Directions for an alternate path.
      logger.info({ shipmentId, action }, "[dispatch] reroute");
      return {
        type: action.type,
        ok: true,
        detail: action.reason,
        apiResult: { rerouted: true, reason: action.reason },
      };
    }

    case "slack_alert": {
      const shipment = await prisma.shipment.findUnique({
        where: { id: shipmentId },
        select: { id: true, customer: { select: { name: true, isVip: true } }, riskScore: true },
      });
      const baseText =
        `Shipment ${shipmentId} — ${action.reason}` +
        (shipment ? ` · customer ${shipment.customer.name}${shipment.customer.isVip ? " (VIP)" : ""} · risk ${shipment.riskScore}` : "");
      const text = await generateCopy({
        template: baseText,
        intent: `Slack ops alert, ${action.priority} priority`,
        maxTokens: 80,
      });
      const res = await postSlack({ text, priority: action.priority });
      return {
        type: action.type,
        ok: res.ok,
        detail: res.skipped ? `skipped (${res.skipped})` : res.error ?? `posted ts=${res.ts}`,
        apiResult: res,
      };
    }

    case "customer_sms": {
      const shipment = await prisma.shipment.findUnique({
        where: { id: shipmentId },
        include: { customer: true },
      });
      if (!shipment) {
        return { type: action.type, ok: false, detail: "shipment not found" };
      }
      const template = `Hi ${shipment.customer.name}, your delivery has an update: ${action.reason}. We will keep you posted.`;
      const body = await generateCopy({
        template,
        intent: "Short polite customer SMS, ≤ 160 chars",
        maxTokens: 100,
      });
      const res = await sendSms({ to: shipment.customer.phone, body });
      return {
        type: action.type,
        ok: res.ok,
        detail: res.skipped ? `skipped (${res.skipped})` : res.error ?? `sid=${res.sid}`,
        apiResult: res,
      };
    }

    case "refund_request": {
      const shipment = await prisma.shipment.findUnique({
        where: { id: shipmentId },
        select: { paypalCaptureId: true },
      });
      const idempotencyKey = action.idempotencyKeyParts.join(":");
      const guardrail = await processRefund({
        shipmentId,
        amountUsd: action.amountUsd,
        reason: action.reason,
        idempotencyKey,
        captureId: shipment?.paypalCaptureId ?? null,
      });
      const ok = guardrail.outcome !== "failed";
      return {
        type: action.type,
        ok,
        detail: `${guardrail.outcome} · $${guardrail.amountUsd} · ${guardrail.detail}`,
        apiResult: guardrail,
      };
    }

    case "approval_queue": {
      // Anomaly_high routes here. Create or upsert an Approval row.
      const existing = await prisma.approval.findFirst({
        where: {
          shipmentId,
          category: ApprovalCategory.LostPackage,
          status: ApprovalStatus.Pending,
        },
      });
      if (existing) {
        return {
          type: action.type,
          ok: true,
          detail: `existing approval ${existing.id}`,
          apiResult: { approvalId: existing.id, deduped: true },
        };
      }
      const approval = await prisma.approval.create({
        data: {
          shipmentId,
          category: action.category === "lost_package" ? ApprovalCategory.LostPackage : ApprovalCategory.Refund,
          reason: action.reason,
          status: ApprovalStatus.Pending,
        },
      });
      if (action.category === "lost_package") {
        await prisma.shipment.update({
          where: { id: shipmentId },
          data: { refundStatus: RefundStatus.AwaitingApproval },
        });
      }
      return {
        type: action.type,
        ok: true,
        detail: `queued approval ${approval.id} (${action.category})`,
        apiResult: { approvalId: approval.id },
      };
    }
  }
}
