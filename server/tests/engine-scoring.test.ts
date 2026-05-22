import { describe, it, expect } from "vitest";
import { riskScore, anomalyScore, type ScoringContext } from "../src/engine/scoring.js";
import { IncidentType, VehicleStatus } from "@logistics/shared";

const nowMs = Date.UTC(2026, 4, 22, 12, 0, 0);

function ctx(overrides: Partial<ScoringContext> = {}): ScoringContext {
  return {
    slaDeadlineMs: nowMs + 60 * 60_000,
    etaMs: nowMs + 30 * 60_000,
    nowMs,
    routeProgress: 0.4,
    speedKph: 30,
    activeIncidents: [],
    ...overrides,
  };
}

describe("riskScore", () => {
  it("near zero when ETA is comfortably before SLA and no incidents", () => {
    // SLA in 3h, ETA in 1h → buffer = +2h, way above the 60-min "safe" threshold.
    const r = riskScore(
      ctx({ slaDeadlineMs: nowMs + 180 * 60_000, etaMs: nowMs + 60 * 60_000 }),
    );
    expect(r).toBeLessThanOrEqual(5);
  });

  it("rises when ETA pushes past SLA", () => {
    // SLA in 30min, ETA in 90min → buffer = -60min.
    const r = riskScore(ctx({ etaMs: nowMs + 90 * 60_000, slaDeadlineMs: nowMs + 30 * 60_000 }));
    expect(r).toBeGreaterThan(40);
  });

  it("is bounded to <=100 even under worst conditions", () => {
    const r = riskScore(
      ctx({
        etaMs: nowMs + 120 * 60_000,
        slaDeadlineMs: nowMs - 60 * 60_000,
        routeProgress: 1,
        activeIncidents: [
          { type: IncidentType.Traffic, severity: 1 },
          { type: IncidentType.Delay, severity: 1 },
        ],
      }),
    );
    expect(r).toBeLessThanOrEqual(100);
    expect(r).toBeGreaterThanOrEqual(80);
  });
});

describe("anomalyScore", () => {
  it("zero when moving normally without incidents", () => {
    const a = anomalyScore(ctx({ speedKph: 50, routeProgress: 0.3 }), VehicleStatus.Enroute);
    expect(a).toBe(0);
  });

  it("high when enroute but speed ~ 0", () => {
    const a = anomalyScore(ctx({ speedKph: 0, routeProgress: 0.4 }), VehicleStatus.Stopped);
    expect(a).toBeGreaterThan(30);
  });

  it("very high with a lost incident", () => {
    const a = anomalyScore(
      ctx({
        speedKph: 0,
        routeProgress: 0.4,
        activeIncidents: [{ type: IncidentType.Lost, severity: 1 }],
      }),
      VehicleStatus.Stopped,
    );
    expect(a).toBeGreaterThanOrEqual(80);
  });
});
