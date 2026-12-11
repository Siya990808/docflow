import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { canUpload } from "@/lib/roles";
import { PageHeader } from "@/components/ui";
import { DocTable } from "@/components/doc-table";
import type { DocumentRow } from "@/lib/format";

const STATUSES = ["draft", "pending", "approved", "rejected"] as const;

export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  const profile = await requireRole();
  const sp = await searchParams;
  const status = typeof sp.status === "string" && (STATUSES as readonly string[]).includes(sp.status) ? sp.status : "";
  const type = sp.type === "invoice" || sp.type === "credit_note" ? sp.type : "";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const mine = sp.mine === "1";

  const supabase = await createClient();
  let query = supabase.from("documents").select("*").order("created_at", { ascending: false }).limit(500);
  if (status) query = query.eq("status", status);
  else query = query.or(`status.neq.draft,uploaded_by.eq.${profile.id}`); // others' drafts are not useful to list
  if (type) query = query.eq("doc_type", type);
  if (mine) query = query.eq("uploaded_by", profile.id);
  if (q) {
    const safe = q.replace(/[%,()*]/g, " ");
    query = query.or(`vendor.ilike.%${safe}%,invoice_number.ilike.%${safe}%`);
  }
  const { data } = await query;
  const rows = (data ?? []) as DocumentRow[];

  return (
    <>
      <PageHeader
        title="Documents"
        subtitle={`${rows.length} document${rows.length === 1 ? "" : "s"}`}
        actions={canUpload(profile.role) && <Link href="/upload" className="btn-primary">Upload</Link>}
      />
      <form className="card mb-4 grid gap-3 sm:grid-cols-5" method="get">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="q">Search vendor or number</label>
          <input id="q" name="q" defaultValue={q} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={status} className="input">
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="type">Type</label>
          <select id="type" name="type" defaultValue={type} className="input">
            <option value="">All</option>
            <option value="invoice">Invoices</option>
            <option value="credit_note">Credit notes</option>
          </select>
        </div>
        <div className="flex items-end gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="mine" value="1" defaultChecked={mine} /> Mine
          </label>
          <button className="btn-secondary ml-auto">Filter</button>
        </div>
      </form>
      <div className="card p-0">
        <DocTable rows={rows} />
      </div>
    </>
  );
}
