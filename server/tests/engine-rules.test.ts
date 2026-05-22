import { describe, it, expect } from "vitest";
import { RULES, type RuleContext } from "../src/engine/rules.js";
import { ShipmentStatus } from "@logistics/shared";

const nowMs = Date.UTC(2026, 4, 22, 12, 0, 0);

function ctx(overrides: Partial<RuleContext> = {}): RuleContext {
  return {
    shipmentId: "s1",
    customerIsVip: false,
    status: ShipmentStatus.Enroute,
    slaDeadlineMs: nowMs + 60 * 60_000,
    nowMs,
    riskScore: 10,
    anomalyScore: 0,
    slaViolationEventId: "none",
    ...overrides,
  };
}

function fireRule(id: string, c: RuleContext) {
  const rule = RULES.find((r) => r.id === id)!;
  return rule.evaluate(c);
}

describe("rule: high_risk", () => {
  it("does not fire below 80", () => {
    expect(fireRule("high_risk", ctx({ riskScore: 79 }))).toBeNull();
  });
  it("fires at >=80 for non-VIP", () => {
    const out = fireRule("high_risk", ctx({ riskScore: 85 }));
    expect(out).not.toBeNull();
    expect(out!.map((a) => a.type)).toEqual(["reroute", "slack_alert", "customer_sms"]);
  });
  it("does NOT fire for VIP at >=70 (vip_high_risk takes it)", () => {
    expect(fireRule("high_risk", ctx({ customerIsVip: true, riskScore: 85 }))).toBeNull();
  });
});

describe("rule: vip_high_risk", () => {
  it("fires for VIP at >=70 with high-priority slack", () => {
    const out = fireRule("vip_high_risk", ctx({ customerIsVip: true, riskScore: 72 }));
    expect(out).not.toBeNull();
    const slack = out!.find((a) => a.type === "slack_alert");
    expect(slack && "priority" in slack && slack.priority).toBe("high");
  });
  it("does not fire for non-VIP", () => {
    expect(fireRule("vip_high_risk", ctx({ riskScore: 95 }))).toBeNull();
  });
});

describe("rule: sla_violation", () => {
  it("does not fire before deadline", () => {
    expect(fireRule("sla_violation", ctx({ slaDeadlineMs: nowMs + 60_000 }))).toBeNull();
  });
  it("fires after deadline and emits refund_request", () => {
    const out = fireRule(
      "sla_violation",
      ctx({ slaDeadlineMs: nowMs - 30 * 60_000, slaViolationEventId: "s1-sla-123" }),
    );
    expect(out).not.toBeNull();
    const refund = out!.find((a) => a.type === "refund_request");
    expect(refund).toBeTruthy();
    if (refund && refund.type === "refund_request") {
      expect(refund.amountUsd).toBeGreaterThan(0);
      expect(refund.idempotencyKeyParts).toEqual(["s1", "sla", "s1-sla-123"]);
    }
  });
  it("returns 50% refund when >=2h late", () => {
    const out = fireRule("sla_violation", ctx({ slaDeadlineMs: nowMs - 150 * 60_000 }));
    const refund = out!.find((a) => a.type === "refund_request");
    if (refund && refund.type === "refund_request") {
      expect(refund.amountUsd).toBe(50);
    }
  });
});

describe("rule: anomaly_high", () => {
  it("never emits refund_request, only slack + approval_queue", () => {
    const out = fireRule("anomaly_high", ctx({ anomalyScore: 90 }));
    expect(out).not.toBeNull();
    const types = out!.map((a) => a.type);
    expect(types).toContain("approval_queue");
    expect(types).toContain("slack_alert");
    expect(types).not.toContain("refund_request");
  });
});
