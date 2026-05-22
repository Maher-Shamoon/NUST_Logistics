import { prisma } from "../db/client.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { getIO } from "../realtime/io.js";
import {
  ShipmentStatus,
  SocketEvent,
  type ShipmentDTO,
  type RefundStatus,
} from "@logistics/shared";
import { riskScore, anomalyScore, type ScoringContext } from "../engine/scoring.js";
import { RULES, type RuleContext } from "../engine/rules.js";
import { dispatch } from "../engine/dispatcher.js";
import { recordDecision } from "../engine/auditor.js";

/**
 * Evaluates every "active" shipment (created or enroute) each tick:
 *  1. Build a scoring context from current DB + simulation state.
 *  2. Compute risk + anomaly scores; persist them to the Shipment row.
 *  3. Evaluate every rule. For each fired rule, dispatch its actions,
 *     collect results, and write an append-only Decision row.
 *
 * Rules and dispatch are deterministic — no LLM input here.
 */
async function tick(): Promise<void> {
  const nowMs = Date.now();

  const shipments = await prisma.shipment.findMany({
    where: { status: { in: [ShipmentStatus.Created, ShipmentStatus.Enroute] } },
    include: {
      customer: true,
      vehicle: true,
      incidents: { where: { resolvedAt: null } },
    },
  });

  for (const s of shipments) {
    const ctx: ScoringContext = {
      slaDeadlineMs: s.slaDeadline.getTime(),
      etaMs: (s.currentEta ?? s.slaDeadline).getTime(),
      nowMs,
      routeProgress: s.vehicle.routeProgress,
      speedKph: s.vehicle.speedKph,
      activeIncidents: s.incidents.map((i) => ({ type: i.type, severity: i.severity })),
    };

    const risk = riskScore(ctx);
    const anomaly = anomalyScore(ctx, s.vehicle.status);

    // Deterministic id for the "current SLA violation event": flips when the
    // shipment becomes late. Used by refund idempotency keys to guarantee
    // the same SLA breach never refunds twice.
    const slaViolationEventId =
      nowMs > s.slaDeadline.getTime()
        ? `${s.id}-sla-${s.slaDeadline.getTime()}`
        : "none";

    const ruleCtx: RuleContext = {
      shipmentId: s.id,
      customerIsVip: s.customer.isVip,
      status: s.status,
      slaDeadlineMs: s.slaDeadline.getTime(),
      nowMs,
      riskScore: risk,
      anomalyScore: anomaly,
      slaViolationEventId,
    };

    // Persist scores + emit shipment update (always, even if no rule fires).
    const updated = await prisma.shipment.update({
      where: { id: s.id },
      data: { riskScore: risk, anomalyScore: anomaly },
    });

    const dto: ShipmentDTO = {
      id: updated.id,
      customerId: updated.customerId,
      vehicleId: updated.vehicleId,
      originLat: updated.originLat,
      originLng: updated.originLng,
      destLat: updated.destLat,
      destLng: updated.destLng,
      status: updated.status as ShipmentDTO["status"],
      createdAt: updated.createdAt.toISOString(),
      slaDeadline: updated.slaDeadline.toISOString(),
      currentEta: updated.currentEta?.toISOString() ?? null,
      riskScore: updated.riskScore,
      anomalyScore: updated.anomalyScore,
      refundStatus: updated.refundStatus as RefundStatus,
    };
    try {
      getIO().emit(SocketEvent.ShipmentUpdated, dto);
    } catch {
      /* io not ready during boot-time evaluation */
    }

    // Evaluate every rule; rules are intentionally non-exclusive (audit-friendly).
    for (const rule of RULES) {
      const actions = rule.evaluate(ruleCtx);
      if (!actions || actions.length === 0) continue;

      const inputsSnapshot = {
        shipmentId: s.id,
        customerIsVip: s.customer.isVip,
        riskScore: risk,
        anomalyScore: anomaly,
        slaDeadline: s.slaDeadline.toISOString(),
        nowIso: new Date(nowMs).toISOString(),
        routeProgress: s.vehicle.routeProgress,
        speedKph: s.vehicle.speedKph,
        activeIncidentTypes: s.incidents.map((i) => i.type),
        vehicleStatus: s.vehicle.status,
        slaViolationEventId,
      };

      // Dispatch each action; collect results + apiResults for the audit row.
      const results = await Promise.all(actions.map((a) => dispatch(s.id, a)));

      const apiResults: Record<string, unknown> = {};
      results.forEach((r, i) => {
        if ("apiResult" in r && r.apiResult !== undefined) {
          apiResults[`${i}:${r.type}`] = r.apiResult;
        }
      });

      await recordDecision({
        shipmentId: s.id,
        trigger: rule.trigger,
        ruleId: rule.id,
        inputsSnapshot,
        actions,
        actionResults: results,
        apiResults,
        dryRun: env.AGENT_DRY_RUN,
      });
    }
  }
}

let timer: NodeJS.Timeout | null = null;

export function startMonitoring(): void {
  if (timer) return;
  timer = setInterval(() => {
    tick().catch((err) => logger.error({ err }, "monitoring tick failed"));
  }, env.MONITOR_TICK_MS);
  logger.info(
    { tickMs: env.MONITOR_TICK_MS, dryRun: env.AGENT_DRY_RUN },
    "monitoring loop started",
  );
}

export function stopMonitoring(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
