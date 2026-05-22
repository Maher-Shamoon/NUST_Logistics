import type { DecisionDTO } from "@logistics/shared";

interface ActivityFeedProps {
  decisions: DecisionDTO[];
}

function badgeFor(ruleId: string): string {
  switch (ruleId) {
    case "vip_high_risk":
      return "bg-amber-500/20 text-amber-300";
    case "high_risk":
      return "bg-orange-500/20 text-orange-300";
    case "sla_violation":
      return "bg-red-500/20 text-red-300";
    case "anomaly_high":
      return "bg-fuchsia-500/20 text-fuchsia-300";
    default:
      return "bg-slate-500/20 text-slate-300";
  }
}

export function ActivityFeed({ decisions }: ActivityFeedProps): JSX.Element {
  return (
    <div className="bg-ops-panel rounded-lg p-4 h-[480px] flex flex-col">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-lg font-medium">AI activity</h2>
        <span className="text-xs text-slate-500">{decisions.length} events</span>
      </div>
      {decisions.length === 0 ? (
        <p className="text-sm text-slate-500">
          Waiting for engine decisions… (try simulating an incident)
        </p>
      ) : (
        <ul className="space-y-2 overflow-y-auto pr-1 text-xs">
          {decisions.map((d) => (
            <li key={d.id} className="border-l-2 border-slate-700 pl-2">
              <div className="flex items-center gap-2">
                <span className={"px-1.5 py-0.5 rounded text-[10px] font-medium " + badgeFor(d.ruleId)}>
                  {d.ruleId}
                </span>
                {d.dryRun && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-300">
                    dry-run
                  </span>
                )}
                <span className="text-slate-500 ml-auto text-[10px]">
                  {new Date(d.createdAt).toLocaleTimeString()}
                </span>
              </div>
              <div className="text-slate-400 mt-1">
                ship <span className="text-slate-200">…{d.shipmentId.slice(-6)}</span>
                {" · "}
                actions: {d.actionsTaken.map((a) => a.type).join(", ")}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
