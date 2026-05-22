import type { VehicleDTO, ShipmentDTO, DecisionDTO, IncidentDTO } from "./dto.js";

export const SocketEvent = {
  Hello: "hello",
  VehicleTick: "vehicle:tick",
  ShipmentUpdated: "shipment:updated",
  IncidentCreated: "incident:created",
  DecisionMade: "decision:made",
} as const;
export type SocketEvent = (typeof SocketEvent)[keyof typeof SocketEvent];

export interface ServerToClientEvents {
  [SocketEvent.Hello]: (payload: { serverTime: string; dryRun: boolean }) => void;
  [SocketEvent.VehicleTick]: (payload: VehicleDTO[]) => void;
  [SocketEvent.ShipmentUpdated]: (payload: ShipmentDTO) => void;
  [SocketEvent.IncidentCreated]: (payload: IncidentDTO) => void;
  [SocketEvent.DecisionMade]: (payload: DecisionDTO) => void;
}

export interface ClientToServerEvents {
  // (phase 2+ will add incident simulation events)
}
