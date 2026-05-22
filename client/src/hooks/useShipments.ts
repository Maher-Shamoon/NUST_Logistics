import { useEffect, useState } from "react";
import type { Socket } from "socket.io-client";
import { SocketEvent, type ShipmentDTO, type CustomerDTO } from "@logistics/shared";

const SERVER = import.meta.env.VITE_SERVER_URL ?? "http://localhost:4000";

export interface ShipmentRow extends ShipmentDTO {
  customer: CustomerDTO;
}

export function useShipments(socket: Socket | null): ShipmentRow[] {
  const [rows, setRows] = useState<ShipmentRow[]>([]);

  useEffect(() => {
    fetch(`${SERVER}/shipments`)
      .then((r) => r.json() as Promise<ShipmentRow[]>)
      .then(setRows)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!socket) return;
    const handler = (updated: ShipmentDTO): void => {
      setRows((prev) =>
        prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)),
      );
    };
    socket.on(SocketEvent.ShipmentUpdated, handler);
    return () => {
      socket.off(SocketEvent.ShipmentUpdated, handler);
    };
  }, [socket]);

  return rows;
}
