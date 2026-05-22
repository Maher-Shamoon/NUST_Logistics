import { WebClient } from "@slack/web-api";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { withRetry } from "../lib/retry.js";

let client: WebClient | null = null;

function getClient(): WebClient | null {
  if (!env.SLACK_BOT_TOKEN) return null;
  if (!client) client = new WebClient(env.SLACK_BOT_TOKEN);
  return client;
}

export interface SlackPostResult {
  ok: boolean;
  ts?: string;
  channel?: string;
  error?: string;
  skipped?: "dry-run" | "no-token";
}

/**
 * Post to Slack. Honors AGENT_DRY_RUN (no call, log only). Falls back to a
 * structured "no-token" skip when SLACK_BOT_TOKEN is empty so demos work
 * without a real workspace.
 */
export async function postSlack(args: {
  text: string;
  priority: "normal" | "high";
}): Promise<SlackPostResult> {
  if (env.AGENT_DRY_RUN) {
    logger.info({ ...args }, "[slack] dry-run skip");
    return { ok: true, skipped: "dry-run" };
  }
  const c = getClient();
  if (!c) {
    logger.warn({ ...args }, "[slack] no token configured — skipping");
    return { ok: true, skipped: "no-token" };
  }
  const prefix = args.priority === "high" ? ":rotating_light: *PRIORITY* — " : "";
  try {
    const res = await withRetry(
      () =>
        c.chat.postMessage({
          channel: env.SLACK_CHANNEL,
          text: prefix + args.text,
        }),
      { retries: 3, onAttemptError: (err, attempt) =>
          logger.warn({ err, attempt }, "slack post failed; retrying"),
      },
    );
    return { ok: true, ts: res.ts ?? undefined, channel: res.channel ?? undefined };
  } catch (err) {
    logger.error({ err }, "slack post failed after retries");
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
