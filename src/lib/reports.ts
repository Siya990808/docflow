import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocumentRow } from "@/lib/format";

export type ReportFilters = {
  from: string;
  to: string;
  vendor: string;
  status: "" | "pending" | "approved" | "rejected";
  type: "" | "invoice" | "credit_note";
  min: string;
  max: string;
};

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isNum = (v: unknown): v is string => typeof v === "string" && v !== "" && Number.isFinite(Number(v));

export function parseFilters(sp: Record<string, string | string[] | undefined> | URLSearchParams): ReportFilters {
  const get = (k: string) => (sp instanceof URLSearchParams ? sp.get(k) ?? undefined : sp[k]);
  const status = get("status");
  const type = get("type");
  const vendor = get("vendor");
  return {
    from: isDate(get("from")) ? (get("from") as string) : "",
    to: isDate(get("to")) ? (get("to") as string) : "",
    vendor: typeof vendor === "string" ? vendor.trim().slice(0, 100) : "",
    status: status === "pending" || status === "approved" || status === "rejected" ? status : "",
    type: type === "invoice" || type === "credit_note" ? type : "",
    min: isNum(get("min")) ? (get("min") as string) : "",
    max: isNum(get("max")) ? (get("max") as string) : "",
  };
}

export function filtersToQuery(f: ReportFilters) {
  const p = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => v && p.set(k, v));
  return p.toString();
}

export function describeFilters(f: ReportFilters) {
  const parts: string[] = [];
  if (f.from || f.to) parts.push(`Date ${f.from || "…"} to ${f.to || "…"}`);
  if (f.vendor) parts.push(`Vendor contains "${f.vendor}"`);
  parts.push(`Status: ${f.status || "pending, approved & rejected"}`);
  if (f.type) parts.push(`Type: ${f.type === "credit_note" ? "credit notes" : "invoices"}`);
  if (f.min || f.max) parts.push(`Amount ${f.min || "0"} to ${f.max || "∞"}`);
  return parts.join(" · ");
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export type ReportData = Awaited<ReturnType<typeof getReportData>>;

/**
 * All report figures use signed amounts, so credit notes (stored negative)
 * reduce every total. Drafts are never included.
 */
export async function getReportData(supabase: SupabaseClient, f: ReportFilters) {
  let q = supabase
    .from("documents")
    .select("*")
    .neq("status", "draft")
    .order("invoice_date", { ascending: true })
    .limit(5000);
  if (f.from) q = q.gte("invoice_date", f.from);
  if (f.to) q = q.lte("invoice_date", f.to);
  if (f.status) q = q.eq("status", f.status);
  if (f.type) q = q.eq("doc_type", f.type);
  if (f.vendor) q = q.ilike("vendor", `%${f.vendor.replace(/[%_]/g, "")}%`);
  const { data, error } = await q;
  if (error) throw new Error(error.message);

  // Amount range applies to the absolute value so credit notes can be found too.
  const rows = ((data ?? []) as DocumentRow[]).filter((d) => {
    const a = Math.abs(Number(d.total_amount ?? 0));
    if (f.min && a < Number(f.min)) return false;
    if (f.max && a > Number(f.max)) return false;
    return true;
  });

  const total = (list: DocumentRow[], key: "total_amount" | "vat_amount") =>
    r2(list.reduce((s, d) => s + Number(d[key] ?? 0), 0));

  const invoices = rows.filter((d) => d.doc_type === "invoice");
  const credits = rows.filter((d) => d.doc_type === "credit_note");

  const summary = {
    documents: rows.length,
    invoiceCount: invoices.length,
    creditCount: credits.length,
    invoiceTotal: total(invoices, "total_amount"),
    creditTotal: total(credits, "total_amount"),
    netTotal: total(rows, "total_amount"),
    vatTotal: total(rows, "vat_amount"),
    netExVat: r2(total(rows, "total_amount") - total(rows, "vat_amount")),
  };

  // Spend summary by month
  const monthMap = new Map<string, { month: string; count: number; total: number; vat: number; credits: number }>();
  for (const d of rows) {
    const month = (d.invoice_date ?? d.created_at).slice(0, 7);
    const m = monthMap.get(month) ?? { month, count: 0, total: 0, vat: 0, credits: 0 };
    m.count++;
    m.total = r2(m.total + Number(d.total_amount ?? 0));
    m.vat = r2(m.vat + Number(d.vat_amount ?? 0));
    if (d.doc_type === "credit_note") m.credits = r2(m.credits + Number(d.total_amount ?? 0));
    monthMap.set(month, m);
  }
  const monthly = [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month));

  // Vendor analysis
  const vendorMap = new Map<string, { vendor: string; count: number; invoices: number; credits: number; total: number; vat: number; largest: number }>();
  for (const d of rows) {
    const vendor = d.vendor ?? "Unknown";
    const v = vendorMap.get(vendor) ?? { vendor, count: 0, invoices: 0, credits: 0, total: 0, vat: 0, largest: 0 };
    v.count++;
    if (d.doc_type === "invoice") v.invoices++;
    else v.credits++;
    v.total = r2(v.total + Number(d.total_amount ?? 0));
    v.vat = r2(v.vat + Number(d.vat_amount ?? 0));
    v.largest = Math.max(v.largest, Number(d.total_amount ?? 0));
    vendorMap.set(vendor, v);
  }
  const vendors = [...vendorMap.values()].sort((a, b) => b.total - a.total);

  // Approval status
  const statusOrder = ["pending", "approved", "rejected"] as const;
  const statuses = statusOrder.map((s) => {
    const list = rows.filter((d) => d.status === s);
    return { status: s, count: list.length, total: total(list, "total_amount") };
  });
  const pendingByStage = [1, 2, 3].map((stage) => ({
    stage,
    count: rows.filter((d) => d.status === "pending" && d.current_stage === stage).length,
  }));

  // VAT report
  const vatRows = rows.map((d) => ({
    id: d.id,
    date: d.invoice_date,
    vendor: d.vendor,
    number: d.invoice_number,
    type: d.doc_type,
    status: d.status,
    net: r2(Number(d.total_amount ?? 0) - Number(d.vat_amount ?? 0)),
    vat: Number(d.vat_amount ?? 0),
    total: Number(d.total_amount ?? 0),
    rate: Number(d.total_amount) - Number(d.vat_amount) !== 0
      ? r2((Number(d.vat_amount) / (Number(d.total_amount) - Number(d.vat_amount))) * 100)
      : 0,
  }));

  return { rows, summary, monthly, vendors, statuses, pendingByStage, vatRows };
}
