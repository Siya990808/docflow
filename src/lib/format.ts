export type DocStatus = "draft" | "pending" | "approved" | "rejected";
export type DocType = "invoice" | "credit_note";

export type DocumentRow = {
  id: string;
  doc_type: DocType;
  status: DocStatus;
  current_stage: number;
  cycle: number;
  vendor: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  currency: string;
  total_amount: number | null;
  vat_amount: number | null;
  file_name: string;
  file_mime: string;
  file_size: number;
  ai_extracted: Record<string, unknown> | null;
  ai_confidence: number | null;
  possible_duplicate: boolean;
  rejection_reason: string | null;
  uploaded_by: string;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  decided_at: string | null;
};

export function money(value: number | string | null | undefined, currency = "ZAR") {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  try {
    return new Intl.NumberFormat("en-ZA", { style: "currency", currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

/** All dates are shown in South African time, whatever timezone the server runs in (Vercel uses UTC). */
export const TIME_ZONE = "Africa/Johannesburg";

export function dateOnly(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-ZA", { year: "numeric", month: "short", day: "2-digit", timeZone: TIME_ZONE });
}

export function dateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-ZA", {
    year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE,
  });
}

export function statusLabel(status: DocStatus, stage: number) {
  if (status === "pending" && stage > 0) return `Pending · stage ${stage}/3`;
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export const DOC_TYPE_LABEL: Record<DocType, string> = {
  invoice: "Invoice",
  credit_note: "Credit note",
};

export function errorMessage(e: unknown) {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}
