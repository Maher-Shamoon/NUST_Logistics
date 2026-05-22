import { useEffect, useState } from "react";
import type { Socket } from "socket.io-client";
import { SocketEvent, type VehicleDTO } from "@logistics/shared";

export function useVehicles(socket: Socket | null): VehicleDTO[] {
  const [vehicles, setVehicles] = useState<VehicleDTO[]>([]);

  // Initial fetch via REST so the map is populated before the first tick.
  useEffect(() => {
    const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "http://localhost:4000";
    fetch(`${SERVER_URL}/vehicles`)
      .then((r) => r.json() as Promise<VehicleDTO[]>)
      .then(setVehicles)
      .catch(() => {
        /* server may not be up yet; tick will populate */
      });
  }, []);

  useEffect(() => {
    if (!socket) return;
    const handler = (incoming: VehicleDTO[]): void => {
      setVehicles((prev) => {
        const map = new Map(prev.map((v) => [v.id, v]));
        for (const v of incoming) map.set(v.id, v);
        return Array.from(map.values());
      });
    };
    socket.on(SocketEvent.VehicleTick, handler);
    return () => {
      socket.off(SocketEvent.VehicleTick, handler);
    };
  }, [socket]);

  return vehicles;
}
