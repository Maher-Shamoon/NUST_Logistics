/**
 * §7 guardrails: idempotency, caps, circuit breaker, approval threshold.
 *
 * These exercise the actual SQLite dev DB. AGENT_DRY_RUN=true (default) so the
 * PayPal client is a no-op; we're verifying the GUARDRAIL logic, not PayPal.
 */
import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { processRefund } from "../src/lib/refundGuardrails.js";
import { PaymentKind, PaymentStatus, ApprovalStatus } from "@logistics/shared";

const prisma = new PrismaClient();

let customerId = "";
let vehicleId = "";
let shipmentId = "";

async function freshFixtures(): Promise<void> {
  // Clean ONLY the records this test will touch (don't nuke seed data).
  await prisma.payment.deleteMany({ where: { idempotencyKey: { startsWith: "test:" } } });
  await prisma.approval.deleteMany({ where: { idempotencyKey: { startsWith: "test:" } } });
  await prisma.shipment.deleteMany({ where: { customer: { email: "guardrail@test" } } });
  await prisma.vehicle.deleteMany({ where: { label: "GUARDRAIL-VEH" } });
  await prisma.customer.deleteMany({ where: { email: "guardrail@test" } });

  const c = await prisma.customer.create({
    data: { name: "Guardrail Tester", phone: "+15550000000", email: "guardrail@test" },
  });
  const v = await prisma.vehicle.create({
    data: { label: "GUARDRAIL-VEH", status: "idle", currentLat: 0, currentLng: 0 },
  });
  const s = await prisma.shipment.create({
    data: {
      customerId: c.id,
      vehicleId: v.id,
      originLat: 0,
      originLng: 0,
      destLat: 1,
      destLng: 1,
      status: "enroute",
      slaDeadline: new Date(Date.now() - 60_000),
    },
  });
  customerId = c.id;
  vehicleId = v.id;
  shipmentId = s.id;
}

beforeAll(async () => {
  // Sanity: tests must run with dry-run on so we don't hit PayPal.
  process.env.AGENT_DRY_RUN = "true";
});

beforeEach(freshFixtures);

afterAll(async () => {
  await prisma.payment.deleteMany({ where: { idempotencyKey: { startsWith: "test:" } } });
  await prisma.approval.deleteMany({ where: { idempotencyKey: { startsWith: "test:" } } });
  await prisma.shipment.deleteMany({ where: { id: shipmentId } });
  await prisma.vehicle.deleteMany({ where: { id: vehicleId } });
  await prisma.customer.deleteMany({ where: { id: customerId } });
  await prisma.$disconnect();
});

describe("refund guardrails", () => {
  it("under-threshold refund executes and writes a Payment row", async () => {
    const out = await processRefund({
      shipmentId,
      amountUsd: 20,
      reason: "SLA",
      idempotencyKey: "test:under-threshold-1",
    });
    expect(out.outcome).toBe("issued");
    expect(out.amountUsd).toBe(20);
    expect(out.paymentId).toBeTruthy();
  });

  it("duplicate refund with same idempotency key is skipped", async () => {
    const key = "test:dup-1";
    const first = await processRefund({ shipmentId, amountUsd: 20, reason: "SLA", idempotencyKey: key });
    const second = await processRefund({ shipmentId, amountUsd: 20, reason: "SLA", idempotencyKey: key });
    expect(first.outcome).toBe("issued");
    expect(second.outcome).toBe("skipped_idempotent");
    const rows = await prisma.payment.count({ where: { idempotencyKey: key } });
    expect(rows).toBe(1);
  });

  it("over-threshold refund is queued for approval (no Payment row written)", async () => {
    const out = await processRefund({
      shipmentId,
      amountUsd: 75, // > REFUND_AUTO_APPROVE_LIMIT_USD=25
      reason: "Big SLA breach",
      idempotencyKey: "test:big-1",
    });
    expect(out.outcome).toBe("queued_for_approval");
    expect(out.approvalId).toBeTruthy();
    const payment = await prisma.payment.findUnique({ where: { idempotencyKey: "test:big-1" } });
    expect(payment).toBeNull();
    const approval = await prisma.approval.findUnique({ where: { id: out.approvalId! } });
    expect(approval?.status).toBe(ApprovalStatus.Pending);
  });

  it("amount above max-per-shipment is capped before approval routing", async () => {
    // $500 requested with MAX=$200 and AUTO_LIMIT=$25 → capped to $200, then queued.
    const out = await processRefund({
      shipmentId,
      amountUsd: 500,
      reason: "Catastrophic",
      idempotencyKey: "test:cap-1",
    });
    expect(out.amountUsd).toBe(200);
    expect(out.outcome).toBe("queued_for_approval");
  });

  it("daily circuit breaker trips after N successful refunds", async () => {
    // Pre-seed REFUND_DAILY_CIRCUIT_BREAKER successful refunds in the last 24h
    // using direct Payment.create (bypassing guardrails to set up state).
    const limit = Number(process.env.REFUND_DAILY_CIRCUIT_BREAKER ?? 20);
    for (let i = 0; i < limit; i++) {
      await prisma.payment.create({
        data: {
          shipmentId,
          kind: PaymentKind.Refund,
          amount: 5,
          currency: "USD",
          idempotencyKey: `test:breaker-seed-${i}`,
          status: PaymentStatus.Succeeded,
        },
      });
    }
    const out = await processRefund({
      shipmentId,
      amountUsd: 10,
      reason: "after breaker",
      idempotencyKey: "test:breaker-attempt",
    });
    expect(out.outcome).toBe("queued_circuit_breaker");
    expect(out.approvalId).toBeTruthy();
  });
});
