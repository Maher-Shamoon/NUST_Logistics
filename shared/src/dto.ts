import type {
  ShipmentStatus,
  VehicleStatus,
  IncidentType,
  RefundStatus,
  DecisionTrigger,
} from "./enums.js";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface CustomerDTO {
  id: string;
  name: string;
  phone: string;
  email: string;
  isVip: boolean;
}

export interface VehicleDTO {
  id: string;
  label: string;
  status: VehicleStatus;
  currentLat: number;
  currentLng: number;
  speedKph: number;
  routePolyline: string | null;
  routeProgress: number;
}

export interface ShipmentDTO {
  id: string;
  customerId: string;
  vehicleId: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  status: ShipmentStatus;
  createdAt: string;
  slaDeadline: string;
  currentEta: string | null;
  riskScore: number;
  anomalyScore: number;
  refundStatus: RefundStatus;
}

export interface IncidentDTO {
  id: string;
  shipmentId: string;
  type: IncidentType;
  severity: number;
  detectedAt: string;
  resolvedAt: string | null;
}

export interface DecisionDTO {
  id: string;
  shipmentId: string;
  createdAt: string;
  trigger: DecisionTrigger;
  ruleId: string;
  inputsSnapshot: Record<string, unknown>;
  actionsTaken: Array<{ type: string; ok: boolean; detail?: string }>;
  apiResults: Record<string, unknown>;
  dryRun: boolean;
}
