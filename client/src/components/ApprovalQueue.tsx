import { useCallback, useEffect, useState } from "react";

const SERVER = import.meta.env.VITE_SERVER_URL ?? "http://localhost:4000";

interface ApprovalRow {
  id: string;
  shipmentId: string;
  category: "refund" | "lost_package";
  reason: string;
  amountUsd: number | null;
  status: "pending" | "approved" | "rejected" | "executed";
  createdAt: string;
  resolvedBy: string | null;
  shipment?: {
    customer?: { name: string; isVip: boolean };
  };
}

export function ApprovalQueue(): JSX.Element {
  const [items, setItems] = useState<ApprovalRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`${SERVER}/approvals?status=pending`);
      const data: ApprovalRow[] = await res.json();
      setItems(data);
    } catch {
      // ignore — server may be restarting
    }
  }, []);

  useEffect(() => {
    void reload();
    const id = setInterval(reload, 5000);
    return () => clearInterval(id);
  }, [reload]);

  async function resolve(id: string, action: "approve" | "reject"): Promise<void> {
    setBusyId(id);
    try {
      await fetch(`${SERVER}/approvals/${id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operator: "operator" }),
      });
      await reload();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="bg-ops-panel rounded-lg p-4">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-lg font-medium">Approval queue</h2>
        <span className="text-xs text-slate-500">{items.length} pending</span>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing waiting on a human.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((a) => (
            <li
              key={a.id}
              className="border border-slate-700 rounded p-2 text-xs space-y-1"
            >
              <div className="flex items-center gap-2">
                <span
                  className={
                    "px-1.5 py-0.5 rounded text-[10px] font-medium " +
                    (a.category === "refund"
                      ? "bg-blue-500/20 text-blue-300"
                      : "bg-fuchsia-500/20 text-fuchsia-300")
                  }
                >
                  {a.category}
                </span>
                {a.amountUsd != null && (
                  <span className="text-slate-200">${a.amountUsd.toFixed(2)}</span>
                )}
                <span className="text-slate-500 ml-auto">
                  {new Date(a.createdAt).toLocaleTimeString()}
                </span>
              </div>
              <div className="text-slate-400">
                ship …{a.shipmentId.slice(-6)}
                {a.shipment?.customer && (
                  <> · {a.shipment.customer.name}
                    {a.shipment.customer.isVip && (
                      <span className="ml-1 text-amber-300">VIP</span>
                    )}
                  </>
                )}
              </div>
              <div className="text-slate-300">{a.reason}</div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyId === a.id}
                  onClick={() => resolve(a.id, "approve")}
                  className="text-[11px] px-2 py-1 rounded bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busyId === a.id}
                  onClick={() => resolve(a.id, "reject")}
                  className="text-[11px] px-2 py-1 rounded bg-red-500/15 text-red-200 hover:bg-red-500/30 disabled:opacity-50"
                >
                  Reject
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
