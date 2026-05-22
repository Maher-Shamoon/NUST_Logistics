import polylineCodec from "@googlemaps/polyline-codec";
const { decode } = polylineCodec;
import { prisma } from "../db/client.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { getIO } from "../realtime/io.js";
import { getRoute } from "../integrations/maps.js";
import { SocketEvent, VehicleStatus, ShipmentStatus, type VehicleDTO } from "@logistics/shared";

interface VehicleRouteCache {
  vehicleId: string;
  points: Array<[number, number]>; // [lat, lng]
  durationSec: number;
  /** Default kph derived from durationSec/distance — used for ETA recomputation. */
  baseSpeedKph: number;
  /** Multiplier set by incidents (1.0 = normal, 0.3 = traffic-slowed, 0 = stopped). */
  speedMultiplier: number;
}

const cache = new Map<string, VehicleRouteCache>();

function vehicleToDTO(v: {
  id: string;
  label: string;
  status: string;
  currentLat: number;
  currentLng: number;
  speedKph: number;
  routePolyline: string | null;
  routeProgress: number;
}): VehicleDTO {
  return {
    id: v.id,
    label: v.label,
    status: v.status as VehicleDTO["status"],
    currentLat: v.currentLat,
    currentLng: v.currentLng,
    speedKph: v.speedKph,
    routePolyline: v.routePolyline,
    routeProgress: v.routeProgress,
  };
}

/**
 * On boot: for every shipment in `enroute` status, ensure its vehicle has a route
 * polyline. We fetch (or fallback to straight-line) and store on the vehicle row
 * for the frontend map to render.
 */
export async function bootstrapRoutes(): Promise<void> {
  const enroute = await prisma.shipment.findMany({
    where: { status: ShipmentStatus.Enroute },
    include: { vehicle: true },
  });

  for (const s of enroute) {
    if (cache.has(s.vehicleId)) continue;
    const route = await getRoute(
      { lat: s.originLat, lng: s.originLng },
      { lat: s.destLat, lng: s.destLng },
    );
    const points = decode(route.polyline, 5) as Array<[number, number]>;
    if (points.length < 2) continue;
    const baseSpeedKph = Math.max(5, (route.distanceMeters / 1000) / (route.durationSec / 3600));
    cache.set(s.vehicleId, {
      vehicleId: s.vehicleId,
      points,
      durationSec: route.durationSec,
      baseSpeedKph,
      speedMultiplier: 1,
    });
    const [startLat, startLng] = points[0]!;
    await prisma.vehicle.update({
      where: { id: s.vehicleId },
      data: {
        status: VehicleStatus.Enroute,
        routePolyline: route.polyline,
        routeProgress: 0,
        currentLat: startLat,
        currentLng: startLng,
        speedKph: baseSpeedKph,
      },
    });
    logger.info(
      { vehicleId: s.vehicleId, isRealRoute: route.isReal, distanceKm: (route.distanceMeters / 1000).toFixed(1) },
      "route assigned",
    );
  }
}

/** Public hook the future incident system will call to slow/stop a vehicle. */
export function setSpeedMultiplier(vehicleId: string, mult: number): void {
  const c = cache.get(vehicleId);
  if (c) c.speedMultiplier = Math.max(0, mult);
}

function interpolate(
  points: Array<[number, number]>,
  progress: number,
): { lat: number; lng: number } {
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped === 1) {
    const [lat, lng] = points[points.length - 1]!;
    return { lat, lng };
  }
  const idx = clamped * (points.length - 1);
  const i = Math.floor(idx);
  const frac = idx - i;
  const a = points[i]!;
  const b = points[i + 1] ?? a;
  return {
    lat: a[0] + (b[0] - a[0]) * frac,
    lng: a[1] + (b[1] - a[1]) * frac,
  };
}

async function tick(): Promise<void> {
  if (cache.size === 0) return;
  const tickSec = env.MONITOR_TICK_MS / 1000;
  const updated: VehicleDTO[] = [];

  for (const c of cache.values()) {
    // Advance route progress in time-units (durationSec spans 0..1).
    const v = await prisma.vehicle.findUnique({ where: { id: c.vehicleId } });
    if (!v) continue;
    const advance = (tickSec * c.speedMultiplier) / c.durationSec;
    const nextProgress = Math.min(1, v.routeProgress + advance);
    const pos = interpolate(c.points, nextProgress);
    const speed = c.baseSpeedKph * c.speedMultiplier;
    const status =
      c.speedMultiplier === 0
        ? VehicleStatus.Stopped
        : nextProgress >= 1
          ? VehicleStatus.Idle
          : VehicleStatus.Enroute;

    const next = await prisma.vehicle.update({
      where: { id: c.vehicleId },
      data: {
        currentLat: pos.lat,
        currentLng: pos.lng,
        routeProgress: nextProgress,
        speedKph: speed,
        status,
      },
    });
    updated.push(vehicleToDTO(next));
  }

  if (updated.length) {
    getIO().emit(SocketEvent.VehicleTick, updated);
  }
}

let timer: NodeJS.Timeout | null = null;

export function startSimulation(): void {
  if (timer) return;
  timer = setInterval(() => {
    tick().catch((err) => logger.error({ err }, "simulation tick failed"));
  }, env.MONITOR_TICK_MS);
  logger.info({ tickMs: env.MONITOR_TICK_MS }, "simulation loop started");
}

export function stopSimulation(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
