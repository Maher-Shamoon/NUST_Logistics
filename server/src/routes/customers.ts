import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { asyncHandler, HttpError, parseBody } from "../lib/http.js";

export const customersRouter: ExpressRouter = Router();

const CreateCustomer = z.object({
  name: z.string().min(1),
  phone: z.string().min(3),
  email: z.string().email(),
  isVip: z.boolean().optional().default(false),
  paypalCaptureId: z.string().optional(),
});

const UpdateCustomer = CreateCustomer.partial();

customersRouter.get(
  "/customers",
  asyncHandler(async (_req, res) => {
    const list = await prisma.customer.findMany({ orderBy: { createdAt: "asc" } });
    res.json(list);
  }),
);

customersRouter.get(
  "/customers/:id",
  asyncHandler(async (req, res) => {
    const c = await prisma.customer.findUnique({ where: { id: req.params.id } });
    if (!c) throw new HttpError(404, "Customer not found");
    res.json(c);
  }),
);

customersRouter.post(
  "/customers",
  asyncHandler(async (req, res) => {
    const data = parseBody(CreateCustomer, req.body);
    const created = await prisma.customer.create({ data });
    res.status(201).json(created);
  }),
);

customersRouter.patch(
  "/customers/:id",
  asyncHandler(async (req, res) => {
    const data = parseBody(UpdateCustomer, req.body);
    const updated = await prisma.customer.update({ where: { id: req.params.id }, data });
    res.json(updated);
  }),
);

customersRouter.delete(
  "/customers/:id",
  asyncHandler(async (req, res) => {
    await prisma.customer.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);
