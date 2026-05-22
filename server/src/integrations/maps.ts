import polylineCodec from "@googlemaps/polyline-codec";
const { encode } = polylineCodec;
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { withRetry } from "../lib/retry.js";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RouteResult {
  polyline: string;
  durationSec: number;
  distanceMeters: number;
  isReal: boolean;
}

function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (d: number): number => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function fallbackRoute(origin: LatLng, destination: LatLng): RouteResult {
  const points: Array<[number, number]> = [];
  const steps = 30;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    points.push([
      origin.lat + (destination.lat - origin.lat) * t,
      origin.lng + (destination.lng - origin.lng) * t,
    ]);
  }
  const distanceMeters = haversineMeters(origin, destination);
  const durationSec = Math.round((distanceMeters / 1000 / 40) * 3600);
  return {
    polyline: encode(points, 5),
    durationSec,
    distanceMeters,
    isReal: false,
  };
}

interface RoutesResponse {
  routes?: Array<{
    duration?: string;
    distanceMeters?: number;
    polyline?: { encodedPolyline?: string };
  }>;
  error?: { message?: string; status?: string };
}

/**
 * Fetch a driving route via Google's Routes API (v2). The legacy Directions API
 * is disabled by default on new GCP projects since 2024; Routes API is the
 * supported replacement. Falls back to a straight-line polyline when the key
 * is missing or the call fails after retries.
 */
export async function getRoute(origin: LatLng, destination: LatLng): Promise<RouteResult> {
  if (!env.GOOGLE_MAPS_SERVER_KEY) {
    logger.warn(
      { origin, destination },
      "GOOGLE_MAPS_SERVER_KEY missing — using straight-line fallback route",
    );
    return fallbackRoute(origin, destination);
  }

  try {
    return await withRetry(
      async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(
            "https://routes.googleapis.com/directions/v2:computeRoutes",
            {
              method: "POST",
              signal: controller.signal,
              headers: {
                "Content-Type": "application/json",
                "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY,
                "X-Goog-FieldMask":
                  "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline",
              },
              body: JSON.stringify({
                origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
                destination: {
                  location: { latLng: { latitude: destination.lat, longitude: destination.lng } },
                },
                travelMode: "DRIVE",
                routingPreference: "TRAFFIC_AWARE",
                polylineEncoding: "ENCODED_POLYLINE",
              }),
            },
          );

          const data = (await res.json()) as RoutesResponse;
          if (!res.ok) {
            throw new Error(
              `Routes API ${res.status}: ${data.error?.message ?? res.statusText}`,
            );
          }
          const route = data.routes?.[0];
          if (!route?.polyline?.encodedPolyline) {
            throw new Error("Routes API returned no usable route");
          }
          const durationSec = route.duration
            ? Number.parseInt(route.duration.replace(/s$/, ""), 10)
            : 0;
          return {
            polyline: route.polyline.encodedPolyline,
            durationSec,
            distanceMeters: route.distanceMeters ?? haversineMeters(origin, destination),
            isReal: true,
          };
        } finally {
          clearTimeout(timer);
        }
      },
      {
        retries: 3,
        onAttemptError: (err, attempt) =>
          logger.warn({ err, attempt }, "routes call failed; retrying"),
      },
    );
  } catch (err) {
    logger.error({ err }, "routes call failed after retries — using fallback");
    return fallbackRoute(origin, destination);
  }
}
