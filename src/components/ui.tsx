import type { ReactNode } from "react";
import type { DocStatus, DocType } from "@/lib/format";
import { statusLabel, DOC_TYPE_LABEL } from "@/lib/format";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const STATUS_STYLE: Record<DocStatus, string> = {
  draft: "bg-gray-100 text-gray-700 ring-gray-300",
  pending: "bg-amber-50 text-amber-800 ring-amber-300",
  approved: "bg-emerald-50 text-emerald-800 ring-emerald-300",
  rejected: "bg-red-50 text-red-700 ring-red-300",
};

export function StatusBadge({ status, stage }: { status: DocStatus; stage: number }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[status]}`}>
      {statusLabel(status, stage)}
    </span>
  );
}

export function TypeBadge({ type }: { type: DocType }) {
  const style = type === "credit_note" ? "bg-violet-50 text-violet-700 ring-violet-300" : "bg-sky-50 text-sky-700 ring-sky-300";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${style}`}>
      {DOC_TYPE_LABEL[type]}
    </span>
  );
}

export function Alert({ kind = "info", children }: { kind?: "info" | "error" | "warning" | "success"; children: ReactNode }) {
  const style = {
    info: "border-sky-200 bg-sky-50 text-sky-900",
    error: "border-red-200 bg-red-50 text-red-800",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  }[kind];
  return <div className={`rounded-md border px-4 py-3 text-sm ${style}`}>{children}</div>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="card">
      <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-gray-900">{value}</div>
      {hint && <div className="mt-1 text-xs text-gray-500">{hint}</div>}
    </div>
  );
}

export function Amount({ value, currency }: { value: number | null; currency?: string }) {
  if (value === null || value === undefined) return <span className="text-gray-400">—</span>;
  const n = Number(value);
  const text = new Intl.NumberFormat("en-ZA", { style: "currency", currency: currency || "ZAR" }).format(n);
  return <span className={`tabular-nums ${n < 0 ? "text-violet-700" : ""}`}>{text}</span>;
}
