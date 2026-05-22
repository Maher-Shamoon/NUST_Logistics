/**
 * Integration smoke: connect a socket.io-client to the running server and
 * assert we receive at least one VehicleTick within ~10s.
 * Skipped if no server is running on localhost:4000.
 */
import { describe, it, expect } from "vitest";
import { io } from "socket.io-client";
import { SocketEvent } from "@logistics/shared";

const SERVER = "http://localhost:4000";

async function isUp(): Promise<boolean> {
  try {
    const r = await fetch(`${SERVER}/healthz`);
    return r.ok;
  } catch {
    return false;
  }
}

describe("phase 2 socket tick", () => {
  it("emits VehicleTick within a tick window", async () => {
    if (!(await isUp())) {
      // eslint-disable-next-line no-console
      console.warn("server not running on :4000 — skipping");
      return;
    }

    const sock = io(SERVER, { transports: ["websocket"] });
    const got = await new Promise<unknown[]>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("no tick received")), 10_000);
      sock.on(SocketEvent.VehicleTick, (payload: unknown[]) => {
        clearTimeout(timeout);
        resolve(payload);
      });
    }).finally(() => sock.close());

    expect(Array.isArray(got)).toBe(true);
    expect((got as unknown[]).length).toBeGreaterThan(0);
  }, 15_000);
});
