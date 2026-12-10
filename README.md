# AI Logistics Operating System (MVP)

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-010101?logo=socketdotio&logoColor=white)

An agentic control tower that monitors a simulated fleet, predicts delays, reroutes
vehicles, notifies customers/ops, and processes SLA-based refunds — with real
integrations (Google Maps, Slack, Twilio, PayPal) and a **deterministic, auditable**
decision engine.

> **Status:** All build phases complete (0 → 6). System runs end-to-end in dry-run
> mode without any external credentials.

---

## What it does

A monitoring loop ticks every 5 seconds, advancing simulated vehicles along real
Google Maps polylines (with a straight-line fallback when no Maps key is configured).
On every tick, each active shipment is rescored for **risk** (0–100) and **anomaly**
(0–100). A deterministic rule table fires actions when thresholds cross:

| Rule              | Condition                       | Action                                                   |
| ----------------- | ------------------------------- | -------------------------------------------------------- |
| `vip_high_risk`   | VIP customer & risk > 70        | reroute + **priority** Slack alert + customer SMS        |
| `high_risk`       | risk > 80                       | reroute + Slack alert + customer SMS                     |
| `sla_violation`   | now > slaDeadline               | partial refund (per policy) + customer SMS + Slack alert |
| `anomaly_high`    | anomaly > 80 (suspected lost)   | Slack escalation + human approval queue (**no refund**)  |

Every rule firing writes an **append-only `Decision` row** capturing the trigger,
the input snapshot, the rule id, every action attempted, and each API result.
LLM use is confined to generating human-readable message copy — never to decide
whether to refund, reroute, or escalate.

## Architecture

```
client (React + Vite + Tailwind)  ──Socket.IO──┐
                                                │
                              shared (TS types) │
                                                ▼
                       server (Express + Socket.IO + Prisma)
                          │                                  │
                  Monitoring loop ──► Decision engine ──► Integrations
                  (risk + anomaly)    (rule table +         (Maps, Slack,
                                       guardrails)          Twilio, PayPal)
                                                │
                                  SQLite / Postgres (audit log)
```

## Prerequisites

- **Node.js 20 LTS**
- **pnpm 11+** — `npm i -g pnpm`
- (Optional) Postgres if you want to swap the default SQLite. See
  `docker-compose.yml` and update `DATABASE_URL` + Prisma `provider`.

No external API credentials are required to run the system — every integration
degrades gracefully when its key is absent (logged as `skipped: "no-token"` /
`"no-credentials"` in `Decision.apiResults`).

## Quick start

```bash
# 1. Install
pnpm install

# 2. Configure environment
cp .env.example .env       # safe defaults; only fill keys you actually want to test

# 3. Apply Prisma migrations & seed the simulated fleet
pnpm db:migrate
pnpm db:seed

# 4. Start server and client (two terminals)
pnpm dev:server      # http://localhost:4000
pnpm dev:client      # http://localhost:5173
```

Open the dashboard at <http://localhost:5173>. You should see vehicles moving on
the map, the activity feed populating as rules fire, and the shipment
intelligence panel updating live.

## Verifying the definition of done

1. **Live tracking** — seeded shipments appear as moving vehicles on the map within ~5s.
2. **End-to-end VIP flow** — pick a VIP shipment in the **Simulation controls** panel,
   click **Traffic**. Within one tick you should see:
   - a new `vip_high_risk` (or `high_risk`) entry in the **Activity feed**,
   - `apiResults` for slack/twilio/maps (each either real or `skipped` depending on creds),
   - the shipment's risk score rise in the **Shipment intelligence** panel.
3. **SLA refund idempotency** — the seed includes one already-late shipment. Within
   the first tick after start it fires `sla_violation` once; subsequent ticks reuse the
   existing `Payment` row (`skipped_idempotent`) — no duplicate refund.
4. **Approval queue** — clicking **Lost** routes the case to the operator approval queue
   with **no auto-refund**, per the §7 spec.
5. **Dry-run** — with `AGENT_DRY_RUN=true` (default), all the above still happens —
   `Decision` rows are written — but **zero** external API calls are made.

## Safety — refund guardrails (`server/src/lib/refundGuardrails.ts`)

Real money is at stake, so every protection from §7 of the spec is implemented:

- **Sandbox by default** — `PAYPAL_ENV=sandbox`. Setting `live` logs a startup warning.
- **Dry-run by default** — `AGENT_DRY_RUN=true` skips every external call.
- **Idempotency** — refund key = `sla:<shipmentId>:<slaDeadlineMs>`. Payment table
  has a `UNIQUE` constraint; duplicate attempts log `skipped_idempotent`.
- **Caps** — refund percentage set by the policy in `engine/config.ts` (20% or 50%), capped at `REFUND_MAX_PER_SHIPMENT_USD`.
- **Daily circuit breaker** — `REFUND_DAILY_CIRCUIT_BREAKER` refunds/day across the system.
  When tripped, further refunds route to the approval queue (`queued_circuit_breaker`)
  and a Slack ops alert fires.
- **Approval threshold** — refunds above `REFUND_AUTO_APPROVE_LIMIT_USD` route to the
  operator approval queue instead of auto-executing.
- **Full audit** — every attempt, success, failure, and skip lives in `Decision.apiResults`.

## Environment variables

See `.env.example` for the full set. Notable ones:

| Variable                      | Default       | Purpose                                          |
| ----------------------------- | ------------- | ------------------------------------------------ |
| `AGENT_DRY_RUN`               | `true`        | When `true`, no external API calls are made      |
| `PAYPAL_ENV`                  | `sandbox`     | `sandbox` or `live` (live emits a startup warn)  |
| `REFUND_AUTO_APPROVE_LIMIT_USD` | `25`          | Refunds above this $ amount need human approval  |
| `REFUND_MAX_PER_SHIPMENT_USD` | `200`         | Hard cap per refund                              |
| `REFUND_DAILY_CIRCUIT_BREAKER` | `20`          | Daily circuit breaker                            |
| `SLACK_CHANNEL`               | `#logistics-ops` |                                              |
| `GOOGLE_MAPS_SERVER_KEY`      | _(empty)_     | Server key (no referrer restriction)             |
| `VITE_GOOGLE_MAPS_BROWSER_KEY`| _(empty)_     | Referrer-restricted browser key                  |

The server fails fast (with a clear Zod error) if the environment is malformed.

## Workspace layout

```
/server   Express + Socket.IO + Prisma. Simulation, monitoring, decision engine,
          integrations, REST + WebSocket APIs.
/client   React + Vite + Tailwind operator dashboard.
/shared   TypeScript enums + DTOs shared between server and client.
```

Key modules:

- `server/src/engine/` — `scoring.ts` (pure risk/anomaly), `rules.ts` (rule table),
  `dispatcher.ts` (action → integration), `auditor.ts` (append-only Decision writer),
  `config.ts` (weights, thresholds, refund policy).
- `server/src/monitoring/loop.ts` — the tick loop.
- `server/src/lib/refundGuardrails.ts` — every §7 protection.
- `server/src/lib/retry.ts` — `withRetry` with exponential backoff + jitter.
- `server/src/integrations/` — `maps`, `slack`, `twilio`, `paypal`, `anthropic`.
  Each degrades gracefully when its credentials are absent.

## Scripts

| Command            | Purpose                                            |
| ------------------ | -------------------------------------------------- |
| `pnpm dev:server`  | API + Socket.IO with hot reload                    |
| `pnpm dev:client`  | React dashboard (Vite)                             |
| `pnpm build`       | Build all three workspaces                         |
| `pnpm typecheck`   | TypeScript strict check across all packages        |
| `pnpm test`        | Vitest (21 tests: scoring, rules, guardrails, smoke, socket) |
| `pnpm db:migrate`  | Apply Prisma migrations                            |
| `pnpm db:seed`     | Seed 6 customers (2 VIP), 4 vehicles, 8 shipments  |
| `pnpm db:studio`   | Open Prisma Studio                                 |

## Hardening summary (Phase 6)

- **Retries**: `withRetry` (max 3, exponential backoff + jitter) wraps every external
  call. Integrations never throw upstream — they return structured skip/error results.
- **Rate limiting**: 300 req/min/IP on all public REST routes (`index.ts:27`).
- **Unit tests** (21 total):
  - `engine-scoring.test.ts` — risk + anomaly score math (6 tests)
  - `engine-rules.test.ts` — rule precedence, VIP escalation, anomaly routing (9 tests)
  - `refund-guardrails.test.ts` — idempotency, caps, circuit breaker, approval routing (5 tests)
  - `smoke.test.ts` + `socket-tick.test.ts` — boot + realtime
- **Append-only audit**: `Decision` rows are never updated or deleted (enforced by
  convention in `auditor.ts` — only `prisma.decision.create()` is exposed).

## Out of scope (deliberate)

Per §13 of the spec: real GPS hardware, driver mobile app, user auth / multi-tenancy,
production-grade payment-capture UI.

## License

Internal MVP — not for production use without further security review of the auth
and audit-log boundaries.

## Author

**Shamoon Abbas**, AI Engineer · [LinkedIn](https://www.linkedin.com/in/shamoon-abbas) · [GitHub](https://github.com/Maher-Shamoon)
