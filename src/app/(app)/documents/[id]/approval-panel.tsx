"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { approveDocument, rejectDocument } from "../actions";
import { Alert } from "@/components/ui";

export function ApprovalPanel({
  docId,
  stageLabel,
  isFinal,
}: {
  docId: string;
  stageLabel: string;
  isFinal: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);

  function act(kind: "approve" | "reject") {
    setError(null);
    if (kind === "reject" && comment.trim().length < 3) {
      setError("Enter a reason in the comment box before rejecting.");
      return;
    }
    start(async () => {
      const res = kind === "approve" ? await approveDocument(docId, comment) : await rejectDocument(docId, comment);
      if (res.error) setError(res.error);
      else {
        setComment("");
        // Navigate to a fresh URL so the page re-renders with the new stage
        // (a plain refresh left the old approval panel on screen in production).
        router.replace(`/documents/${docId}?done=${kind === "reject" ? "rejected" : isFinal ? "final" : "approved"}`);
      }
    });
  }

  return (
    <section className="card border-amber-300 bg-amber-50/40">
      <h2 className="font-semibold">Your action: {stageLabel}</h2>
      <p className="mb-3 text-sm text-gray-600">
        {isFinal ? "This is the final approval." : "Approving passes it to the next stage."} Rejecting returns it to
        the uploader with your reason.
      </p>
      <label className="label" htmlFor="comment">Comment (required to reject)</label>
      <textarea
        id="comment"
        className="input min-h-20"
        value={comment}
        maxLength={1000}
        onChange={(e) => setComment(e.target.value)}
        placeholder="e.g. Checked against PO 4471"
      />
      {error && <div className="mt-3"><Alert kind="error">{error}</Alert></div>}
      <div className="mt-3 flex gap-2">
        <button className="btn-success" disabled={pending} onClick={() => act("approve")}>
          {isFinal ? "Final approve" : "Approve"}
        </button>
        <button className="btn-danger" disabled={pending} onClick={() => act("reject")}>
          Reject
        </button>
      </div>
    </section>
  );
}
