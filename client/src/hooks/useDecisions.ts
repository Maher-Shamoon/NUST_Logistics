import { useEffect, useState } from "react";
import type { Socket } from "socket.io-client";
import { SocketEvent, type DecisionDTO } from "@logistics/shared";

const MAX = 100;

export function useDecisions(socket: Socket | null): DecisionDTO[] {
  const [decisions, setDecisions] = useState<DecisionDTO[]>([]);

  useEffect(() => {
    if (!socket) return;
    const handler = (d: DecisionDTO): void => {
      setDecisions((prev) => [d, ...prev].slice(0, MAX));
    };
    socket.on(SocketEvent.DecisionMade, handler);
    return () => {
      socket.off(SocketEvent.DecisionMade, handler);
    };
  }, [socket]);

  return decisions;
}
