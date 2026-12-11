import { dateTime } from "@/lib/format";
import { ROLE_LABEL, type Role } from "@/lib/roles";

export type AuditEntry = {
  id: number;
  document_id: string | null;
  actor_id: string | null;
  action: string;
  from_status: string | null;
  to_status: string | null;
  stage: number | null;
  comment: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

export type Actor = { id: string; full_name: string; email: string; role: Role };

const ACTION_LABEL: Record<string, string> = {
  uploaded: "Uploaded",
  fields_edited: "Edited fields",
  submitted: "Submitted for approval",
  resubmitted: "Resubmitted after rejection",
  approved: "Approved",
  final_approval: "Final approval",
  rejected: "Rejected",
  draft_deleted: "Deleted draft",
  role_changed: "Changed user role",
  user_created: "Created user",
};

const ACTION_COLOR: Record<string, string> = {
  approved: "bg-emerald-500",
  final_approval: "bg-emerald-600",
  rejected: "bg-red-500",
  submitted: "bg-amber-500",
  resubmitted: "bg-amber-500",
};

export function actionLabel(a: string) {
  return ACTION_LABEL[a] ?? a;
}

export function describeDetails(entry: AuditEntry): string | null {
  const d = entry.details;
  if (!d) return null;
  if (entry.action === "fields_edited") {
    return Object.entries(d)
      .map(([k, v]) => {
        const [from, to] = Array.isArray(v) ? v : [null, v];
        return `${k.replace(/_/g, " ")}: ${from ?? "—"} → ${to ?? "—"}`;
      })
      .join("; ");
  }
  if (d.possible_duplicates) return "Flagged: possible duplicate (same vendor and amount)";
  if (entry.action === "role_changed") return `${d.from} → ${d.to}`;
  return null;
}

export function AuditTimeline({ entries, actors }: { entries: AuditEntry[]; actors: Map<string, Actor> }) {
  if (entries.length === 0) return <p className="text-sm text-gray-500">No activity yet.</p>;
  return (
    <ol className="relative space-y-4 border-l border-gray-200 pl-5">
      {entries.map((e) => {
        const actor = e.actor_id ? actors.get(e.actor_id) : undefined;
        const details = describeDetails(e);
        return (
          <li key={e.id} className="relative">
            <span className={`absolute -left-[26px] top-1 h-3 w-3 rounded-full ring-4 ring-white ${ACTION_COLOR[e.action] ?? "bg-gray-400"}`} />
            <div className="text-sm">
              <span className="font-medium">{actionLabel(e.action)}</span>
              {e.stage ? <span className="text-gray-500"> · stage {e.stage}</span> : null}
              <span className="text-gray-500">
                {" "}by {actor ? `${actor.full_name || actor.email} (${ROLE_LABEL[actor.role]})` : "system"}
              </span>
            </div>
            <div className="text-xs text-gray-500">{dateTime(e.created_at)}</div>
            {e.comment && <div className="mt-1 rounded bg-gray-50 px-2 py-1 text-sm italic text-gray-700">“{e.comment}”</div>}
            {details && <div className="mt-1 text-xs text-gray-600">{details}</div>}
          </li>
        );
      })}
    </ol>
  );
}
