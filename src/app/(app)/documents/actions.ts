"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertRole, HttpError } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { errorMessage } from "@/lib/format";

export type ActionResult = { ok?: boolean; error?: string; warning?: string };

const UPLOADERS = ["admin", "reviewer", "manager", "finance"] as const;

const money = z.coerce
  .number({ message: "Enter a number" })
  .nonnegative("Enter the amount as a positive number; credit notes are made negative automatically")
  .max(999_999_999_999, "Amount is too large");

const fieldsSchema = z.object({
  id: z.string().uuid(),
  doc_type: z.enum(["invoice", "credit_note"]),
  vendor: z.string().trim().min(1, "Vendor is required").max(200),
  invoice_number: z.string().trim().min(1, "Invoice number is required").max(80),
  invoice_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date is required"),
  currency: z.string().trim().length(3, "Use a 3-letter currency code").toUpperCase(),
  total_amount: money,
  vat_amount: money,
});

function fail(e: unknown): ActionResult {
  if (e instanceof HttpError) return { error: e.message };
  return { error: errorMessage(e) };
}

async function save(formData: FormData) {
  const parsed = fieldsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid fields");
  const f = parsed.data;
  if (f.vat_amount > f.total_amount) throw new Error("VAT cannot be larger than the total amount");
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_document_fields", {
    p_doc: f.id,
    p_doc_type: f.doc_type,
    p_vendor: f.vendor,
    p_invoice_number: f.invoice_number,
    p_invoice_date: f.invoice_date,
    p_currency: f.currency,
    p_total: f.total_amount,
    p_vat: f.vat_amount,
  });
  if (error) throw new Error(error.message);
  return f.id;
}

export async function saveFields(formData: FormData): Promise<ActionResult> {
  try {
    await assertRole([...UPLOADERS]);
    const id = await save(formData);
    revalidatePath(`/documents/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Save the reviewed fields, then submit (or resubmit) into approval stage 1. */
export async function saveAndSubmit(formData: FormData): Promise<ActionResult> {
  try {
    await assertRole([...UPLOADERS]);
    const id = await save(formData);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("submit_document", { p_doc: id });
    if (error) throw new Error(error.message);
    revalidatePath("/", "layout");
    const possible = (data as { vendor_amount?: unknown[] } | null)?.vendor_amount ?? [];
    return {
      ok: true,
      warning: possible.length
        ? `Submitted, but flagged as a possible duplicate: ${possible.length} other document(s) have the same vendor and amount.`
        : undefined,
    };
  } catch (e) {
    return fail(e);
  }
}

export async function checkInvoiceNumber(number: string, docType: string, excludeId: string) {
  await assertRole();
  const supabase = await createClient();
  const { data } = await supabase.rpc("check_invoice_number", {
    p_number: number,
    p_doc_type: docType === "credit_note" ? "credit_note" : "invoice",
    p_exclude: excludeId,
  });
  return (data ?? []) as { id: string; invoice_number: string; vendor: string; status: string }[];
}

export async function deleteDraft(id: string): Promise<ActionResult> {
  try {
    await assertRole([...UPLOADERS]);
    if (!z.string().uuid().safeParse(id).success) throw new Error("Invalid id");
    const supabase = await createClient();
    // The database checks ownership and draft status before deleting.
    const { data: path, error } = await supabase.rpc("delete_draft", { p_doc: id });
    if (error) throw new Error(error.message);
    if (typeof path === "string") await createAdminClient().storage.from("documents").remove([path]);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- workflow
// The database functions enforce stage roles and separation of duties;
// the role check here just fails fast with a clear message.

const APPROVERS = ["admin", "reviewer", "manager", "finance"] as const;

export async function approveDocument(id: string, comment: string): Promise<ActionResult> {
  try {
    await assertRole([...APPROVERS]);
    if (!z.string().uuid().safeParse(id).success) throw new Error("Invalid id");
    const supabase = await createClient();
    const { error } = await supabase.rpc("approve_document", {
      p_doc: id,
      p_comment: comment.slice(0, 1000),
    });
    if (error) throw new Error(error.message);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function rejectDocument(id: string, reason: string): Promise<ActionResult> {
  try {
    await assertRole([...APPROVERS]);
    if (!z.string().uuid().safeParse(id).success) throw new Error("Invalid id");
    if (reason.trim().length < 3) throw new Error("A rejection reason is required");
    const supabase = await createClient();
    const { error } = await supabase.rpc("reject_document", {
      p_doc: id,
      p_reason: reason.slice(0, 1000),
    });
    if (error) throw new Error(error.message);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function markNotificationsRead(ids?: number[]): Promise<ActionResult> {
  try {
    const profile = await assertRole();
    const supabase = await createClient();
    let q = supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", profile.id).is("read_at", null);
    if (ids?.length) q = q.in("id", ids);
    const { error } = await q;
    if (error) throw new Error(error.message);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
