import Anthropic from "@anthropic-ai/sdk";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";

/**
 * LLM is used ONLY for human-readable message copy (SMS / Slack wording).
 * Never used to decide whether to refund, reroute, or escalate (per spec §6).
 *
 * Falls back to a deterministic template when the API key is missing, the
 * call fails, or AGENT_DRY_RUN is true. The caller always receives a usable
 * string; we never throw.
 */
let client: Anthropic | null = null;
function getClient(): Anthropic | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  if (!client) client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  return client;
}

export async function generateCopy(args: {
  template: string;
  /** Short prompt describing tone (e.g. "warm but brief delay notice"). */
  intent: string;
  maxTokens?: number;
}): Promise<string> {
  if (env.AGENT_DRY_RUN) return args.template;
  const c = getClient();
  if (!c) return args.template;
  try {
    const res = await c.messages.create({
      model: env.ANTHROPIC_MODEL,
      max_tokens: args.maxTokens ?? 120,
      system:
        "You write extremely concise customer-facing copy for a logistics ops system. " +
        "No marketing, no emoji, no fluff. Reply with the message text only.",
      messages: [
        {
          role: "user",
          content: `Intent: ${args.intent}\nTemplate to refine (keep the facts):\n${args.template}`,
        },
      ],
    });
    const block = res.content[0];
    if (block && block.type === "text") return block.text.trim();
    return args.template;
  } catch (err) {
    logger.warn({ err }, "anthropic copy generation failed — using template");
    return args.template;
  }
}
