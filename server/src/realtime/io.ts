import type { Server as HttpServer } from "node:http";
import { Server as IOServer } from "socket.io";
import type {
  ServerToClientEvents,
  ClientToServerEvents,
} from "@logistics/shared";
import { SocketEvent } from "@logistics/shared";
import { logger } from "../lib/logger.js";
import { env } from "../config/env.js";

export type AppIO = IOServer<ClientToServerEvents, ServerToClientEvents>;

let io: AppIO | null = null;

export function initSocketIO(httpServer: HttpServer): AppIO {
  io = new IOServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: true, credentials: true },
  });

  io.on("connection", (socket) => {
    logger.info({ socketId: socket.id }, "client connected");
    socket.emit(SocketEvent.Hello, {
      serverTime: new Date().toISOString(),
      dryRun: env.AGENT_DRY_RUN,
    });
    socket.on("disconnect", (reason) => {
      logger.info({ socketId: socket.id, reason }, "client disconnected");
    });
  });

  return io;
}

export function getIO(): AppIO {
  if (!io) throw new Error("Socket.IO not initialized");
  return io;
}
