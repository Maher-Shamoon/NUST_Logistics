import { APIProvider, Map, AdvancedMarker, Pin } from "@vis.gl/react-google-maps";
import type { VehicleDTO } from "@logistics/shared";
import { Polyline } from "./Polyline.js";

interface FleetMapProps {
  vehicles: VehicleDTO[];
}

const SF_CENTER = { lat: 37.66, lng: -122.2 };
const BROWSER_KEY = import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY;
// A vector mapId is required for AdvancedMarker; placeholder works for default vector map.
const MAP_ID = "logistics-ops-map";

export function FleetMap({ vehicles }: FleetMapProps): JSX.Element {
  if (!BROWSER_KEY) {
    return (
      <div className="rounded-lg bg-ops-panel p-4 text-sm text-slate-300">
        <p className="font-medium mb-1">Map disabled</p>
        <p className="text-slate-400">
          Set <code>VITE_GOOGLE_MAPS_BROWSER_KEY</code> in <code>.env</code> to enable the
          live map. Simulation still runs — vehicle ticks are visible in the activity
          feed.
        </p>
        <ul className="mt-3 space-y-1">
          {vehicles.map((v) => (
            <li key={v.id} className="text-xs">
              <span className="text-ops-accent">{v.label}</span> · {v.status} ·{" "}
              {v.currentLat.toFixed(4)}, {v.currentLng.toFixed(4)} · progress{" "}
              {(v.routeProgress * 100).toFixed(0)}%
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <APIProvider apiKey={BROWSER_KEY}>
      <div className="h-[480px] rounded-lg overflow-hidden">
        <Map
          mapId={MAP_ID}
          defaultCenter={SF_CENTER}
          defaultZoom={10}
          gestureHandling="greedy"
          disableDefaultUI={false}
        >
          {vehicles
            .filter((v) => v.routePolyline)
            .map((v) => (
              <Polyline key={`route-${v.id}`} encodedPath={v.routePolyline!} />
            ))}
          {vehicles.map((v) => (
            <AdvancedMarker
              key={v.id}
              position={{ lat: v.currentLat, lng: v.currentLng }}
              title={`${v.label} · ${v.status} · ${v.speedKph.toFixed(0)} kph`}
            >
              <Pin
                background={v.status === "stopped" ? "#ef4444" : "#5eead4"}
                borderColor="#0b1020"
                glyphColor="#0b1020"
              />
            </AdvancedMarker>
          ))}
        </Map>
      </div>
    </APIProvider>
  );
}
