"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { checkInvoiceNumber, deleteDraft, saveAndSubmit, saveFields } from "../actions";
import { Alert } from "@/components/ui";
import type { DocumentRow } from "@/lib/format";

type Dup = { id: string; invoice_number: string; vendor: string; status: string };

export function ReviewForm({ doc }: { doc: DocumentRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [docType, setDocType] = useState(doc.doc_type);
  const [number, setNumber] = useState(doc.invoice_number ?? "");
  const [dups, setDups] = useState<Dup[]>([]);

  // Live duplicate check on the (normalised) invoice number.
  useEffect(() => {
    const t = setTimeout(() => {
      if (!number.trim()) return setDups([]);
      checkInvoiceNumber(number, docType, doc.id).then(setDups).catch(() => setDups([]));
    }, 400);
    return () => clearTimeout(t);
  }, [number, docType, doc.id]);

  const ai = doc.ai_extracted as Record<string, unknown> | null;
  const aiValue = (k: string) => (ai && ai[k] !== null && ai[k] !== undefined ? String(ai[k]) : null);
  const abs = (v: number | null) => (v === null ? "" : String(Math.abs(Number(v))));

  function run(kind: "save" | "submit", form: HTMLFormElement) {
    setError(null);
    setNotice(null);
    const fd = new FormData(form);
    start(async () => {
      const res = kind === "save" ? await saveFields(fd) : await saveAndSubmit(fd);
      if (res.error) setError(res.error);
      else if (kind === "save") {
        setNotice("Saved.");
        router.refresh();
      } else {
        // Navigate (not just refresh) so the page re-renders as a pending document
        // instead of keeping the now-stale draft form on screen.
        const q = new URLSearchParams({ submitted: "1" });
        if (res.warning) q.set("warning", res.warning);
        router.replace(`/documents/${doc.id}?${q}`);
      }
    });
  }

  return (
    <form
      className="card space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run("submit", e.currentTarget);
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Review extracted fields</h2>
        {doc.ai_confidence !== null && (
          <span className="text-xs text-gray-500">AI confidence {Math.round(Number(doc.ai_confidence) * 100)}%</span>
        )}
      </div>
      {doc.status === "rejected" && doc.rejection_reason && (
        <Alert kind="error">
          <strong>Rejected:</strong> {doc.rejection_reason}
          <div className="mt-1">Correct the fields below and resubmit. It will restart at Approval 1.</div>
        </Alert>
      )}
      <input type="hidden" name="id" value={doc.id} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Document type" ai={aiValue("document_kind")}>
          <select name="doc_type" className="input" value={docType} onChange={(e) => setDocType(e.target.value as typeof docType)}>
            <option value="invoice">Invoice</option>
            <option value="credit_note">Credit note (reduces totals)</option>
          </select>
        </Field>
        <Field label="Vendor" ai={aiValue("vendor")}>
          <input name="vendor" className="input" defaultValue={doc.vendor ?? ""} required maxLength={200} />
        </Field>
        <Field label={docType === "credit_note" ? "Credit note number" : "Invoice number"} ai={aiValue("invoice_number")}>
          <input name="invoice_number" className="input" value={number} onChange={(e) => setNumber(e.target.value)} required maxLength={80} />
        </Field>
        <Field label="Date" ai={aiValue("invoice_date")}>
          <input name="invoice_date" type="date" className="input" defaultValue={doc.invoice_date ?? ""} required />
        </Field>
        <Field label="Total incl. VAT" ai={aiValue("total_amount")}>
          <input name="total_amount" type="number" step="0.01" min="0" className="input" defaultValue={abs(doc.total_amount)} required />
        </Field>
        <Field label="VAT amount" ai={aiValue("vat_amount")}>
          <input name="vat_amount" type="number" step="0.01" min="0" className="input" defaultValue={abs(doc.vat_amount)} required />
        </Field>
        <Field label="Currency" ai={aiValue("currency")}>
          <input name="currency" className="input uppercase" defaultValue={doc.currency} maxLength={3} required />
        </Field>
      </div>

      {docType === "credit_note" && (
        <p className="text-xs text-violet-700">Enter amounts as printed. Credit notes are stored as negative amounts in every report.</p>
      )}
      {dups.length > 0 && (
        <Alert kind="error">
          Duplicate invoice number: {dups.map((d) => (
            <Link key={d.id} href={`/documents/${d.id}`} className="font-medium underline">
              {d.invoice_number} ({d.vendor}, {d.status})
            </Link>
          ))}{" "}
          already exists. Submission will be blocked.
        </Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary" disabled={pending || dups.length > 0}>
          {doc.status === "rejected" ? "Save & resubmit" : "Save & submit for approval"}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={pending}
          onClick={(e) => run("save", e.currentTarget.form!)}
        >
          Save draft
        </button>
        {doc.status === "draft" && (
          <button
            type="button"
            className="btn-secondary ml-auto text-red-600"
            disabled={pending}
            onClick={() => {
              if (!confirm("Delete this draft and its file?")) return;
              start(async () => {
                const res = await deleteDraft(doc.id);
                if (res.error) setError(res.error);
                else router.push("/documents");
              });
            }}
          >
            Delete draft
          </button>
        )}
      </div>
    </form>
  );
}

function Field({ label, ai, children }: { label: string; ai: string | null; children: React.ReactNode }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {ai !== null && <div className="mt-1 text-xs text-gray-400">AI read: {ai}</div>}
    </div>
  );
}
