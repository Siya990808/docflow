import { notFound } from "next/navigation";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Alert, Amount, PageHeader, StatusBadge, TypeBadge } from "@/components/ui";
import { dateOnly, dateTime, DOC_TYPE_LABEL, type DocumentRow } from "@/lib/format";
import { ReviewForm } from "./review-form";
import { ApprovalPanel } from "./approval-panel";
import { AuditTimeline, type Actor, type AuditEntry } from "@/components/audit";
import { canApproveStage, STAGE_LABEL } from "@/lib/roles";

export default async function DocumentPage({ params, searchParams }: PageProps<"/documents/[id]">) {
  const profile = await requireRole();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const { data } = await supabase.from("documents").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const doc = data as DocumentRow;

  const [{ data: uploader }, { data: signed }, { data: audit }, { data: approvals }, { data: people }] = await Promise.all([
    supabase.from("profiles").select("full_name, email").eq("id", doc.uploaded_by).single(),
    supabase.storage.from("documents").createSignedUrl((data as { file_path: string }).file_path, 60 * 10),
    supabase.from("audit_log").select("*").eq("document_id", id).order("created_at", { ascending: true }),
    supabase.from("approvals").select("stage, approver_id, decision, comment, created_at").eq("document_id", id).eq("cycle", doc.cycle),
    supabase.from("profiles").select("id, full_name, email, role"),
  ]);
  const actors = new Map(((people ?? []) as Actor[]).map((p) => [p.id, p]));

  const isOwner = doc.uploaded_by === profile.id;
  const editable = isOwner && (doc.status === "draft" || doc.status === "rejected");
  const warning = typeof sp.warning === "string" ? sp.warning : null;

  const cycleApprovals = (approvals ?? []) as { stage: number; approver_id: string; decision: string; created_at: string }[];
  const alreadyActed = cycleApprovals.some((a) => a.approver_id === profile.id);
  const justSubmitted = sp.submitted === "1" && doc.status === "pending";
  // Separation of duties: nobody approves their own upload, and nobody approves two stages.
  const roleFits = doc.status === "pending" && canApproveStage(profile.role, doc.current_stage);
  const canAct = roleFits && !alreadyActed && !isOwner;
  const blockedBySoD = roleFits && (alreadyActed || isOwner);

  return (
    <>
      <PageHeader
        title={`${DOC_TYPE_LABEL[doc.doc_type]} ${doc.invoice_number ?? "(no number yet)"}`}
        subtitle={`${doc.vendor ?? "Unknown vendor"} · uploaded by ${uploader?.full_name || uploader?.email || "unknown"} on ${dateTime(doc.created_at)}`}
        actions={
          <>
            <TypeBadge type={doc.doc_type} />
            <StatusBadge status={doc.status} stage={doc.current_stage} />
          </>
        }
      />

      <div className="mb-4 space-y-2">
        {sp.done === "approved" && <Alert kind="success">Approved. The next approver has been notified.</Alert>}
        {sp.done === "final" && <Alert kind="success">Fully approved. The uploader has been notified.</Alert>}
        {sp.done === "rejected" && <Alert kind="success">Rejected. The uploader has been notified with your reason.</Alert>}
        {justSubmitted &&<Alert kind="success">Submitted for approval. The stage 1 approvers have been notified.</Alert>}
        {warning && <Alert kind="warning">{warning}</Alert>}
        {doc.possible_duplicate && (
          <Alert kind="warning">
            Possible duplicate: another document has the same vendor and amount. Check before approving.
          </Alert>
        )}
      </div>

      <StageTracker doc={doc} approvals={cycleApprovals} actors={actors} />

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-2">
          {canAct && (
            <ApprovalPanel docId={doc.id} stageLabel={STAGE_LABEL[doc.current_stage]} isFinal={doc.current_stage === 3} />
          )}
          {blockedBySoD && (
            <Alert kind="info">
              Separation of duties:{" "}
              {isOwner ? "you uploaded this document" : "you already approved an earlier stage of this document"}, so
              someone else must approve {STAGE_LABEL[doc.current_stage]}.
            </Alert>
          )}
          {editable ? (
            <ReviewForm doc={doc} />
          ) : (
            <section className="card">
              <h2 className="mb-3 font-semibold">Details</h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <Dt label="Vendor">{doc.vendor ?? "—"}</Dt>
                <Dt label="Number">{doc.invoice_number ?? "—"}</Dt>
                <Dt label="Date">{dateOnly(doc.invoice_date)}</Dt>
                <Dt label="Currency">{doc.currency}</Dt>
                <Dt label="Total incl. VAT"><Amount value={doc.total_amount} currency={doc.currency} /></Dt>
                <Dt label="VAT"><Amount value={doc.vat_amount} currency={doc.currency} /></Dt>
                <Dt label="Net (excl. VAT)">
                  <Amount
                    value={doc.total_amount !== null && doc.vat_amount !== null ? Number(doc.total_amount) - Number(doc.vat_amount) : null}
                    currency={doc.currency}
                  />
                </Dt>
                <Dt label="Submitted">{dateTime(doc.submitted_at)}</Dt>
              </dl>
              {doc.status === "draft" && !isOwner && (
                <p className="mt-4 text-sm text-gray-500">This draft has not been submitted by its uploader yet.</p>
              )}
              {doc.status === "rejected" && doc.rejection_reason && (
                <div className="mt-4"><Alert kind="error"><strong>Rejected:</strong> {doc.rejection_reason}</Alert></div>
              )}
            </section>
          )}
          <section className="card">
            <h2 className="mb-4 font-semibold">Audit trail</h2>
            <AuditTimeline entries={(audit ?? []) as AuditEntry[]} actors={actors} />
          </section>
        </div>

        <section className="card lg:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Original file</h2>
            {signed?.signedUrl && (
              <a href={signed.signedUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-brand-600 hover:underline">
                Open in new tab
              </a>
            )}
          </div>
          <p className="mb-3 text-xs text-gray-500">{doc.file_name} · {(doc.file_size / 1024).toFixed(0)} KB</p>
          {signed?.signedUrl ? (
            doc.file_mime === "application/pdf" ? (
              <iframe src={signed.signedUrl} title="Document preview" className="h-[720px] w-full rounded border" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={signed.signedUrl} alt="Document preview" className="max-h-[720px] w-full rounded border object-contain" />
            )
          ) : (
            <p className="text-sm text-gray-500">Preview unavailable.</p>
          )}
        </section>
      </div>

      <div className="mt-6">
        <Link href="/documents" className="text-sm text-brand-600 hover:underline">← All documents</Link>
      </div>
    </>
  );
}

function StageTracker({
  doc,
  approvals,
  actors,
}: {
  doc: DocumentRow;
  approvals: { stage: number; approver_id: string; decision: string; created_at: string }[];
  actors: Map<string, Actor>;
}) {
  if (doc.status === "draft") return null;
  return (
    <ol className="mb-6 grid gap-3 sm:grid-cols-3">
      {([1, 2, 3] as const).map((stage) => {
        const a = approvals.find((x) => x.stage === stage);
        const actor = a ? actors.get(a.approver_id) : undefined;
        let state: "done" | "rejected" | "current" | "waiting" = "waiting";
        if (a?.decision === "approved") state = "done";
        else if (a?.decision === "rejected") state = "rejected";
        else if (doc.status === "pending" && doc.current_stage === stage) state = "current";
        const style = {
          done: "border-emerald-300 bg-emerald-50",
          rejected: "border-red-300 bg-red-50",
          current: "border-amber-300 bg-amber-50",
          waiting: "border-gray-200 bg-white",
        }[state];
        return (
          <li key={stage} className={`rounded-lg border p-3 text-sm ${style}`}>
            <div className="font-medium">{STAGE_LABEL[stage]}</div>
            <div className="text-xs text-gray-600">
              {state === "done" && `Approved by ${actor?.full_name || actor?.email} · ${dateTime(a!.created_at)}`}
              {state === "rejected" && `Rejected by ${actor?.full_name || actor?.email} · ${dateTime(a!.created_at)}`}
              {state === "current" && "Waiting for approval"}
              {state === "waiting" && "Not reached yet"}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Dt({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
