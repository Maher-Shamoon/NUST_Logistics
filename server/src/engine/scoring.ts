import { RISK_WEIGHTS, ANOMALY_WEIGHTS } from "./config.js";
import { IncidentType } from "@logistics/shared";

/**
 * The minimum shape the engine needs about a shipment to score it. Keeping this
 * narrow makes the scoring functions trivially unit-testable without DB fixtures.
 */
export interface ScoringContext {
  /** ms — slaDeadline.getTime() */
  slaDeadlineMs: number;
  /** ms — currentEta?.getTime() ?? slaDeadlineMs (best-effort) */
  etaMs: number;
  /** "now" used for evaluation; injectable for tests. */
  nowMs: number;
  /** 0..1 route progress from the vehicle. */
  routeProgress: number;
  /** kph speed reported by the simulation (0 = stopped). */
  speedKph: number;
  /** Active incidents (resolvedAt is null). */
  activeIncidents: Array<{ type: string; severity: number }>;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

/**
 * Risk component: time buffer.
 * Maps "minutes of buffer" → [0,1] where:
 *   buffer >= +60 min  → 0.0  (very safe)
 *   buffer == 0        → 0.7  (right at deadline)
 *   buffer <= -30 min  → 1.0  (well past deadline)
 */
function timeBufferRisk(ctx: ScoringContext): number {
  const bufferMin = (ctx.slaDeadlineMs - ctx.etaMs) / 60_000;
  if (bufferMin >= 60) return 0;
  if (bufferMin <= -30) return 1;
  // Piecewise linear: 60..0 → 0..0.7, 0..-30 → 0.7..1.0
  if (bufferMin >= 0) return 0.7 * (1 - bufferMin / 60);
  return 0.7 + 0.3 * (-bufferMin / 30);
}

/** Risk component: traffic incidents. Sums severity of traffic-type incidents, clamped. */
function trafficDelayRisk(ctx: ScoringContext): number {
  const sum = ctx.activeIncidents
    .filter((i) => i.type === IncidentType.Traffic || i.type === IncidentType.Delay)
    .reduce((s, i) => s + i.severity, 0);
  return clamp01(sum);
}

/** Risk component: max severity across any active incident. */
function incidentSeverityRisk(ctx: ScoringContext): number {
  if (ctx.activeIncidents.length === 0) return 0;
  return clamp01(Math.max(...ctx.activeIncidents.map((i) => i.severity)));
}

/** Risk component: progress compounder — high progress with low buffer is worse. */
function routeProgressRisk(ctx: ScoringContext): number {
  const bufferMin = (ctx.slaDeadlineMs - ctx.etaMs) / 60_000;
  if (bufferMin > 30) return 0;
  return clamp01(ctx.routeProgress);
}

export function riskScore(ctx: ScoringContext): number {
  const components = {
    timeBuffer: timeBufferRisk(ctx),
    trafficDelay: trafficDelayRisk(ctx),
    incidentSeverity: incidentSeverityRisk(ctx),
    routeProgress: routeProgressRisk(ctx),
  };
  const totalWeight =
    RISK_WEIGHTS.timeBuffer +
    RISK_WEIGHTS.trafficDelay +
    RISK_WEIGHTS.incidentSeverity +
    RISK_WEIGHTS.routeProgress;
  const weighted =
    components.timeBuffer * RISK_WEIGHTS.timeBuffer +
    components.trafficDelay * RISK_WEIGHTS.trafficDelay +
    components.incidentSeverity * RISK_WEIGHTS.incidentSeverity +
    components.routeProgress * RISK_WEIGHTS.routeProgress;
  return Math.round((weighted / totalWeight) * 100);
}

/** Anomaly component: enroute but speed ~0 for an extended window (proxy: speed<1 kph). */
function stalledAnomaly(ctx: ScoringContext, vehicleStatus: string): number {
  const enroute = vehicleStatus === "enroute" || vehicleStatus === "stopped";
  if (!enroute) return 0;
  if (ctx.speedKph < 1 && ctx.routeProgress < 1) return 1;
  if (ctx.speedKph < 5 && ctx.routeProgress < 0.95) return 0.5;
  return 0;
}

/**
 * Off-route placeholder for MVP. Without per-tick comparison vs polyline path,
 * we approximate: if `lost` incident is active, treat as off-route too.
 */
function offRouteAnomaly(ctx: ScoringContext): number {
  return ctx.activeIncidents.some((i) => i.type === IncidentType.Lost) ? 1 : 0;
}

function lostIncidentAnomaly(ctx: ScoringContext): number {
  const lost = ctx.activeIncidents.find((i) => i.type === IncidentType.Lost);
  return lost ? clamp01(lost.severity) : 0;
}

export function anomalyScore(ctx: ScoringContext, vehicleStatus: string): number {
  const components = {
    stalled: stalledAnomaly(ctx, vehicleStatus),
    offRoute: offRouteAnomaly(ctx),
    lostIncident: lostIncidentAnomaly(ctx),
  };
  const totalWeight =
    ANOMALY_WEIGHTS.stalled + ANOMALY_WEIGHTS.offRoute + ANOMALY_WEIGHTS.lostIncident;
  const weighted =
    components.stalled * ANOMALY_WEIGHTS.stalled +
    components.offRoute * ANOMALY_WEIGHTS.offRoute +
    components.lostIncident * ANOMALY_WEIGHTS.lostIncident;
  return Math.round((weighted / totalWeight) * 100);
}
