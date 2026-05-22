/**
 * Single source of truth for the deterministic decision engine.
 *
 * Risk score (0..100) is a weighted sum, each component normalized to [0,1]:
 *   - timeBuffer: how close the predicted arrival is to (or past) SLA
 *   - trafficDelay: incremental delay added by traffic-type incidents
 *   - incidentSeverity: highest current incident severity (any type)
 *   - routeProgress: lateness compounds when far along but still slow
 *
 * Anomaly score (0..100) is also weighted, components:
 *   - stalled: enroute vehicle with effectively zero movement
 *   - offRoute: position drift vs. polyline (proxy in this MVP)
 *   - lostIncident: 'lost' type incident raises anomaly hard
 *
 * Weights live here so a single PR changes engine behavior. Sum is normalized,
 * not required to equal 1.0 — the engine divides by sum.
 */

export const RISK_WEIGHTS = {
  timeBuffer: 0.45,
  trafficDelay: 0.2,
  incidentSeverity: 0.2,
  routeProgress: 0.15,
} as const;

export const ANOMALY_WEIGHTS = {
  stalled: 0.4,
  offRoute: 0.2,
  lostIncident: 0.4,
} as const;

/**
 * Rule thresholds. Each rule's condition reads from these constants; do not
 * scatter magic numbers in rules.ts.
 */
export const THRESHOLDS = {
  HIGH_RISK: 80,
  VIP_HIGH_RISK: 70,
  ANOMALY_HIGH: 80,
} as const;

/**
 * SLA refund policy. Engine looks up severity by "minutes late" and picks the
 * first bucket whose maxMinutesLate is exceeded. Capped by REFUND_MAX_PER_SHIPMENT_USD.
 */
export const REFUND_POLICY = {
  buckets: [
    { maxMinutesLate: 120, percent: 0.2 }, // < 2h late: 20%
    { maxMinutesLate: Infinity, percent: 0.5 }, // >= 2h: 50%
  ],
  /** Default per-shipment value used in MVP when we lack a real order total. */
  defaultShipmentValueUsd: 100,
} as const;
