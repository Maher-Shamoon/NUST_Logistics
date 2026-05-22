import { prisma } from "../db/client.js";
import { getIO } from "../realtime/io.js";
import { logger } from "../lib/logger.js";
import { SocketEvent, type DecisionDTO, type DecisionTrigger } from "@logistics/shared";
import type { Action } from "./rules.js";

export interface ActionResult {
  type: string;
  ok: boolean;
  detail?: string;
}

export interface AuditPayload {
  shipmentId: string;
  trigger: DecisionTrigger;
  ruleId: string;
  inputsSnapshot: Record<string, unknown>;
  actions: Action[];
  actionResults: ActionResult[];
  apiResults: Record<string, unknown>;
  dryRun: boolean;
}

/**
 * Append-only audit write. Never UPDATE or DELETE rows in `Decision`. Emits a
 * `decision:made` socket event so the activity feed sees it within one tick.
 */
export async function recordDecision(p: AuditPayload): Promise<void> {
  const row = await prisma.decision.create({
    data: {
      shipmentId: p.shipmentId,
      trigger: p.trigger,
      ruleId: p.ruleId,
      inputsSnapshot: JSON.stringify(p.inputsSnapshot),
      actionsTaken: JSON.stringify(
        p.actions.map((a, i) => ({ ...a, result: p.actionResults[i] })),
      ),
      apiResults: JSON.stringify(p.apiResults),
      dryRun: p.dryRun,
    },
  });

  const dto: DecisionDTO = {
    id: row.id,
    shipmentId: row.shipmentId,
    createdAt: row.createdAt.toISOString(),
    trigger: row.trigger as DecisionTrigger,
    ruleId: row.ruleId,
    inputsSnapshot: p.inputsSnapshot,
    actionsTaken: p.actionResults.map((r, i) => ({
      type: p.actions[i]!.type,
      ok: r.ok,
      detail: r.detail,
    })),
    apiResults: p.apiResults,
    dryRun: row.dryRun,
  };

  try {
    getIO().emit(SocketEvent.DecisionMade, dto);
  } catch (err) {
    logger.warn({ err }, "could not emit decision:made (io not ready?)");
  }

  logger.info(
    {
      shipmentId: p.shipmentId,
      ruleId: p.ruleId,
      trigger: p.trigger,
      dryRun: p.dryRun,
      actionCount: p.actions.length,
    },
    "decision recorded",
  );
}
