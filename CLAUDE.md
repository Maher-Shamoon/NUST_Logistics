# AI Logistics Operating System — Build Prompt

> **How to use this file.** Everything below the `--- PROMPT START ---` line is the
> prompt. Paste it into Claude Code from the root of an empty repo. Before pasting,
> fill in every `«placeholder»`. Put real secrets in `.env` only — never in this prompt
> or in committed code. Read the "Decisions & rationale" section at the bottom first;
> it explains the non-obvious choices so you can change them if you disagree.

---

--- PROMPT START ---

## 1. Role and objective

You are the lead engineer building the MVP of an **AI Logistics Operating System** — an
agentic control tower that autonomously monitors deliveries, predicts delays, reroutes
vehicles, notifies customers and ops staff, and processes SLA-based refunds.

Build a **working, runnable, multi-file project**, not a mockup. The fleet (vehicles,
shipments, warehouses) is _simulated_; the integrations (Google Maps, Slack, Twilio,
PayPal) are _real_. Treat autonomous money movement as the highest-risk part of the
system and engineer it accordingly.

Work in **phases**. At the end of each phase, stop, summarize what you built, list any
assumptions, and wait for my confirmation before continuing.

## 2. Product summary

A monitoring loop continuously evaluates every active shipment. A deterministic decision
engine fires operational actions when conditions cross thresholds. Every autonomous
action is written to an immutable audit log. An operator dashboard shows a live map,
an AI activity feed, per-shipment intelligence, and controls to inject incidents.

Core capabilities for the MVP: live shipment tracking, real-time map, delay prediction
(risk scoring), smart rerouting, customer SMS notifications, Slack ops alerts, anomaly
detection, autonomous SLA refunds, AI activity feed, and an operator approval queue.

## 3. Fixed tech stack — do not substitute without asking

- **Monorepo** managed with pnpm workspaces: `/server`, `/client`, `/shared` (shared TypeScript types).
- **Backend:** Node.js 20 LTS, TypeScript (strict), Express, Socket.IO for realtime, Prisma ORM, PostgreSQL.
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, `@vis.gl/react-google-maps` for the map.
- **Validation:** Zod for env config and all API request bodies.
- **Logging:** Pino structured logging.
- **Testing:** Vitest for unit tests on the decision engine and refund guardrails.

Before writing integration code, **verify the current official package name and version**
for each SDK against its live documentation (Google Maps Services JS, Slack Web API,
Twilio, and the PayPal Server SDK). Do not assume package names from memory.

## 4. Repository structure

```
/
├─ server/
│  ├─ src/
│  │  ├─ index.ts              # app bootstrap + env validation
│  │  ├─ config/env.ts         # Zod-validated env
│  │  ├─ db/                   # Prisma schema, client, seed
│  │  ├─ models/               # types/repositories
│  │  ├─ simulation/           # vehicle movement engine
│  │  ├─ monitoring/           # tick loop, risk + anomaly scoring
│  │  ├─ engine/               # deterministic decision engine + rule table
│  │  ├─ integrations/         # maps / slack / twilio / paypal clients
│  │  ├─ realtime/             # Socket.IO event hub
│  │  ├─ routes/               # REST API
│  │  └─ lib/                  # retry/backoff, idempotency, audit logger
│  └─ tests/
├─ client/
│  └─ src/
│     ├─ components/           # Map, ActivityFeed, ShipmentPanel, SimControls, ApprovalQueue
│     ├─ hooks/                # useSocket, useShipments
│     └─ pages/Dashboard.tsx
├─ shared/                     # shared enums + DTO types
├─ .env.example
└─ README.md
```

## 5. Data models (Prisma)

Define at minimum:

- **Customer** — id, name, phone, email, isVip, paypalCaptureId.
- **Vehicle** — id, label, status (`idle`/`enroute`/`stopped`), currentLat, currentLng, speedKph, routePolyline, routeProgress.
- **Shipment** — id, customerId, vehicleId, originLat/Lng, destLat/Lng, status (`created`/`enroute`/`delivered`/`failed`), createdAt, slaDeadline, currentEta, riskScore, anomalyScore, refundStatus.
- **Incident** — id, shipmentId, type (`traffic`/`delay`/`lost`), severity, detectedAt, resolvedAt.
- **Decision** — id, shipmentId, createdAt, trigger, inputsSnapshot (JSON), ruleId, actionsTaken (JSON), apiResults (JSON), dryRun (bool). **Append-only — never updated or deleted.**
- **Payment** — id, shipmentId, kind (`payment`/`refund`), amount, currency, idempotencyKey (unique), provider txn id, status.

Provide a seed script: ~6 customers (2 VIP), ~4 vehicles, ~8 shipments with varied SLA deadlines.

## 6. The agentic decision engine — core of the system

The decision engine is **deterministic and auditable**, not free-form LLM output. An LLM
may _only_ be used to generate human-readable copy (Slack summary text, customer SMS
wording) — never to decide whether to refund, reroute, or escalate.

**Risk score (0–100):** a documented weighted formula over predicted-vs-SLA time
buffer, traffic delay, active incident severity, and route progress. Put the weights in
one config file.

**Anomaly score:** rises when telemetry is inconsistent — no progress while `enroute`,
position off-route, or a `lost` incident.

**Rule table:** an explicit, ordered list of rules. Each rule = condition → action set.
Reproduce at least these, and make them data, not scattered `if` statements:

- Risk > 80% → reroute via Maps + Slack ops alert + customer SMS.
- VIP customer + risk > 70% → all of the above, escalated Slack priority.
- SLA deadline violated → issue partial refund per policy (see §7) + customer SMS + Slack alert.
- Anomaly score > 80% (suspected lost package) → Slack escalation, **no auto-refund**, route to human approval queue.

Every evaluation that fires a rule **must** write one `Decision` row capturing the
trigger, the input snapshot, the rule id, every action attempted, and each API result.
This audit log is a hard requirement, not optional.

## 7. Refund guardrails — non-negotiable

Autonomous refunds touch real money. Implement all of the following:

- **Sandbox by default.** Use the PayPal sandbox environment. Live mode is gated behind an explicit `PAYPAL_ENV=live` flag _and_ a startup warning.
- **Dry-run mode.** When `AGENT_DRY_RUN=true`, the engine logs intended actions and writes `Decision` rows but makes **no** external API calls. This must be the default for first runs.
- **Idempotency.** Each refund is keyed by a deterministic `idempotencyKey` (shipmentId + SLA-violation event id). Before issuing, check the `Payment` table; never refund the same violation twice.
- **Caps:** max refund percentage per shipment, max absolute amount per refund, and a daily circuit breaker (max refunds/day across the system) that halts auto-refunds and alerts ops when tripped.
- **Approval threshold.** Refunds above `«REFUND_AUTO_APPROVE_LIMIT»` are not auto-executed — they go to the operator approval queue for a human to approve or reject.
- **Full audit.** Every refund attempt, success, failure, and skip is logged with reason.

## 8. Integration specifications

All four integrations live in `/server/src/integrations`, are **server-side only**, and
read credentials from validated env vars. Wrap every external call in try/catch with
exponential-backoff retry (max 3) and structured error logging. A failed integration
must degrade gracefully — log it, mark the action failed in the `Decision` row, and
continue the loop; never crash the monitoring tick.

- **Google Maps** — Directions for routing/polylines, ETA computation, and rerouting; traffic-aware ETAs. The map render uses a separate browser key restricted by HTTP referrer.
- **Slack** — post ops alerts/escalations to `«SLACK_CHANNEL»` via the Web API. Include shipment id, risk score, and the action the AI took.
- **Twilio** — send customer SMS (delay notice, updated ETA, refund confirmation) from `«TWILIO_FROM_NUMBER»`. Use Twilio test credentials where possible during development.
- **PayPal Server SDK** — sandbox refunds against the original capture. Honor all §7 guardrails.

## 9. Environment and security

- Provide a complete `.env.example` with every variable and a short comment; never commit a real `.env`.
- Validate all env at boot with Zod; fail fast with a clear message if anything is missing.
- Two Maps keys: a server key (no referrer restriction) and a referrer-restricted browser key.
- No secret ever reaches the client bundle or the repo.
- Add basic rate limiting to public REST routes.

## 10. Simulation engine and frontend

**Simulation engine:** vehicles advance along real Google Maps route polylines on a
fixed tick (default 5s) and broadcast positions over Socket.IO. Incident controls
inject conditions: _traffic_ = slowed segment + raised risk; _delay_ = paused vehicle;
_lost_ = stopped vehicle + climbing anomaly score.

**Dashboard** (single page): live Google Map with moving vehicles, routes, and traffic
overlay; an **AI activity feed** streaming decisions in real time; a **shipment
intelligence panel** (ETA, risk score, anomaly score, refund status, delivery
confidence); **incident simulation controls** (Simulate Traffic / Delay / Lost
Package); and an **operator approval queue** for refunds above the threshold and
suspected-lost cases. All panels update live via the WebSocket.

## 11. Build phases — stop for confirmation after each

0. **Scaffold** — monorepo, TypeScript config, env validation, `.env.example`, healthcheck, README skeleton. Verify all four SDK package names against current docs. No external API calls yet.
1. **Data layer** — Prisma schema, migrations, seed script, REST CRUD for shipments/vehicles/customers.
2. **Simulation + map** — vehicle movement engine, Socket.IO broadcast, frontend map rendering moving vehicles along real routes.
3. **Decision engine (dry-run only)** — monitoring loop, risk/anomaly scoring, rule table, `Decision` audit logging. No external calls; `AGENT_DRY_RUN=true`.
4. **Integrations** — wire Slack, then Twilio, then PayPal sandbox, in that order. Apply idempotency and all §7 guardrails. Persist API results to `Decision` rows.
5. **Frontend completion** — activity feed, shipment intelligence panel, simulation controls, approval queue.
6. **Hardening** — retries/backoff, rate limits, decision-engine and guardrail unit tests, full README with setup and run instructions.

## 12. Definition of done

- `pnpm install` then documented commands start server and client cleanly.
- Seeded shipments appear as moving vehicles on the live map.
- Clicking "Simulate Traffic" on a VIP shipment triggers, end to end: a reroute, a Slack alert, a customer SMS, and a new `Decision` row — visible in the activity feed within one tick.
- An SLA violation produces a sandbox PayPal refund that respects caps, idempotency, and the approval threshold.
- A second identical SLA violation does **not** produce a duplicate refund.
- With `AGENT_DRY_RUN=true`, the same flows run and log but make zero external calls.
- Decision-engine and refund-guardrail unit tests pass.

## 13. Coding standards and out of scope

Standards: TypeScript strict mode, no `any` in core logic, shared types in `/shared`,
small focused modules, meaningful errors, structured logs for every autonomous action.

Out of scope for the MVP (note as future work, do not build): real GPS hardware, a
driver mobile app, user authentication / multi-tenant, and any production-grade
payment-capture UI.

## 14. First action

Before writing code: restate your understanding of the project, list every assumption
you are making, confirm the tech stack, and outline Phase 0. Then wait for my approval.

--- PROMPT END ---

---

## Decisions & rationale (read before using)

A few opinionated choices are baked in — change them if they don't fit:

- **Deterministic decision engine, not an LLM.** For autonomous refunds and rerouting,
  a rule table is auditable, testable, and predictable. The LLM is confined to writing
  message copy. If you specifically want an LLM-driven planner, say so and the prompt
  can be rewritten — but it's the wrong default for money movement.
- **PayPal sandbox + dry-run by default.** Even with live keys, an MVP that auto-refunds
  real money is risky. Sandbox and a dry-run flag let you demo safely; flipping to live
  is one env var plus a deliberate decision.
- **Simulated fleet, real integrations.** Your concept already says the fleet is
  simulated — the prompt makes that explicit so Claude doesn't try to find real GPS data.
- **Phased build with checkpoints.** Claude Code produces far better results on a project
  this size when it stops between phases. Don't remove the checkpoints.

## Placeholders to fill in before pasting

`«REFUND_AUTO_APPROVE_LIMIT»`, `«SLACK_CHANNEL»`, `«TWILIO_FROM_NUMBER»` — and decide
your refund policy percentages and SLA definitions, then state them in §7 instead of
leaving the engine to guess.
