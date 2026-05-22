import { THRESHOLDS, REFUND_POLICY } from "./config.js";
import { DecisionTrigger } from "@logistics/shared";

/** Action descriptors. The dispatcher consumes these — engine code emits no I/O. */
export type Action =
  | { type: "reroute"; reason: string }
  | { type: "slack_alert"; priority: "normal" | "high"; reason: string }
  | { type: "customer_sms"; reason: string }
  | { type: "refund_request"; amountUsd: number; reason: string; idempotencyKeyParts: string[] }
  | { type: "approval_queue"; reason: string; category: "lost_package" | "refund" };

export interface RuleContext {
  shipmentId: string;
  customerIsVip: boolean;
  status: string;
  slaDeadlineMs: number;
  nowMs: number;
  riskScore: number;
  anomalyScore: number;
  /** Most recent SLA-violation event id (deterministic) — input to refund idempotency key. */
  slaViolationEventId: string;
}

export interface Rule {
  id: string;
  trigger: typeof DecisionTrigger[keyof typeof DecisionTrigger];
  /** Returns the action set when this rule fires, or null. Ordered table — first match wins per rule, but ALL fired rules are recorded. */
  evaluate(ctx: RuleContext): Action[] | null;
}

function refundAmountForLateness(minutesLate: number): number {
  const bucket = REFUND_POLICY.buckets.find((b) => minutesLate <= b.maxMinutesLate);
  const pct = bucket?.percent ?? 0.5;
  return Math.round(REFUND_POLICY.defaultShipmentValueUsd * pct * 100) / 100;
}

/**
 * Ordered rule table. The monitoring loop evaluates ALL rules per tick and
 * records every fired rule as its own Decision row (full audit). Rules are
 * data: condition is a pure function, action set is a static-ish array.
 */
export const RULES: Rule[] = [
  // VIP + elevated risk — checked first so it supersedes the generic high-risk message.
  {
    id: "vip_high_risk",
    trigger: DecisionTrigger.VipHighRisk,
    evaluate: (ctx) => {
      if (!ctx.customerIsVip) return null;
      if (ctx.riskScore < THRESHOLDS.VIP_HIGH_RISK) return null;
      // VIP path uses high-priority Slack and SMS; reroute is implied per spec.
      return [
        { type: "reroute", reason: `VIP risk ${ctx.riskScore}` },
        { type: "slack_alert", priority: "high", reason: `VIP shipment at risk (${ctx.riskScore})` },
        { type: "customer_sms", reason: "VIP delay notice" },
      ];
    },
  },

  // Generic high-risk — non-VIP or VIP risk in [70..80) handled above only if VIP.
  {
    id: "high_risk",
    trigger: DecisionTrigger.HighRisk,
    evaluate: (ctx) => {
      if (ctx.riskScore < THRESHOLDS.HIGH_RISK) return null;
      // Avoid double-firing with vip_high_risk above by skipping if VIP also crossed the higher bar.
      if (ctx.customerIsVip && ctx.riskScore >= THRESHOLDS.VIP_HIGH_RISK) return null;
      return [
        { type: "reroute", reason: `High risk ${ctx.riskScore}` },
        { type: "slack_alert", priority: "normal", reason: `Shipment at risk (${ctx.riskScore})` },
        { type: "customer_sms", reason: "Delay notice" },
      ];
    },
  },

  // SLA breached — refund per policy. Refund auto-approval limit is enforced by
  // the dispatcher (lib/refundGuardrails in Phase 4); here we only request it.
  {
    id: "sla_violation",
    trigger: DecisionTrigger.SlaViolation,
    evaluate: (ctx) => {
      if (ctx.status === "delivered" || ctx.status === "failed") return null;
      if (ctx.nowMs <= ctx.slaDeadlineMs) return null;
      const minutesLate = Math.round((ctx.nowMs - ctx.slaDeadlineMs) / 60_000);
      const amount = refundAmountForLateness(minutesLate);
      return [
        {
          type: "refund_request",
          amountUsd: amount,
          reason: `SLA breached by ${minutesLate}m`,
          // Deterministic key: same shipment + same SLA-violation event → same refund row.
          idempotencyKeyParts: [ctx.shipmentId, "sla", ctx.slaViolationEventId],
        },
        { type: "slack_alert", priority: "normal", reason: `SLA breach (${minutesLate}m late) — refund $${amount}` },
        { type: "customer_sms", reason: `SLA breach acknowledged; refund $${amount}` },
      ];
    },
  },

  // Suspected lost package — escalate, NO auto refund. Always routes to human.
  {
    id: "anomaly_high",
    trigger: DecisionTrigger.AnomalyHigh,
    evaluate: (ctx) => {
      if (ctx.anomalyScore < THRESHOLDS.ANOMALY_HIGH) return null;
      return [
        { type: "slack_alert", priority: "high", reason: `Anomaly ${ctx.anomalyScore} — suspected lost` },
        { type: "approval_queue", category: "lost_package", reason: `Anomaly ${ctx.anomalyScore}` },
      ];
    },
  },
];
