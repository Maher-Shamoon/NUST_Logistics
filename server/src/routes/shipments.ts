import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { asyncHandler, HttpError, parseBody } from "../lib/http.js";
import { ShipmentStatus, RefundStatus } from "@logistics/shared";

export const shipmentsRouter: ExpressRouter = Router();

const shipmentStatusValues = Object.values(ShipmentStatus) as [string, ...string[]];
const refundStatusValues = Object.values(RefundStatus) as [string, ...string[]];

const CreateShipment = z.object({
  customerId: z.string().min(1),
  vehicleId: z.string().min(1),
  originLat: z.number(),
  originLng: z.number(),
  destLat: z.number(),
  destLng: z.number(),
  status: z.enum(shipmentStatusValues).optional().default(ShipmentStatus.Created),
  slaDeadline: z.coerce.date(),
  currentEta: z.coerce.date().optional(),
});

const UpdateShipment = z
  .object({
    status: z.enum(shipmentStatusValues),
    currentEta: z.coerce.date().nullable(),
    riskScore: z.number().min(0).max(100),
    anomalyScore: z.number().min(0).max(100),
    refundStatus: z.enum(refundStatusValues),
    slaDeadline: z.coerce.date(),
  })
  .partial();

shipmentsRouter.get(
  "/shipments",
  asyncHandler(async (_req, res) => {
    const list = await prisma.shipment.findMany({
      orderBy: { createdAt: "asc" },
      include: { customer: true, vehicle: true },
    });
    res.json(list);
  }),
);

shipmentsRouter.get(
  "/shipments/:id",
  asyncHandler(async (req, res) => {
    const s = await prisma.shipment.findUnique({
      where: { id: req.params.id },
      include: { customer: true, vehicle: true, incidents: true, decisions: true, payments: true },
    });
    if (!s) throw new HttpError(404, "Shipment not found");
    res.json(s);
  }),
);

shipmentsRouter.post(
  "/shipments",
  asyncHandler(async (req, res) => {
    const data = parseBody(CreateShipment, req.body);
    const created = await prisma.shipment.create({ data });
    res.status(201).json(created);
  }),
);

shipmentsRouter.patch(
  "/shipments/:id",
  asyncHandler(async (req, res) => {
    const data = parseBody(UpdateShipment, req.body);
    const updated = await prisma.shipment.update({ where: { id: req.params.id }, data });
    res.json(updated);
  }),
);

shipmentsRouter.delete(
  "/shipments/:id",
  asyncHandler(async (req, res) => {
    await prisma.shipment.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);
