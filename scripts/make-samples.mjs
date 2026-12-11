// Generates fictional sample documents in ./samples for testing uploads.
// Usage: node scripts/make-samples.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";

mkdirSync("samples", { recursive: true });

function doc({ file, title, vendor, vendorAddr, vat, number, date, lines, vatRate = 0.15, note }) {
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  pdf.setFontSize(20).text(vendor, 40, 60);
  pdf.setFontSize(9).text([vendorAddr, `VAT No: ${vat}`], 40, 78);
  pdf.setFontSize(22).text(title, 555, 60, { align: "right" });
  pdf.setFontSize(10).text([`${title} No: ${number}`, `Date: ${date}`], 555, 80, { align: "right" });
  pdf.text(["Bill to:", "DocFlow Demo (Pty) Ltd", "1 Demo Street, Cape Town, 8001"], 40, 130);
  const net = lines.reduce((s, l) => s + l[1] * l[2], 0);
  const tax = Math.round(net * vatRate * 100) / 100;
  const fmt = (n) => `R ${n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  autoTable(pdf, {
    startY: 180,
    head: [["Description", "Qty", "Unit price", "Amount"]],
    body: lines.map(([d, q, p]) => [d, q, fmt(p), fmt(q * p)]),
    foot: [
      ["", "", "Subtotal", fmt(net)],
      ["", "", `VAT (${vatRate * 100}%)`, fmt(tax)],
      ["", "", "TOTAL", fmt(net + tax)],
    ],
    theme: "striped",
  });
  if (note) pdf.setFontSize(10).text(note, 40, pdf.lastAutoTable.finalY + 30);
  writeFileSync(`samples/${file}`, Buffer.from(pdf.output("arraybuffer")));
  console.log(`samples/${file}  total ${fmt(net + tax)}`);
}

doc({
  file: "invoice-acme-INV-1001.pdf", title: "TAX INVOICE", vendor: "Acme Office Supplies",
  vendorAddr: "12 Long Street, Cape Town", vat: "4123456789", number: "INV-1001", date: "2026-10-14",
  lines: [["A4 paper (box)", 10, 450], ["Toner cartridge", 4, 1200]],
});
doc({
  file: "duplicate-number-inv-1001.pdf", title: "TAX INVOICE", vendor: "Acme Office Supplies",
  vendorAddr: "12 Long Street, Cape Town", vat: "4123456789", number: "inv 1001", date: "2026-10-20",
  lines: [["Stapler", 3, 95]], note: "Same invoice number written differently: should be blocked as a duplicate.",
});
doc({
  file: "credit-note-acme-CN-0007.pdf", title: "CREDIT NOTE", vendor: "Acme Office Supplies",
  vendorAddr: "12 Long Street, Cape Town", vat: "4123456789", number: "CN-0007", date: "2026-10-28",
  lines: [["Returned toner cartridge", 1, 1200]], note: "Credit against invoice INV-1001.",
});
doc({
  file: "invoice-globex-GX-5520.pdf", title: "TAX INVOICE", vendor: "Globex Cloud Services",
  vendorAddr: "88 Rivonia Road, Sandton", vat: "4987654321", number: "GX-5520", date: "2026-11-03",
  lines: [["Cloud hosting - November", 1, 8400], ["Support plan", 1, 1500]],
});
doc({
  file: "invoice-globex-GX-5601-large.pdf", title: "TAX INVOICE", vendor: "Globex Cloud Services",
  vendorAddr: "88 Rivonia Road, Sandton", vat: "4987654321", number: "GX-5601", date: "2026-12-02",
  lines: [["Cloud hosting - December", 1, 8400], ["Data migration project", 1, 52000]],
  note: "Unusually large invoice: should show up as an anomaly in AI insights.",
});
doc({
  file: "invoice-initech-wrong-vat.pdf", title: "TAX INVOICE", vendor: "Initech Consulting",
  vendorAddr: "5 Bree Street, Cape Town", vat: "4555000111", number: "IT-2026-044", date: "2026-11-18",
  lines: [["Consulting hours", 12, 950]], vatRate: 0.14,
  note: "VAT charged at 14%: should show up as a VAT anomaly.",
});

// Not an invoice: should be rejected by AI classification
{
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  pdf.setFontSize(22).text("QUOTATION", 40, 60);
  pdf.setFontSize(11).text([
    "Quote No: Q-3310   Valid for 30 days",
    "Acme Office Supplies",
    "",
    "Proposed: 20 ergonomic chairs at R 3,200 each = R 64,000 excl. VAT.",
    "This is a quotation only and is not a request for payment.",
  ], 40, 100);
  writeFileSync("samples/quotation-not-an-invoice.pdf", Buffer.from(pdf.output("arraybuffer")));
  console.log("samples/quotation-not-an-invoice.pdf  (should be rejected)");
}

writeFileSync("samples/not-allowed.txt", "Plain text files are not accepted.\n");
console.log("samples/not-allowed.txt  (wrong file type, should be rejected)");
