import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { NextResponse } from "next/server";
import { assertRole, HttpError } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TIME_ZONE } from "@/lib/format";
import { describeFilters, getReportData, parseFilters, type ReportData } from "@/lib/reports";
import { STAGE_LABEL } from "@/lib/roles";

export const runtime = "nodejs";

const fmt = (n: number) =>
  new Intl.NumberFormat("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const typeLabel = (t: string) => (t === "credit_note" ? "Credit note" : "Invoice");

export async function GET(req: Request) {
  try {
    await assertRole(); // every role, including Viewer, may export reports
    const url = new URL(req.url);
    const filters = parseFilters(url.searchParams);
    const format = url.searchParams.get("format");
    const supabase = await createClient();
    const data = await getReportData(supabase, filters);
    const stamp = new Date().toISOString().slice(0, 10);
    const subtitle = describeFilters(filters);

    if (format === "xlsx") {
      const buf = await buildExcel(data, subtitle);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="docflow-report-${stamp}.xlsx"`,
        },
      });
    }
    if (format === "pdf") {
      const buf = buildPdf(data, subtitle);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="docflow-report-${stamp}.pdf"`,
        },
      });
    }
    return NextResponse.json({ error: "format must be pdf or xlsx" }, { status: 400 });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("Export failed", e);
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}

async function buildExcel(data: ReportData, subtitle: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "DocFlow";
  wb.created = new Date();
  const money = "#,##0.00;[Red]-#,##0.00";

  const addSheet = (name: string, columns: { header: string; key: string; width?: number; money?: boolean }[], rows: object[]) => {
    const ws = wb.addWorksheet(name);
    ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 16, style: c.money ? { numFmt: money } : {} }));
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3A68" } };
    rows.forEach((r) => ws.addRow(r));
    ws.views = [{ state: "frozen", ySplit: 1 }];
    return ws;
  };

  const s = data.summary;
  const summary = wb.addWorksheet("Summary");
  summary.addRow(["DocFlow report"]).font = { bold: true, size: 14 };
  summary.addRow([subtitle]);
  summary.addRow([`Generated ${new Date().toLocaleString("en-ZA", { timeZone: TIME_ZONE })}`]);
  summary.addRow([]);
  const lines: [string, number][] = [
    ["Documents", s.documents],
    ["Invoices", s.invoiceCount],
    ["Credit notes", s.creditCount],
    ["Invoice total", s.invoiceTotal],
    ["Credit note total (negative)", s.creditTotal],
    ["Net spend incl. VAT", s.netTotal],
    ["VAT", s.vatTotal],
    ["Net spend excl. VAT", s.netExVat],
  ];
  lines.forEach(([k, v], i) => {
    const row = summary.addRow([k, v]);
    if (i >= 3) row.getCell(2).numFmt = money;
  });
  summary.getColumn(1).width = 32;
  summary.getColumn(2).width = 18;

  addSheet("Spend by month", [
    { header: "Month", key: "month" },
    { header: "Documents", key: "count" },
    { header: "Credit notes", key: "credits", money: true },
    { header: "VAT", key: "vat", money: true },
    { header: "Net spend", key: "total", money: true },
  ], data.monthly);

  addSheet("Vendors", [
    { header: "Vendor", key: "vendor", width: 30 },
    { header: "Invoices", key: "invoices" },
    { header: "Credit notes", key: "credits" },
    { header: "Largest", key: "largest", money: true },
    { header: "VAT", key: "vat", money: true },
    { header: "Net spend", key: "total", money: true },
  ], data.vendors);

  addSheet("Approval status", [
    { header: "Status", key: "status" },
    { header: "Documents", key: "count" },
    { header: "Net value", key: "total", money: true },
  ], data.statuses);

  addSheet("VAT report", [
    { header: "Date", key: "date", width: 12 },
    { header: "Vendor", key: "vendor", width: 28 },
    { header: "Number", key: "number", width: 18 },
    { header: "Type", key: "type" },
    { header: "Status", key: "status" },
    { header: "Net", key: "net", money: true },
    { header: "VAT", key: "vat", money: true },
    { header: "VAT rate %", key: "rate" },
    { header: "Total", key: "total", money: true },
  ], data.vatRows.map((r) => ({ ...r, type: typeLabel(r.type) })));

  return wb.xlsx.writeBuffer();
}

function buildPdf(data: ReportData, subtitle: string) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const brand: [number, number, number] = [31, 58, 104];
  let y = 40;

  doc.setFontSize(18).setTextColor(...brand).text("DocFlow report", 40, y);
  y += 18;
  doc.setFontSize(9).setTextColor(90).text(subtitle, 40, y, { maxWidth: 760 });
  y += 12;
  doc.text(`Generated ${new Date().toLocaleString("en-ZA", { timeZone: TIME_ZONE })} · amounts in ZAR · credit notes shown as negative`, 40, y);
  y += 16;

  const s = data.summary;
  const section = (title: string, head: string[], body: (string | number)[][], foot?: (string | number)[]) => {
    autoTable(doc, {
      startY: y,
      head: [[{ content: title, colSpan: head.length, styles: { fillColor: [240, 243, 248], textColor: brand, fontSize: 11 } }], head],
      body: body.map((r) => r.map((c) => (typeof c === "number" ? fmt(c) : c))),
      foot: foot ? [foot.map((c) => (typeof c === "number" ? fmt(c) : c))] : undefined,
      theme: "grid",
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: brand },
      footStyles: { fillColor: [230, 230, 230], textColor: 20, fontStyle: "bold" },
      margin: { left: 40, right: 40 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  };

  section("Summary", ["Documents", "Invoices", "Invoice total", "Credit notes", "Credit total", "VAT", "Net excl. VAT", "Net incl. VAT"], [
    [String(s.documents), String(s.invoiceCount), s.invoiceTotal, String(s.creditCount), s.creditTotal, s.vatTotal, s.netExVat, s.netTotal],
  ]);
  section("Spend summary by month", ["Month", "Documents", "Credit notes", "VAT", "Net spend"],
    data.monthly.map((m) => [m.month, String(m.count), m.credits, m.vat, m.total]),
    ["Total", String(s.documents), s.creditTotal, s.vatTotal, s.netTotal]);
  section("Vendor analysis", ["Vendor", "Invoices", "Credit notes", "Largest", "VAT", "Net spend"],
    data.vendors.map((v) => [v.vendor, String(v.invoices), String(v.credits), v.largest, v.vat, v.total]));
  section("Approval status", ["Status", "Documents", "Net value"],
    [
      ...data.statuses.map((x) => [x.status, String(x.count), x.total]),
      ...data.pendingByStage.map((x) => [`  pending at ${STAGE_LABEL[x.stage]}`, String(x.count), ""]),
    ]);
  section("Tax / VAT report", ["Date", "Vendor", "Number", "Type", "Status", "Net", "VAT", "Rate %", "Total"],
    data.vatRows.map((r) => [r.date ?? "", r.vendor ?? "", r.number ?? "", typeLabel(r.type), r.status, r.net, r.vat, r.rate.toFixed(1), r.total]),
    ["Total", "", "", "", "", s.netExVat, s.vatTotal, "", s.netTotal]);

  return doc.output("arraybuffer");
}
