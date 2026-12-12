import "server-only";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export function geminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY);
}

type Part = { text: string } | { inline_data: { mime_type: string; data: string } };

// Google retires model versions over time (e.g. gemini-2.5-flash is no longer
// served to new keys). GEMINI_MODEL wins if set; otherwise try current stable
// Flash models in order, moving on only when a model is reported missing.
const DEFAULT_MODELS = ["gemini-3.5-flash", "gemini-3.8-flash", "gemini-flash-latest"];

function modelCandidates() {
  const configured = process.env.GEMINI_MODEL?.trim();
  return [...new Set([configured, ...DEFAULT_MODELS].filter(Boolean) as string[])];
}

/** Calls Gemini with a JSON response schema. The API key never leaves the server. */
export async function generateJson<T>(parts: Part[], responseSchema: object, timeoutMs = 50_000): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not configured");

  let lastError: Error | null = null;
  for (const model of modelCandidates()) {
    try {
      return await callModel<T>(key, model, parts, responseSchema, timeoutMs);
    } catch (e) {
      lastError = e as Error;
      // Only fall through to the next model when this one doesn't exist / isn't available.
      if (!(e instanceof ModelUnavailableError)) throw e;
      console.warn(`Gemini model ${model} unavailable, trying next`);
    }
  }
  throw lastError ?? new Error("No Gemini model available");
}

class ModelUnavailableError extends Error {}

async function callModel<T>(key: string, model: string, parts: Part[], responseSchema: object, timeoutMs: number): Promise<T> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema,
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const body = await res.text();
    const msg = `Gemini ${model} request failed (${res.status}): ${body.slice(0, 300)}`;
    if (res.status === 404) throw new ModelUnavailableError(msg);
    throw new Error(msg);
  }
  const json = await res.json();
  const text: string | undefined = json?.candidates?.[0]?.content?.parts
    ?.map((p: { text?: string }) => p.text ?? "")
    .join("");
  if (!text) throw new Error("Gemini returned an empty response");
  return JSON.parse(text) as T;
}

// ------------------------------------------------------------ extraction

export type Extraction = {
  document_kind: "invoice" | "credit_note" | "other";
  kind_reason: string;
  vendor: string | null;
  invoice_number: string | null;
  invoice_date: string | null; // YYYY-MM-DD
  currency: string | null;
  total_amount: number | null;
  vat_amount: number | null;
  confidence: number;
};

const extractionSchema = {
  type: "OBJECT",
  properties: {
    document_kind: { type: "STRING", enum: ["invoice", "credit_note", "other"] },
    kind_reason: { type: "STRING" },
    vendor: { type: "STRING", nullable: true },
    invoice_number: { type: "STRING", nullable: true },
    invoice_date: { type: "STRING", nullable: true },
    currency: { type: "STRING", nullable: true },
    total_amount: { type: "NUMBER", nullable: true },
    vat_amount: { type: "NUMBER", nullable: true },
    confidence: { type: "NUMBER" },
  },
  required: ["document_kind", "kind_reason", "vendor", "invoice_number", "invoice_date", "currency", "total_amount", "vat_amount", "confidence"],
};

const EXTRACTION_PROMPT = `You are an accounts-payable data capture assistant.
Read the attached document and return JSON only.

1. document_kind:
   - "invoice" for an invoice or tax invoice requesting payment.
   - "credit_note" for a credit note / credit memo that reduces an amount owed.
   - "other" for anything else (quotes, statements, purchase orders, delivery notes, receipts without invoice details, CVs, letters, photos, blank pages...).
   Explain briefly in kind_reason.
2. vendor: the supplier/seller that issued the document (not the customer being billed).
3. invoice_number: the invoice or credit note number exactly as printed.
4. invoice_date: issue date as YYYY-MM-DD.
5. currency: ISO 4217 code (e.g. ZAR for R / Rand, USD, EUR, GBP). If only "R" is shown, use ZAR.
6. total_amount: the grand total INCLUDING VAT, as a positive number, even on a credit note.
7. vat_amount: the VAT / tax amount as a positive number; 0 if the document shows no VAT.
8. confidence: 0 to 1, how sure you are of the extracted fields overall.
Use null for any field you cannot find. Never invent values.`;

export async function extractDocument(bytes: Uint8Array, mime: string): Promise<Extraction> {
  const data = Buffer.from(bytes).toString("base64");
  const result = await generateJson<Extraction>(
    [{ inline_data: { mime_type: mime, data } }, { text: EXTRACTION_PROMPT }],
    extractionSchema,
  );
  // Sanitise model output before it touches the database.
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(Math.abs(v) * 100) / 100 : null);
  const str = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const date = str(result.invoice_date, 10);
  return {
    document_kind: ["invoice", "credit_note", "other"].includes(result.document_kind) ? result.document_kind : "other",
    kind_reason: str(result.kind_reason, 300) ?? "",
    vendor: str(result.vendor),
    invoice_number: str(result.invoice_number, 80),
    invoice_date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : null,
    currency: str(result.currency, 3)?.toUpperCase() ?? null,
    total_amount: num(result.total_amount),
    vat_amount: num(result.vat_amount),
    confidence: Math.min(1, Math.max(0, Number(result.confidence) || 0)),
  };
}
