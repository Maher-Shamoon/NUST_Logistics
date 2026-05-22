import Twilio from "twilio";
import type { Twilio as TwilioClient } from "twilio";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { withRetry } from "../lib/retry.js";

let client: TwilioClient | null = null;

function getClient(): TwilioClient | null {
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) return null;
  if (!client) client = Twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);
  return client;
}

export interface SmsResult {
  ok: boolean;
  sid?: string;
  error?: string;
  skipped?: "dry-run" | "no-credentials";
}

export async function sendSms(args: { to: string; body: string }): Promise<SmsResult> {
  if (env.AGENT_DRY_RUN) {
    logger.info({ to: args.to, len: args.body.length }, "[twilio] dry-run skip");
    return { ok: true, skipped: "dry-run" };
  }
  const c = getClient();
  if (!c || !env.TWILIO_FROM_NUMBER) {
    logger.warn({ to: args.to }, "[twilio] credentials/from number missing — skipping");
    return { ok: true, skipped: "no-credentials" };
  }
  try {
    const msg = await withRetry(
      () => c.messages.create({ to: args.to, from: env.TWILIO_FROM_NUMBER, body: args.body }),
      { retries: 3, onAttemptError: (err, attempt) =>
          logger.warn({ err, attempt }, "twilio send failed; retrying"),
      },
    );
    return { ok: true, sid: msg.sid };
  } catch (err) {
    logger.error({ err }, "twilio send failed after retries");
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
