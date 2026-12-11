import { NextResponse } from "next/server";
import { assertRole, HttpError } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { describeFilters, getReportData, parseFilters } from "@/lib/reports";
import { generateInsights } from "@/lib/insights";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    await assertRole();
    const url = new URL(req.url);
    const filters = parseFilters(url.searchParams);
    const supabase = await createClient();
    const data = await getReportData(supabase, filters);
    const insights = await generateInsights(data, describeFilters(filters));
    return NextResponse.json(insights);
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("Insights failed", e);
    return NextResponse.json({ error: "Could not generate insights" }, { status: 500 });
  }
}
