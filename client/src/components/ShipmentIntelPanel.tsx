import type { ShipmentRow } from "../hooks/useShipments.js";

interface ShipmentIntelPanelProps {
  shipments: ShipmentRow[];
  selectedId: string | null;
  onSelect(id: string): void;
}

function riskColor(r: number): string {
  if (r >= 80) return "text-red-400";
  if (r >= 50) return "text-orange-300";
  if (r >= 25) return "text-amber-300";
  return "text-emerald-300";
}

function confidence(r: number, a: number): string {
  const c = Math.max(0, 100 - Math.max(r, a));
  return `${c}%`;
}

export function ShipmentIntelPanel({
  shipments,
  selectedId,
  onSelect,
}: ShipmentIntelPanelProps): JSX.Element {
  const active = shipments
    .filter((s) => s.status === "enroute" || s.status === "created")
    .sort((a, b) => b.riskScore - a.riskScore);
  const selected =
    shipments.find((s) => s.id === selectedId) ?? active[0] ?? null;

  return (
    <div className="bg-ops-panel rounded-lg p-4">
      <h2 className="text-lg font-medium mb-3">Shipment intelligence</h2>

      <ul className="space-y-1 mb-4 max-h-44 overflow-y-auto pr-1 text-xs">
        {active.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onSelect(s.id)}
              className={
                "w-full text-left px-2 py-1 rounded flex justify-between gap-2 " +
                (selected?.id === s.id
                  ? "bg-slate-700/70 text-slate-100"
                  : "hover:bg-slate-800/40 text-slate-300")
              }
            >
              <span>
                …{s.id.slice(-6)}{" "}
                {s.customer.isVip && (
                  <span className="text-amber-300 text-[10px]">VIP</span>
                )}
              </span>
              <span className={riskColor(s.riskScore)}>risk {s.riskScore}</span>
            </button>
          </li>
        ))}
      </ul>

      {selected ? (
        <div className="text-sm space-y-2 border-t border-slate-700 pt-3">
          <div className="flex justify-between">
            <span className="text-slate-400">Customer</span>
            <span>
              {selected.customer.name}
              {selected.customer.isVip && (
                <span className="ml-2 text-amber-300 text-xs">VIP</span>
              )}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Status</span>
            <span>{selected.status}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">SLA deadline</span>
            <span className="text-slate-300">
              {new Date(selected.slaDeadline).toLocaleTimeString()}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">ETA</span>
            <span className="text-slate-300">
              {selected.currentEta
                ? new Date(selected.currentEta).toLocaleTimeString()
                : "—"}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Risk</span>
            <span className={riskColor(selected.riskScore)}>{selected.riskScore}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Anomaly</span>
            <span className={riskColor(selected.anomalyScore)}>
              {selected.anomalyScore}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Delivery confidence</span>
            <span className="text-emerald-300">
              {confidence(selected.riskScore, selected.anomalyScore)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Refund</span>
            <span>{selected.refundStatus}</span>
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-500">No active shipments.</p>
      )}
    </div>
  );
}
