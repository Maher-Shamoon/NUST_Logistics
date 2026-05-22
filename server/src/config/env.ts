import { config as loadEnv } from "dotenv";
import { z } from "zod";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(__dirname, "../../../.env") });

const boolString = z
  .string()
  .transform((v) => v.toLowerCase() === "true")
  .pipe(z.boolean());

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),

  DATABASE_URL: z.string().min(1).default("file:./dev.db"),

  AGENT_DRY_RUN: boolString.default("true"),
  MONITOR_TICK_MS: z.coerce.number().int().positive().default(5000),

  REFUND_AUTO_APPROVE_LIMIT_USD: z.coerce.number().nonnegative().default(25),
  REFUND_MAX_PER_SHIPMENT_USD: z.coerce.number().nonnegative().default(200),
  REFUND_DAILY_CIRCUIT_BREAKER: z.coerce.number().int().nonnegative().default(20),

  GOOGLE_MAPS_SERVER_KEY: z.string().optional().default(""),

  SLACK_BOT_TOKEN: z.string().optional().default(""),
  SLACK_CHANNEL: z.string().default("#logistics-ops"),

  TWILIO_ACCOUNT_SID: z.string().optional().default(""),
  TWILIO_AUTH_TOKEN: z.string().optional().default(""),
  TWILIO_FROM_NUMBER: z.string().optional().default(""),

  PAYPAL_ENV: z.enum(["sandbox", "live"]).default("sandbox"),
  PAYPAL_CLIENT_ID: z.string().optional().default(""),
  PAYPAL_CLIENT_SECRET: z.string().optional().default(""),

  ANTHROPIC_API_KEY: z.string().optional().default(""),
  ANTHROPIC_MODEL: z.string().default("claude-haiku-4-5-20251001"),
});

export type Env = z.infer<typeof EnvSchema>;

function loadAndValidateEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // eslint-disable-next-line no-console
    console.error("Invalid environment configuration:");
    for (const issue of parsed.error.issues) {
      // eslint-disable-next-line no-console
      console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
    }
    process.exit(1);
  }
  return parsed.data;
}

export const env: Env = loadAndValidateEnv();

if (env.PAYPAL_ENV === "live") {
  // Loud warning — autonomous money movement on live.
  // eslint-disable-next-line no-console
  console.warn(
    "\n" +
      "================================================================\n" +
      " WARNING: PAYPAL_ENV=live — real money operations are enabled.\n" +
      " Refund guardrails (caps, idempotency, circuit breaker) are\n" +
      " your last line of defense. Confirm AGENT_DRY_RUN setting.\n" +
      "================================================================\n",
  );
}
