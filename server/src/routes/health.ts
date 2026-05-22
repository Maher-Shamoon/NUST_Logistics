import { Router, type Router as ExpressRouter } from "express";
import { env } from "../config/env.js";

export const healthRouter: ExpressRouter = Router();

healthRouter.get("/healthz", (_req, res) => {
  res.json({
    ok: true,
    service: "logistics-server",
    time: new Date().toISOString(),
    dryRun: env.AGENT_DRY_RUN,
    paypalEnv: env.PAYPAL_ENV,
  });
});
