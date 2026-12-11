import "server-only";
import type { ReportData } from "@/lib/reports";
import { generateJson, geminiConfigured } from "@/lib/gemini";

export type Insights = {
  source: "ai" | "rules";
  summary: string;
  trends: string[];
  anomalies: string[];
  spending: string[];
  recommendations: string[];
};

const zar = (n: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(n);

function median(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Deterministic signals computed in code. They are both the facts the AI is
 * asked to explain (so it cannot invent numbers) and the fallback output when
 * the AI is unavailable.
 */
export function computeSignals(data: ReportData) {
  const { summary, monthly, vendors, rows, pendingByStage } = data;
  const trends: string[] = [];
  const anomalies: string[] = [];
  const spending: string[] = [];

  // Month over month
  if (monthly.length >= 2) {
    const last = monthly[monthly.length - 1];
    const prev = monthly[monthly.length - 2];
    if (prev.total !== 0) {
      const pct = ((last.total - prev.total) / Math.abs(prev.total)) * 100;
      trends.push(`Net spend in ${last.month} was ${zar(last.total)}, ${pct >= 0 ? "up" : "down"} ${Math.abs(pct).toFixed(0)}% on ${prev.month} (${zar(prev.total)}).`);
    }
    const peak = monthly.reduce((a, b) => (b.total > a.total ? b : a));
    trends.push(`Highest-spend month: ${peak.month} at ${zar(peak.total)} across ${peak.count} documents.`);
  }

  // Vendor concentration
  if (vendors.length > 0 && summary.netTotal > 0) {
    const top = vendors[0];
    spending.push(`${top.vendor} is the largest vendor at ${zar(top.total)} (${((top.total / summary.netTotal) * 100).toFixed(0)}% of net spend).`);
    const top3 = vendors.slice(0, 3).reduce((s, v) => s + v.total, 0);
    if (vendors.length > 3) spending.push(`The top 3 vendors account for ${((top3 / summary.netTotal) * 100).toFixed(0)}% of spend across ${vendors.length} vendors.`);
  }
  if (summary.creditCount > 0) {
    spending.push(`Credit notes reduced spend by ${zar(Math.abs(summary.creditTotal))} (${summary.creditCount} credit notes, ${summary.invoiceTotal ? ((Math.abs(summary.creditTotal) / summary.invoiceTotal) * 100).toFixed(1) : "0"}% of invoiced value).`);
  }

  // Outliers: invoices far above the vendor's (or overall) median
  const invoices = rows.filter((d) => d.doc_type === "invoice" && d.total_amount !== null);
  const overallMedian = invoices.length ? median(invoices.map((d) => Number(d.total_amount))) : 0;
  for (const d of invoices) {
    const same = invoices.filter((x) => x.vendor === d.vendor).map((x) => Number(x.total_amount));
    const base = same.length >= 3 ? median(same) : overallMedian;
    if (base > 0 && Number(d.total_amount) >= base * 3 && Number(d.total_amount) > 1000) {
      anomalies.push(`${d.vendor} ${d.invoice_number}: ${zar(Number(d.total_amount))} is ${(Number(d.total_amount) / base).toFixed(1)}× the typical amount (${zar(base)}).`);
    }
  }

  // VAT anomalies (South African standard rate is 15%)
  for (const d of rows) {
    const total = Number(d.total_amount ?? 0);
    const vat = Number(d.vat_amount ?? 0);
    const net = total - vat;
    if (net === 0) continue;
    const rate = (vat / net) * 100;
    if (vat !== 0 && (rate < 14 || rate > 16)) {
      anomalies.push(`${d.vendor} ${d.invoice_number}: VAT is ${rate.toFixed(1)}% of the net amount, not the standard 15%.`);
    } else if (vat === 0 && Math.abs(total) > 0) {
      anomalies.push(`${d.vendor} ${d.invoice_number}: no VAT charged on ${zar(total)} — confirm the vendor is not VAT-registered.`);
    }
  }

  // Duplicates and backlog
  const dupes = rows.filter((d) => d.possible_duplicate);
  if (dupes.length) anomalies.push(`${dupes.length} document(s) flagged as possible duplicates (same vendor and amount): ${dupes.map((d) => d.invoice_number).join(", ")}.`);
  const pending = pendingByStage.reduce((s, x) => s + x.count, 0);
  if (pending) {
    const oldest = rows
      .filter((d) => d.status === "pending" && d.submitted_at)
      .sort((a, b) => a.submitted_at!.localeCompare(b.submitted_at!))[0];
    const days = oldest ? Math.floor((Date.now() - Date.parse(oldest.submitted_at!)) / 86_400_000) : 0;
    trends.push(`${pending} document(s) awaiting approval (stage 1: ${pendingByStage[0].count}, stage 2: ${pendingByStage[1].count}, stage 3: ${pendingByStage[2].count}); oldest waiting ${days} day(s).`);
  }
  const rejected = rows.filter((d) => d.status === "rejected").length;
  if (rows.length && rejected / rows.length > 0.2) {
    trends.push(`${((rejected / rows.length) * 100).toFixed(0)}% of documents were rejected — check whether uploads need better data capture.`);
  }

  return { trends, anomalies: anomalies.slice(0, 15), spending };
}

const insightSchema = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    trends: { type: "ARRAY", items: { type: "STRING" } },
    anomalies: { type: "ARRAY", items: { type: "STRING" } },
    spending: { type: "ARRAY", items: { type: "STRING" } },
    recommendations: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["summary", "trends", "anomalies", "spending", "recommendations"],
};

export async function generateInsights(data: ReportData, filterText: string): Promise<Insights> {
  const signals = computeSignals(data);
  const fallback: Insights = {
    source: "rules",
    summary: `${data.summary.documents} documents, net spend ${zar(data.summary.netTotal)} incl. VAT (${zar(data.summary.vatTotal)} VAT) after ${zar(Math.abs(data.summary.creditTotal))} in credit notes.`,
    trends: signals.trends,
    anomalies: signals.anomalies,
    spending: signals.spending,
    recommendations: [],
  };
  if (!geminiConfigured() || data.rows.length === 0) return fallback;

  const facts = {
    filters: filterText,
    summary: data.summary,
    monthly: data.monthly,
    top_vendors: data.vendors.slice(0, 15),
    approval_status: data.statuses,
    pending_by_stage: data.pendingByStage,
    computed_signals: signals,
  };

  const prompt = `You are a finance analyst reviewing accounts-payable data for a South African company (currency ZAR, standard VAT 15%).
Credit notes are negative amounts and reduce spend.
Using ONLY the facts below, write concise, specific insights. Quote numbers from the facts; do not invent any.
- summary: 2-3 sentences for a finance manager.
- trends: spending trends over time and approval-flow trends.
- anomalies: unusual amounts, VAT irregularities, possible duplicates, backlogs. Include every item from computed_signals.anomalies that matters.
- spending: where the money goes (vendor concentration, credit notes).
- recommendations: 2-4 practical actions.
Each list item is one sentence. Empty list if nothing applies.

FACTS (JSON):
${JSON.stringify(facts)}`;

  try {
    const ai = await generateJson<Omit<Insights, "source">>([{ text: prompt }], insightSchema, 40_000);
    const clean = (a: unknown) => (Array.isArray(a) ? a.filter((x) => typeof x === "string").slice(0, 12) : []);
    return {
      source: "ai",
      summary: typeof ai.summary === "string" ? ai.summary : fallback.summary,
      trends: clean(ai.trends),
      anomalies: clean(ai.anomalies),
      spending: clean(ai.spending),
      recommendations: clean(ai.recommendations),
    };
  } catch (e) {
    console.error("AI insights failed", e);
    return fallback;
  }
}
