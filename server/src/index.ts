import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import { createServer } from "node:http";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { initSocketIO } from "./realtime/io.js";
import { healthRouter } from "./routes/health.js";
import { customersRouter } from "./routes/customers.js";
import { vehiclesRouter } from "./routes/vehicles.js";
import { shipmentsRouter } from "./routes/shipments.js";
import { incidentsRouter } from "./routes/incidents.js";
import { approvalsRouter } from "./routes/approvals.js";
import { errorMiddleware } from "./lib/http.js";
import { bootstrapRoutes, startSimulation } from "./simulation/engine.js";
import { startMonitoring } from "./monitoring/loop.js";

const app = express();
const httpServer = createServer(app);

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(pinoHttp({ logger }));

app.use(
  rateLimit({
    windowMs: 60_000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

app.use(healthRouter);
app.use(customersRouter);
app.use(vehiclesRouter);
app.use(shipmentsRouter);
app.use(incidentsRouter);
app.use(approvalsRouter);

app.use(errorMiddleware);

initSocketIO(httpServer);

httpServer.listen(env.PORT, async () => {
  logger.info(
    {
      port: env.PORT,
      env: env.NODE_ENV,
      dryRun: env.AGENT_DRY_RUN,
      paypalEnv: env.PAYPAL_ENV,
    },
    "logistics server listening",
  );
  try {
    await bootstrapRoutes();
    startSimulation();
    startMonitoring();
  } catch (err) {
    logger.error({ err }, "simulation bootstrap failed");
  }
});
