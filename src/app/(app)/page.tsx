import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { canUpload, ROLE_LABEL, stagesFor } from "@/lib/roles";
import { Alert, Amount, PageHeader, Stat, StatusBadge, TypeBadge } from "@/components/ui";
import { dateOnly, type DocumentRow } from "@/lib/format";

export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const profile = await requireRole();
  const sp = await searchParams;
  const supabase = await createClient();

  const { data: docs } = await supabase
    .from("documents")
    .select("id, doc_type, status, current_stage, vendor, invoice_number, invoice_date, currency, total_amount, uploaded_by, created_at")
    .order("created_at", { ascending: false })
    .limit(500);
  const rows = (docs ?? []) as DocumentRow[];

  const count = (s: string) => rows.filter((d) => d.status === s).length;
  const approvedTotal = rows
    .filter((d) => d.status === "approved")
    .reduce((sum, d) => sum + Number(d.total_amount ?? 0), 0);

  const myStages = stagesFor(profile.role);
  const waiting = rows.filter((d) => d.status === "pending" && myStages.includes(d.current_stage as 1 | 2 | 3));
  const myRejected = rows.filter((d) => d.status === "rejected" && d.uploaded_by === profile.id);
  const myDrafts = rows.filter((d) => d.status === "draft" && d.uploaded_by === profile.id);
  const recent = rows.filter((d) => d.status !== "draft").slice(0, 8);

  return (
    <>
      <PageHeader
        title={`Welcome, ${profile.full_name || profile.email}`}
        subtitle={`Signed in as ${ROLE_LABEL[profile.role]}`}
        actions={canUpload(profile.role) && <Link href="/upload" className="btn-primary">Upload document</Link>}
      />
      {sp.denied && <div className="mb-6"><Alert kind="error">Your role does not have access to that page.</Alert></div>}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Pending" value={count("pending")} />
        <Stat label="Approved" value={count("approved")} />
        <Stat label="Rejected" value={count("rejected")} />
        <Stat label="Approved spend" value={<Amount value={approvedTotal} />} hint="Credit notes deducted" />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        {myStages.length > 0 && (
          <section className="card">
            <h2 className="mb-3 font-semibold">Waiting for your approval ({waiting.length})</h2>
            <DocList rows={waiting} empty="Nothing is waiting for you." />
          </section>
        )}
        {(myRejected.length > 0 || myDrafts.length > 0) && (
          <section className="card">
            <h2 className="mb-3 font-semibold">Needs your attention</h2>
            <DocList rows={[...myRejected, ...myDrafts]} empty="" />
          </section>
        )}
        <section className="card lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Recent documents</h2>
            <Link href="/documents" className="text-sm text-brand-600 hover:underline">View all</Link>
          </div>
          <DocList rows={recent} empty="No documents yet." />
        </section>
      </div>
    </>
  );
}

function DocList({ rows, empty }: { rows: DocumentRow[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-gray-500">{empty}</p>;
  return (
    <table className="data-table">
      <tbody>
        {rows.map((d) => (
          <tr key={d.id}>
            <td>
              <Link href={`/documents/${d.id}`} className="font-medium text-brand-600 hover:underline">
                {d.invoice_number || "(no number)"}
              </Link>
              <div className="text-xs text-gray-500">{d.vendor || "Unknown vendor"} · {dateOnly(d.invoice_date)}</div>
            </td>
            <td><TypeBadge type={d.doc_type} /></td>
            <td className="text-right"><Amount value={d.total_amount} currency={d.currency} /></td>
            <td className="text-right"><StatusBadge status={d.status} stage={d.current_stage} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
