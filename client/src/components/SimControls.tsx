import { useState } from "react";
import type { ShipmentRow } from "../hooks/useShipments.js";

const SERVER = import.meta.env.VITE_SERVER_URL ?? "http://localhost:4000";

interface SimControlsProps {
  shipments: ShipmentRow[];
  selectedId: string | null;
  onSelect(id: string): void;
}

type IncidentType = "traffic" | "delay" | "lost";

export function SimControls({
  shipments,
  selectedId,
  onSelect,
}: SimControlsProps): JSX.Element {
  const [busy, setBusy] = useState<IncidentType | null>(null);
  const [lastResult, setLastResult] = useState<string | null>(null);

  const enroute = shipments.filter((s) => s.status === "enroute");
  const target = selectedId ?? enroute[0]?.id ?? "";

  async function inject(type: IncidentType): Promise<void> {
    if (!target) return;
    setBusy(type);
    setLastResult(null);
    try {
      const severity = type === "traffic" ? 0.7 : type === "delay" ? 1 : 1;
      const res = await fetch(`${SERVER}/incidents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shipmentId: target, type, severity }),
      });
      const body = await res.json().catch(() => ({}));
      setLastResult(
        res.ok
          ? `${type} injected on …${target.slice(-6)}`
          : `error: ${body.error ?? res.statusText}`,
      );
    } catch (err) {
      setLastResult(`error: ${(err as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="bg-ops-panel rounded-lg p-4">
      <h2 className="text-lg font-medium mb-3">Simulation controls</h2>
      <label className="block text-xs text-slate-400 mb-1">Target shipment</label>
      <select
        value={target}
        onChange={(e) => onSelect(e.target.value)}
        className="w-full bg-slate-900 text-slate-100 text-sm rounded px-2 py-1 mb-3 border border-slate-700"
      >
        {enroute.length === 0 && <option value="">(no enroute shipments)</option>}
        {enroute.map((s) => (
          <option key={s.id} value={s.id}>
            …{s.id.slice(-6)} · {s.customer.name}
            {s.customer.isVip ? " (VIP)" : ""}
          </option>
        ))}
      </select>

      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={busy !== null || !target}
          onClick={() => inject("traffic")}
          className="text-xs px-2 py-1.5 rounded bg-amber-500/15 text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
        >
          {busy === "traffic" ? "…" : "Traffic"}
        </button>
        <button
          type="button"
          disabled={busy !== null || !target}
          onClick={() => inject("delay")}
          className="text-xs px-2 py-1.5 rounded bg-orange-500/15 text-orange-200 hover:bg-orange-500/30 disabled:opacity-50"
        >
          {busy === "delay" ? "…" : "Delay"}
        </button>
        <button
          type="button"
          disabled={busy !== null || !target}
          onClick={() => inject("lost")}
          className="text-xs px-2 py-1.5 rounded bg-red-500/15 text-red-200 hover:bg-red-500/30 disabled:opacity-50"
        >
          {busy === "lost" ? "…" : "Lost"}
        </button>
      </div>

      {lastResult && (
        <p className="mt-3 text-xs text-slate-400 break-words">{lastResult}</p>
      )}
    </div>
  );
}
