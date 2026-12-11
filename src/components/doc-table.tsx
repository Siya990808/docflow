import Link from "next/link";
import { Amount, StatusBadge, TypeBadge } from "@/components/ui";
import { dateOnly, type DocumentRow } from "@/lib/format";

export function DocTable({ rows, empty = "No documents found." }: { rows: DocumentRow[]; empty?: string }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-gray-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>Number</th>
            <th>Vendor</th>
            <th>Type</th>
            <th>Date</th>
            <th className="text-right">Total</th>
            <th className="text-right">VAT</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td>
                <Link href={`/documents/${d.id}`} className="font-medium text-brand-600 hover:underline">
                  {d.invoice_number || "(no number)"}
                </Link>
                {d.possible_duplicate && <span className="ml-2 text-xs text-amber-700" title="Same vendor and amount as another document">⚠ possible duplicate</span>}
              </td>
              <td>{d.vendor ?? "—"}</td>
              <td><TypeBadge type={d.doc_type} /></td>
              <td className="whitespace-nowrap">{dateOnly(d.invoice_date)}</td>
              <td className="text-right"><Amount value={d.total_amount} currency={d.currency} /></td>
              <td className="text-right"><Amount value={d.vat_amount} currency={d.currency} /></td>
              <td><StatusBadge status={d.status} stage={d.current_stage} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
