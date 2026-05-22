export const ShipmentStatus = {
  Created: "created",
  Enroute: "enroute",
  Delivered: "delivered",
  Failed: "failed",
} as const;
export type ShipmentStatus = (typeof ShipmentStatus)[keyof typeof ShipmentStatus];

export const VehicleStatus = {
  Idle: "idle",
  Enroute: "enroute",
  Stopped: "stopped",
} as const;
export type VehicleStatus = (typeof VehicleStatus)[keyof typeof VehicleStatus];

export const IncidentType = {
  Traffic: "traffic",
  Delay: "delay",
  Lost: "lost",
} as const;
export type IncidentType = (typeof IncidentType)[keyof typeof IncidentType];

export const RefundStatus = {
  None: "none",
  Pending: "pending",
  AwaitingApproval: "awaiting_approval",
  Issued: "issued",
  Failed: "failed",
  Skipped: "skipped",
} as const;
export type RefundStatus = (typeof RefundStatus)[keyof typeof RefundStatus];

export const DecisionTrigger = {
  HighRisk: "high_risk",
  VipHighRisk: "vip_high_risk",
  SlaViolation: "sla_violation",
  AnomalyHigh: "anomaly_high",
  Manual: "manual",
} as const;
export type DecisionTrigger = (typeof DecisionTrigger)[keyof typeof DecisionTrigger];

export const PaymentKind = {
  Payment: "payment",
  Refund: "refund",
} as const;
export type PaymentKind = (typeof PaymentKind)[keyof typeof PaymentKind];

export const PaymentStatus = {
  Pending: "pending",
  Succeeded: "succeeded",
  Failed: "failed",
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const ApprovalCategory = {
  Refund: "refund",
  LostPackage: "lost_package",
} as const;
export type ApprovalCategory = (typeof ApprovalCategory)[keyof typeof ApprovalCategory];

export const ApprovalStatus = {
  Pending: "pending",
  Approved: "approved",
  Rejected: "rejected",
  Executed: "executed",
} as const;
export type ApprovalStatus = (typeof ApprovalStatus)[keyof typeof ApprovalStatus];
