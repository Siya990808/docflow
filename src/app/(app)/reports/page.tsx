import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { describeFilters, filtersToQuery, getReportData, parseFilters } from "@/lib/reports";
import { Amount, PageHeader, Stat, StatusBadge, TypeBadge } from "@/components/ui";
import { dateOnly, TIME_ZONE } from "@/lib/format";
import { STAGE_LABEL } from "@/lib/roles";
import { InsightsPanel } from "./insights-panel";

const TABS = [
  { id: "summary", label: "Spend summary" },
  { id: "vendors", label: "Vendor analysis" },
  { id: "status", label: "Approval status" },
  { id: "vat", label: "Tax / VAT report" },
] as const;

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  await requireRole();
  const sp = await searchParams;
  const filters = parseFilters(sp);
  const tab = TABS.some((t) => t.id === sp.tab) ? (sp.tab as string) : "summary";
  const supabase = await createClient();
  const [data, { data: vendorList }] = await Promise.all([
    getReportData(supabase, filters),
    supabase.from("documents").select("vendor").neq("status", "draft").not("vendor", "is", null),
  ]);
  const knownVendors = [...new Set((vendorList ?? []).map((v) => v.vendor as string))].sort();
  const qs = filtersToQuery(filters);
  const s = data.summary;

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle={describeFilters(filters)}
        actions={
          <>
            <a className="btn-secondary" href={`/api/reports/export?format=pdf&tab=${tab}&${qs}`}>Export PDF</a>
            <a className="btn-secondary" href={`/api/reports/export?format=xlsx&${qs}`}>Export Excel</a>
          </>
        }
      />

      <form method="get" className="card mb-6 grid gap-3 md:grid-cols-7">
        <input type="hidden" name="tab" value={tab} />
        <div>
          <label className="label" htmlFor="from">From</label>
          <input id="from" type="date" name="from" defaultValue={filters.from} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="to">To</label>
          <input id="to" type="date" name="to" defaultValue={filters.to} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="vendor">Vendor</label>
          <input id="vendor" name="vendor" list="vendors" defaultValue={filters.vendor} className="input" />
          <datalist id="vendors">{knownVendors.map((v) => <option key={v} value={v} />)}</datalist>
        </div>
        <div>
          <label className="label" htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={filters.status} className="input">
            <option value="">All</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="type">Type</label>
          <select id="type" name="type" defaultValue={filters.type} className="input">
            <option value="">All</option>
            <option value="invoice">Invoices</option>
            <option value="credit_note">Credit notes</option>
          </select>
        </div>
        <div>
          <label className="label">Amount (min–max)</label>
          <div className="flex gap-1">
            <input name="min" type="number" min="0" step="0.01" defaultValue={filters.min} className="input" placeholder="Min" />
            <input name="max" type="number" min="0" step="0.01" defaultValue={filters.max} className="input" placeholder="Max" />
          </div>
        </div>
        <div className="flex items-end gap-2">
          <button className="btn-primary flex-1">Apply</button>
          <Link href={`/reports?tab=${tab}`} className="btn-secondary">Reset</Link>
        </div>
      </form>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Net spend (incl. VAT)" value={<Amount value={s.netTotal} />} hint={`${s.documents} documents`} />
        <Stat label="Invoices" value={<Amount value={s.invoiceTotal} />} hint={`${s.invoiceCount} invoices`} />
        <Stat label="Credit notes" value={<Amount value={s.creditTotal} />} hint={`${s.creditCount} credit notes (deducted)`} />
        <Stat label="VAT" value={<Amount value={s.vatTotal} />} hint={`Net excl. VAT: ${new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(s.netExVat)}`} />
      </div>

      <InsightsPanel query={qs} />

      <div className="mb-4 flex flex-wrap gap-1 border-b border-gray-200">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={`/reports?tab=${t.id}${qs ? `&${qs}` : ""}`}
            className={`-mb-px border-b-2 px-4 py-2 text-sm ${tab === t.id ? "border-brand-600 font-medium text-brand-700" : "border-transparent text-gray-600 hover:text-gray-900"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      <div className="card overflow-x-auto p-0">
        {tab === "summary" && (
          <table className="data-table">
            <thead>
              <tr><th>Month</th><th className="text-right">Documents</th><th className="text-right">Credit notes</th><th className="text-right">VAT</th><th className="text-right">Net spend</th></tr>
            </thead>
            <tbody>
              {data.monthly.map((m) => (
                <tr key={m.month}>
                  <td>{new Date(`${m.month}-01`).toLocaleDateString("en-ZA", { month: "long", year: "numeric", timeZone: TIME_ZONE })}</td>
                  <td className="text-right">{m.count}</td>
                  <td className="text-right"><Amount value={m.credits} /></td>
                  <td className="text-right"><Amount value={m.vat} /></td>
                  <td className="text-right font-medium"><Amount value={m.total} /></td>
                </tr>
              ))}
              <TotalRow cells={["Total", String(s.documents), s.creditTotal, s.vatTotal, s.netTotal]} />
            </tbody>
          </table>
        )}

        {tab === "vendors" && (
          <table className="data-table">
            <thead>
              <tr><th>Vendor</th><th className="text-right">Invoices</th><th className="text-right">Credit notes</th><th className="text-right">Largest</th><th className="text-right">VAT</th><th className="text-right">Net spend</th><th className="text-right">Share</th></tr>
            </thead>
            <tbody>
              {data.vendors.map((v) => (
                <tr key={v.vendor}>
                  <td><Link className="text-brand-600 hover:underline" href={`/reports?tab=vat&vendor=${encodeURIComponent(v.vendor)}`}>{v.vendor}</Link></td>
                  <td className="text-right">{v.invoices}</td>
                  <td className="text-right">{v.credits}</td>
                  <td className="text-right"><Amount value={v.largest} /></td>
                  <td className="text-right"><Amount value={v.vat} /></td>
                  <td className="text-right font-medium"><Amount value={v.total} /></td>
                  <td className="text-right">{s.netTotal ? `${((v.total / s.netTotal) * 100).toFixed(1)}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === "status" && (
          <div className="grid gap-6 p-5 md:grid-cols-2">
            <table className="data-table">
              <thead><tr><th>Status</th><th className="text-right">Documents</th><th className="text-right">Net value</th></tr></thead>
              <tbody>
                {data.statuses.map((x) => (
                  <tr key={x.status}>
                    <td><StatusBadge status={x.status} stage={0} /></td>
                    <td className="text-right">{x.count}</td>
                    <td className="text-right"><Amount value={x.total} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="data-table">
              <thead><tr><th>Pending at stage</th><th className="text-right">Documents</th></tr></thead>
              <tbody>
                {data.pendingByStage.map((x) => (
                  <tr key={x.stage}><td>{STAGE_LABEL[x.stage]}</td><td className="text-right">{x.count}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "vat" && (
          <table className="data-table">
            <thead>
              <tr><th>Date</th><th>Vendor</th><th>Number</th><th>Type</th><th>Status</th><th className="text-right">Net</th><th className="text-right">VAT</th><th className="text-right">Rate</th><th className="text-right">Total</th></tr>
            </thead>
            <tbody>
              {data.vatRows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{dateOnly(r.date)}</td>
                  <td>{r.vendor}</td>
                  <td><Link className="text-brand-600 hover:underline" href={`/documents/${r.id}`}>{r.number}</Link></td>
                  <td><TypeBadge type={r.type} /></td>
                  <td><StatusBadge status={r.status} stage={0} /></td>
                  <td className="text-right"><Amount value={r.net} /></td>
                  <td className="text-right"><Amount value={r.vat} /></td>
                  <td className="text-right">{r.rate.toFixed(1)}%</td>
                  <td className="text-right font-medium"><Amount value={r.total} /></td>
                </tr>
              ))}
              <TotalRow cells={["Total", "", "", "", "", s.netExVat, s.vatTotal, "", s.netTotal]} />
            </tbody>
          </table>
        )}

        {data.rows.length === 0 && <p className="p-6 text-center text-sm text-gray-500">No documents match these filters.</p>}
      </div>
    </>
  );
}

function TotalRow({ cells }: { cells: (string | number)[] }) {
  return (
    <tr className="bg-gray-50 font-semibold">
      {cells.map((c, i) => (
        <td key={i} className={i === 0 ? "" : "text-right"}>
          {typeof c === "number" ? <Amount value={c} /> : c}
        </td>
      ))}
    </tr>
  );
}
