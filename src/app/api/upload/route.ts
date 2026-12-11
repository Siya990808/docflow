import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { assertRole, HttpError } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_FILE_BYTES, safeFileName, sniffMime } from "@/lib/files";
import { extractDocument, geminiConfigured, type Extraction } from "@/lib/gemini";
import { errorMessage } from "@/lib/format";

export const runtime = "nodejs";
export const maxDuration = 60;

const body = z.object({
  path: z.string().min(10).max(300),
  fileName: z.string().min(1).max(255),
});

/**
 * Step 2 of an upload. The browser has already put the file in the private
 * bucket under its own folder (storage RLS). Here the server re-validates the
 * real bytes, rejects duplicates and non-invoice documents, runs AI extraction
 * and creates the draft record for the uploader to review.
 */
export async function POST(req: Request) {
  let admin: ReturnType<typeof createAdminClient> | null = null;
  let path = "";
  const discard = async () => {
    if (admin && path) await admin.storage.from("documents").remove([path]);
  };

  try {
    const profile = await assertRole(["admin", "reviewer", "manager", "finance"]);
    const parsed = body.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    path = parsed.data.path;

    if (!path.startsWith(`${profile.id}/`) || path.includes("..")) {
      path = ""; // never delete a file outside the caller's folder
      return NextResponse.json({ error: "Invalid file path" }, { status: 403 });
    }

    admin = createAdminClient();
    const { data: blob, error: dlError } = await admin.storage.from("documents").download(path);
    if (dlError || !blob) return NextResponse.json({ error: "Uploaded file not found" }, { status: 404 });

    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) {
      await discard();
      return NextResponse.json({ error: `File must be between 1 byte and ${MAX_FILE_BYTES / 1024 / 1024} MB.` }, { status: 413 });
    }

    const mime = sniffMime(bytes);
    if (!mime) {
      await discard();
      return NextResponse.json(
        { error: "Unsupported file. Only PDF, PNG, JPEG or WebP invoices and credit notes are accepted." },
        { status: 415 },
      );
    }

    const hash = createHash("sha256").update(bytes).digest("hex");
    const { data: sameFile } = await admin
      .from("documents")
      .select("id, invoice_number, status")
      .eq("file_hash", hash)
      .limit(1);
    if (sameFile && sameFile.length > 0) {
      await discard();
      return NextResponse.json(
        {
          error: `Duplicate file: this exact file was already uploaded (${sameFile[0].invoice_number ?? "no number"}, ${sameFile[0].status}).`,
          duplicateOf: sameFile[0].id,
        },
        { status: 409 },
      );
    }

    let extraction: Extraction | null = null;
    let warning: string | null = null;
    if (geminiConfigured()) {
      try {
        extraction = await extractDocument(bytes, mime);
      } catch (e) {
        console.error("AI extraction failed", e);
        warning = "AI extraction is temporarily unavailable. Please enter the fields manually.";
      }
    } else {
      warning = "AI extraction is not configured. Please enter the fields manually.";
    }

    if (extraction?.document_kind === "other") {
      await discard();
      return NextResponse.json(
        {
          error: `This does not look like an invoice or credit note, so it was not accepted. ${extraction.kind_reason}`.trim(),
        },
        { status: 422 },
      );
    }

    const { data: doc, error: insertError } = await admin
      .from("documents")
      .insert({
        doc_type: extraction?.document_kind === "credit_note" ? "credit_note" : "invoice",
        vendor: extraction?.vendor ?? null,
        invoice_number: extraction?.invoice_number ?? null,
        invoice_date: extraction?.invoice_date ?? null,
        currency: extraction?.currency ?? "ZAR",
        total_amount: extraction?.total_amount ?? null,
        vat_amount: extraction?.vat_amount ?? null,
        file_path: path,
        file_name: safeFileName(parsed.data.fileName),
        file_mime: mime,
        file_size: bytes.byteLength,
        file_hash: hash,
        ai_extracted: extraction,
        ai_confidence: extraction?.confidence ?? null,
        uploaded_by: profile.id,
      })
      .select("id")
      .single();
    if (insertError || !doc) throw insertError ?? new Error("Insert failed");

    await admin.from("audit_log").insert({
      document_id: doc.id,
      actor_id: profile.id,
      action: "uploaded",
      to_status: "draft",
      details: { file_name: safeFileName(parsed.data.fileName), ai: extraction ? "extracted" : "manual" },
    });

    return NextResponse.json({ id: doc.id, warning });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("Upload processing failed", e);
    await discard().catch(() => {});
    return NextResponse.json({ error: `Upload failed: ${errorMessage(e)}` }, { status: 500 });
  }
}
