import { notFound } from "next/navigation";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Alert, Amount, PageHeader, StatusBadge, TypeBadge } from "@/components/ui";
import { dateOnly, dateTime, DOC_TYPE_LABEL, type DocumentRow } from "@/lib/format";
import { ReviewForm } from "./review-form";

export default async function DocumentPage({ params, searchParams }: PageProps<"/documents/[id]">) {
  const profile = await requireRole();
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const { data } = await supabase.from("documents").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const doc = data as DocumentRow;

  const [{ data: uploader }, { data: signed }] = await Promise.all([
    supabase.from("profiles").select("full_name, email").eq("id", doc.uploaded_by).single(),
    supabase.storage.from("documents").createSignedUrl((data as { file_path: string }).file_path, 60 * 10),
  ]);

  const isOwner = doc.uploaded_by === profile.id;
  const editable = isOwner && (doc.status === "draft" || doc.status === "rejected");
  const warning = typeof sp.warning === "string" ? sp.warning : null;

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
        {warning && <Alert kind="warning">{warning}</Alert>}
        {doc.possible_duplicate && (
          <Alert kind="warning">
            Possible duplicate: another document has the same vendor and amount. Check before approving.
          </Alert>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-2">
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
            </section>
          )}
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

function Dt({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
