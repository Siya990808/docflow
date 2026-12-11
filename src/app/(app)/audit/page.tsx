import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { actionLabel, describeDetails, type Actor, type AuditEntry } from "@/components/audit";
import { dateTime } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/roles";

export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  await requireRole(["admin"]);
  const sp = await searchParams;
  const action = typeof sp.action === "string" ? sp.action : "";
  const supabase = await createClient();

  let q = supabase.from("audit_log").select("*").order("created_at", { ascending: false }).limit(300);
  if (action) q = q.eq("action", action);
  const [{ data }, { data: people }, { data: docs }] = await Promise.all([
    q,
    supabase.from("profiles").select("id, full_name, email, role"),
    supabase.from("documents").select("id, invoice_number"),
  ]);
  const actors = new Map(((people ?? []) as Actor[]).map((p) => [p.id, p]));
  const numbers = new Map((docs ?? []).map((d) => [d.id, d.invoice_number]));
  const entries = (data ?? []) as AuditEntry[];

  const actions = ["uploaded", "fields_edited", "submitted", "resubmitted", "approved", "final_approval", "rejected", "draft_deleted", "role_changed", "user_created"];

  return (
    <>
      <PageHeader title="Audit trail" subtitle="Who did what, when, and their comment (latest 300 entries)" />
      <form className="mb-4 flex items-end gap-2" method="get">
        <div>
          <label className="label" htmlFor="action">Action</label>
          <select id="action" name="action" defaultValue={action} className="input">
            <option value="">All actions</option>
            {actions.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
          </select>
        </div>
        <button className="btn-secondary">Filter</button>
      </form>
      <div className="card overflow-x-auto p-0">
        <table className="data-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>Action</th>
              <th>Document</th>
              <th>Status change</th>
              <th>Comment / details</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              const actor = e.actor_id ? actors.get(e.actor_id) : undefined;
              return (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">{dateTime(e.created_at)}</td>
                  <td>
                    {actor ? (actor.full_name || actor.email) : "system"}
                    {actor && <div className="text-xs text-gray-500">{ROLE_LABEL[actor.role]}</div>}
                  </td>
                  <td>{actionLabel(e.action)}{e.stage ? ` · stage ${e.stage}` : ""}</td>
                  <td>
                    {e.document_id ? (
                      <Link className="text-brand-600 hover:underline" href={`/documents/${e.document_id}`}>
                        {numbers.get(e.document_id) ?? "(no number)"}
                      </Link>
                    ) : "—"}
                  </td>
                  <td className="whitespace-nowrap">{e.from_status || e.to_status ? `${e.from_status ?? "—"} → ${e.to_status ?? "—"}` : "—"}</td>
                  <td className="max-w-sm">
                    {e.comment && <div className="italic">“{e.comment}”</div>}
                    <div className="text-xs text-gray-600">{describeDetails(e)}</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
