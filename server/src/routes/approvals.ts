import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { asyncHandler, HttpError, parseBody } from "../lib/http.js";
import { ApprovalCategory, ApprovalStatus, RefundStatus } from "@logistics/shared";
import { executeRefund } from "../lib/refundGuardrails.js";

export const approvalsRouter: ExpressRouter = Router();

const Resolve = z.object({
  operator: z.string().min(1).optional().default("operator"),
});

approvalsRouter.get(
  "/approvals",
  asyncHandler(async (req, res) => {
    const status = (req.query.status as string | undefined) ?? ApprovalStatus.Pending;
    const list = await prisma.approval.findMany({
      where: { status },
      include: { shipment: { include: { customer: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(list);
  }),
);

approvalsRouter.post(
  "/approvals/:id/approve",
  asyncHandler(async (req, res) => {
    const { operator } = parseBody(Resolve, req.body ?? {});
    const approval = await prisma.approval.findUnique({ where: { id: req.params.id } });
    if (!approval) throw new HttpError(404, "Approval not found");
    if (approval.status !== ApprovalStatus.Pending) {
      throw new HttpError(409, `Approval is already ${approval.status}`);
    }

    if (approval.category === ApprovalCategory.Refund) {
      if (!approval.idempotencyKey || approval.amountUsd == null) {
        throw new HttpError(500, "Refund approval missing key or amount");
      }
      const shipment = await prisma.shipment.findUnique({
        where: { id: approval.shipmentId },
        select: { paypalCaptureId: true },
      });
      const result = await executeRefund({
        shipmentId: approval.shipmentId,
        amountUsd: approval.amountUsd,
        reason: approval.reason,
        idempotencyKey: approval.idempotencyKey,
        captureId: shipment?.paypalCaptureId ?? null,
        wasCapped: false,
      });
      await prisma.approval.update({
        where: { id: approval.id },
        data: {
          status: ApprovalStatus.Executed,
          resolvedAt: new Date(),
          resolvedBy: operator,
        },
      });
      res.json({ approval, refund: result });
      return;
    }

    // lost_package — no auto refund; operator can decide off-system. Just mark approved.
    const updated = await prisma.approval.update({
      where: { id: approval.id },
      data: {
        status: ApprovalStatus.Approved,
        resolvedAt: new Date(),
        resolvedBy: operator,
      },
    });
    res.json({ approval: updated });
  }),
);

approvalsRouter.post(
  "/approvals/:id/reject",
  asyncHandler(async (req, res) => {
    const { operator } = parseBody(Resolve, req.body ?? {});
    const approval = await prisma.approval.findUnique({ where: { id: req.params.id } });
    if (!approval) throw new HttpError(404, "Approval not found");
    if (approval.status !== ApprovalStatus.Pending) {
      throw new HttpError(409, `Approval is already ${approval.status}`);
    }
    const updated = await prisma.approval.update({
      where: { id: approval.id },
      data: {
        status: ApprovalStatus.Rejected,
        resolvedAt: new Date(),
        resolvedBy: operator,
      },
    });
    if (approval.category === ApprovalCategory.Refund) {
      await prisma.shipment.update({
        where: { id: approval.shipmentId },
        data: { refundStatus: RefundStatus.Skipped },
      });
    }
    res.json(updated);
  }),
);
