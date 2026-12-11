"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { ACCEPT_ATTR, precheckFile, safeFileName } from "@/lib/files";
import { Alert } from "@/components/ui";

type Phase = "idle" | "uploading" | "extracting";

export function UploadForm({ userId }: { userId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [duplicateOf, setDuplicateOf] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  async function handle(file: File) {
    setError(null);
    setDuplicateOf(null);
    const problem = precheckFile(file);
    if (problem) {
      setError(problem);
      return;
    }

    setPhase("uploading");
    const supabase = createClient();
    const path = `${userId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
    const { error: upErr } = await supabase.storage
      .from("documents")
      .upload(path, file, { contentType: file.type, upsert: false });
    if (upErr) {
      setPhase("idle");
      setError(`Upload rejected: ${upErr.message}`);
      return;
    }

    setPhase("extracting");
    const res = await fetch("/api/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, fileName: file.name }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setPhase("idle");
      setError(json.error ?? "Upload failed.");
      if (json.duplicateOf) setDuplicateOf(json.duplicateOf);
      return;
    }
    const qs = json.warning ? `?warning=${encodeURIComponent(json.warning)}` : "";
    router.push(`/documents/${json.id}${qs}`);
  }

  const busy = phase !== "idle";

  return (
    <div className="max-w-2xl space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f && !busy) handle(f);
        }}
        className={`card flex flex-col items-center justify-center border-2 border-dashed py-14 text-center transition ${
          dragging ? "border-brand-600 bg-brand-50" : "border-gray-300"
        }`}
      >
        {busy ? (
          <>
            <div className="mb-3 h-8 w-8 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600" />
            <p className="font-medium">
              {phase === "uploading" ? "Uploading securely…" : "Reading the document with AI…"}
            </p>
            <p className="text-sm text-gray-500">
              {phase === "extracting" && "Checking type, duplicates and extracting vendor, date, amount, VAT and number."}
            </p>
          </>
        ) : (
          <>
            <p className="text-lg font-medium">Drag &amp; drop an invoice or credit note</p>
            <p className="mb-4 text-sm text-gray-500">or</p>
            <button type="button" className="btn-primary" onClick={() => inputRef.current?.click()}>
              Choose file
            </button>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT_ATTR}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handle(f);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>

      {error && (
        <Alert kind="error">
          {error}
          {duplicateOf && (
            <>
              {" "}
              <Link className="font-medium underline" href={`/documents/${duplicateOf}`}>View the existing document</Link>
            </>
          )}
        </Alert>
      )}

      <Alert kind="info">
        After upload you&apos;ll review the extracted fields, correct anything the AI got wrong, then submit it for
        3-step approval (Reviewer → Manager → Finance).
      </Alert>
    </div>
  );
}
