import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { asyncHandler, HttpError, parseBody } from "../lib/http.js";
import { IncidentType, SocketEvent, type IncidentDTO } from "@logistics/shared";
import { getIO } from "../realtime/io.js";
import { setSpeedMultiplier } from "../simulation/engine.js";

export const incidentsRouter: ExpressRouter = Router();

const incidentTypeValues = Object.values(IncidentType) as [string, ...string[]];

const CreateIncident = z.object({
  shipmentId: z.string().min(1),
  type: z.enum(incidentTypeValues),
  severity: z.number().min(0).max(1).optional().default(0.8),
});

const ResolveIncident = z.object({});

incidentsRouter.get(
  "/incidents",
  asyncHandler(async (_req, res) => {
    const list = await prisma.incident.findMany({ orderBy: { detectedAt: "desc" } });
    res.json(list);
  }),
);

incidentsRouter.post(
  "/incidents",
  asyncHandler(async (req, res) => {
    const data = parseBody(CreateIncident, req.body);
    const shipment = await prisma.shipment.findUnique({
      where: { id: data.shipmentId },
      include: { vehicle: true },
    });
    if (!shipment) throw new HttpError(404, "Shipment not found");

    const incident = await prisma.incident.create({ data });

    // Reflect into the simulation so risk/anomaly scoring picks it up next tick.
    if (data.type === IncidentType.Traffic) {
      setSpeedMultiplier(shipment.vehicleId, Math.max(0.2, 1 - data.severity));
    } else if (data.type === IncidentType.Delay) {
      setSpeedMultiplier(shipment.vehicleId, 0);
    } else if (data.type === IncidentType.Lost) {
      setSpeedMultiplier(shipment.vehicleId, 0);
    }

    const dto: IncidentDTO = {
      id: incident.id,
      shipmentId: incident.shipmentId,
      type: incident.type as IncidentDTO["type"],
      severity: incident.severity,
      detectedAt: incident.detectedAt.toISOString(),
      resolvedAt: incident.resolvedAt?.toISOString() ?? null,
    };
    try {
      getIO().emit(SocketEvent.IncidentCreated, dto);
    } catch {
      /* io may not be initialized in tests */
    }

    res.status(201).json(dto);
  }),
);

incidentsRouter.post(
  "/incidents/:id/resolve",
  asyncHandler(async (req, res) => {
    parseBody(ResolveIncident, req.body ?? {});
    const incident = await prisma.incident.findUnique({ where: { id: req.params.id } });
    if (!incident) throw new HttpError(404, "Incident not found");
    const updated = await prisma.incident.update({
      where: { id: incident.id },
      data: { resolvedAt: new Date() },
    });
    res.json(updated);
  }),
);
