import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { asyncHandler, HttpError, parseBody } from "../lib/http.js";
import { VehicleStatus } from "@logistics/shared";

export const vehiclesRouter: ExpressRouter = Router();

const vehicleStatusValues = Object.values(VehicleStatus) as [string, ...string[]];

const CreateVehicle = z.object({
  label: z.string().min(1),
  status: z.enum(vehicleStatusValues).optional().default(VehicleStatus.Idle),
  currentLat: z.number(),
  currentLng: z.number(),
  speedKph: z.number().nonnegative().optional().default(0),
  routePolyline: z.string().optional(),
  routeProgress: z.number().min(0).max(1).optional().default(0),
});

const UpdateVehicle = CreateVehicle.partial();

vehiclesRouter.get(
  "/vehicles",
  asyncHandler(async (_req, res) => {
    const list = await prisma.vehicle.findMany({ orderBy: { label: "asc" } });
    res.json(list);
  }),
);

vehiclesRouter.get(
  "/vehicles/:id",
  asyncHandler(async (req, res) => {
    const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
    if (!v) throw new HttpError(404, "Vehicle not found");
    res.json(v);
  }),
);

vehiclesRouter.post(
  "/vehicles",
  asyncHandler(async (req, res) => {
    const data = parseBody(CreateVehicle, req.body);
    const created = await prisma.vehicle.create({ data });
    res.status(201).json(created);
  }),
);

vehiclesRouter.patch(
  "/vehicles/:id",
  asyncHandler(async (req, res) => {
    const data = parseBody(UpdateVehicle, req.body);
    const updated = await prisma.vehicle.update({ where: { id: req.params.id }, data });
    res.json(updated);
  }),
);

vehiclesRouter.delete(
  "/vehicles/:id",
  asyncHandler(async (req, res) => {
    await prisma.vehicle.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);
