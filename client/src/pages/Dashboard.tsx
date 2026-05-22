import { useState } from "react";
import { useSocket } from "../hooks/useSocket.js";
import { useVehicles } from "../hooks/useVehicles.js";
import { useDecisions } from "../hooks/useDecisions.js";
import { useShipments } from "../hooks/useShipments.js";
import { FleetMap } from "../components/FleetMap.js";
import { ActivityFeed } from "../components/ActivityFeed.js";
import { ShipmentIntelPanel } from "../components/ShipmentIntelPanel.js";
import { SimControls } from "../components/SimControls.js";
import { ApprovalQueue } from "../components/ApprovalQueue.js";

export function Dashboard(): JSX.Element {
  const { socket, connected, hello } = useSocket();
  const vehicles = useVehicles(socket);
  const decisions = useDecisions(socket);
  const shipments = useShipments(socket);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  return (
    <div className="min-h-screen p-5 space-y-4">
      <header className="flex items-baseline gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">AI Logistics OS</h1>
        <span className="text-slate-400 text-sm">operator dashboard</span>
        <div className="ml-auto flex items-center gap-4 text-xs">
          <span className="flex items-center gap-2">
            <span
              className={
                "inline-block h-2.5 w-2.5 rounded-full " +
                (connected ? "bg-emerald-400" : "bg-red-500")
              }
            />
            {connected ? "connected" : "disconnected"}
          </span>
          {hello && (
            <span
              className={
                "px-2 py-0.5 rounded " +
                (hello.dryRun
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-amber-500/15 text-amber-300")
              }
            >
              dry-run {hello.dryRun ? "ON" : "OFF"}
            </span>
          )}
        </div>
      </header>

      <div className="grid grid-cols-12 gap-4">
        <section className="col-span-12 lg:col-span-8">
          <FleetMap vehicles={vehicles} />
        </section>
        <aside className="col-span-12 lg:col-span-4">
          <ActivityFeed decisions={decisions} />
        </aside>

        <aside className="col-span-12 md:col-span-4">
          <ShipmentIntelPanel
            shipments={shipments}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
        </aside>
        <aside className="col-span-12 md:col-span-4">
          <SimControls
            shipments={shipments}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
        </aside>
        <aside className="col-span-12 md:col-span-4">
          <ApprovalQueue />
        </aside>
      </div>
    </div>
  );
}
