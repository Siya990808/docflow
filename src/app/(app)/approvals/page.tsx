import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STAGE_LABEL, stagesFor } from "@/lib/roles";
import { Alert, PageHeader } from "@/components/ui";
import { DocTable } from "@/components/doc-table";
import type { DocumentRow } from "@/lib/format";

export default async function ApprovalsPage() {
  const profile = await requireRole(["admin", "reviewer", "manager", "finance"]);
  const stages = stagesFor(profile.role);
  const supabase = await createClient();

  const [{ data: docs }, { data: mine }] = await Promise.all([
    supabase
      .from("documents")
      .select("*")
      .eq("status", "pending")
      .in("current_stage", stages)
      .order("submitted_at", { ascending: true }),
    supabase.from("approvals").select("document_id, cycle").eq("approver_id", profile.id),
  ]);

  // Hide documents this user already approved in the current cycle (separation of duties).
  const acted = new Set((mine ?? []).map((a) => `${a.document_id}:${a.cycle}`));
  // Hide what this user may not approve: their own uploads, and stages of a cycle they already approved.
  const rows = ((docs ?? []) as DocumentRow[]).filter(
    (d) => d.uploaded_by !== profile.id && !acted.has(`${d.id}:${d.cycle}`),
  );
  const blocked = ((docs ?? []) as DocumentRow[]).length - rows.length;

  return (
    <>
      <PageHeader
        title="Approval queue"
        subtitle={`You can act on: ${stages.map((s) => STAGE_LABEL[s]).join(", ")}`}
      />
      {blocked > 0 && (
        <div className="mb-4">
          <Alert kind="info">
            {blocked} pending document(s) are hidden because you approved an earlier stage (separation of duties).
          </Alert>
        </div>
      )}
      {stages.map((s) => (
        <section key={s} className="card mb-6 p-0">
          <h2 className="border-b border-gray-200 px-5 py-3 font-semibold">{STAGE_LABEL[s]}</h2>
          <DocTable rows={rows.filter((d) => d.current_stage === s)} empty="Nothing waiting at this stage." />
        </section>
      ))}
    </>
  );
}
