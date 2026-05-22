import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { SocketEvent } from "@logistics/shared";

const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "http://localhost:4000";

export interface HelloPayload {
  serverTime: string;
  dryRun: boolean;
}

export interface UseSocketResult {
  socket: Socket | null;
  connected: boolean;
  hello: HelloPayload | null;
}

export function useSocket(): UseSocketResult {
  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [hello, setHello] = useState<HelloPayload | null>(null);

  useEffect(() => {
    const socket = io(SERVER_URL, { transports: ["websocket", "polling"] });
    socketRef.current = socket;

    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    socket.on(SocketEvent.Hello, (payload: HelloPayload) => setHello(payload));

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  return { socket: socketRef.current, connected, hello };
}
