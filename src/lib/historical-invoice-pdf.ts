import jsPDF from "jspdf";
import { fmtDate, money } from "./finance";
import { hexToRgb, resolveTemplate, type InvoiceTemplate } from "./invoice-template";
import type { CompanyBranding } from "./invoice-pdf";
import {
  historicalInvoiceTotals,
  historicalJobDescription,
  historicalJobTonnes,
  type HistoricalInvoiceJob,
} from "./historical-invoices";

const M = 14;

function imageFormat(src: string): "PNG" | "JPEG" {
  return /^data:image\/jpe?g|\.jpe?g($|\?)/i.test(src) ? "JPEG" : "PNG";
}

const unique = (values: (string | null | undefined)[]) =>
  Array.from(new Set(values.filter((v): v is string => !!v && !!v.trim())));

/**
 * Copy of an invoice raised outside the portal, rebuilt from the Skiptrak and
 * Midweigh jobs that carry its number. Net comes from the recorded job charges;
 * VAT is worked out at the standard rate.
 */
export function buildHistoricalInvoicePdf(
  invoiceNumber: string,
  jobs: HistoricalInvoiceJob[],
  company: CompanyBranding,
  template?: InvoiceTemplate | null,
  /** "copy" is the staff reprint; "report" and "customer" are for the customer portal (a report, or an invoice copy). */
  kind: "copy" | "report" | "customer" = "copy",
): jsPDF {
  const report = kind === "report";
  const t = resolveTemplate(template);
  const accent = hexToRgb(t.invoice_accent_color);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const totals = historicalInvoiceTotals(jobs);

  let y = 18;
  let logoBottom = 0;
  const logo = t.invoice_show_logo
    ? t.invoice_logo_url || (company.brand_logo_url?.startsWith("data:") ? company.brand_logo_url : null)
    : null;
  if (logo) {
    try {
      const w = Number(t.invoice_logo_width_mm) || 40;
      const props = doc.getImageProperties(logo);
      const h = (props.height / props.width) * w;
      doc.addImage(logo, imageFormat(logo), M, 12, w, h);
      logoBottom = 12 + h;
    } catch {
      /* ignore unreadable logo */
    }
  }

  doc.setFont("helvetica", "bold");
  if (!logo) {
    doc.setFontSize(18);
    doc.text(company.company_name || "Invoice", M, y);
  }
  doc.setFontSize(20);
  doc.setTextColor(accent[0], accent[1], accent[2]);
  doc.text(report ? "INVOICE REPORT" : "INVOICE", pageW - M, y, { align: "right" });
  if (!report) {
    doc.setFontSize(9);
    doc.text("COPY", pageW - M, y + 5, { align: "right" });
  }
  doc.setTextColor(0, 0, 0);

  y = Math.max(24, logoBottom + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  [
    logo ? company.company_name || "" : "",
    ...(company.registered_address || "").split("\n").filter(Boolean),
    company.telephone ? `Tel: ${company.telephone}` : "",
    company.email || "",
    company.vat_number ? `VAT No: ${company.vat_number}` : "",
    company.company_registration_number ? `Company No: ${company.company_registration_number}` : "",
  ]
    .filter(Boolean)
    .forEach((l) => {
      doc.text(String(l), M, y);
      y += 4;
    });

  const dates = jobs.map((j) => j.job_date).filter((d): d is string => !!d).sort();
  const refs = unique(jobs.map((j) => j.invoice_ref)).filter((r) => r.toUpperCase() !== invoiceNumber.toUpperCase());
  const orders = unique(jobs.map((j) => j.order_no));
  let metaY = 32;
  const meta: [string, string][] = [["Invoice No", invoiceNumber]];
  if (dates.length) {
    meta.push([
      "Jobs dated",
      dates[0] === dates[dates.length - 1] ? fmtDate(dates[0]) : `${fmtDate(dates[0])} – ${fmtDate(dates[dates.length - 1])}`,
    ]);
  }
  if (orders.length === 1) meta.push(["PO number", orders[0]]);
  if (refs.length) meta.push(["Recorded as", refs.slice(0, 3).join(", ") + (refs.length > 3 ? "…" : "")]);
  doc.setFontSize(9);
  meta.forEach(([k, v]) => {
    doc.setFont("helvetica", "normal");
    doc.text(`${k}:`, pageW - M - 62, metaY);
    doc.setFont("helvetica", "bold");
    doc.text(String(v), pageW - M, metaY, { align: "right" });
    metaY += 5;
  });

  y = Math.max(y, metaY) + 6;
  doc.setDrawColor(accent[0], accent[1], accent[2]);
  doc.setLineWidth(0.5);
  doc.line(M, y, pageW - M, y);
  doc.setLineWidth(0.2);
  y += 7;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(report ? "Customer" : "Invoice to", M, y);
  y += 5;
  doc.setFont("helvetica", "normal");
  const customers = unique(jobs.map((j) => j.customer));
  const accounts = unique(jobs.map((j) => j.account_code));
  [...customers, accounts.length ? `Account: ${accounts.join(", ")}` : ""].filter(Boolean).forEach((l) => {
    doc.text(String(l), M, y);
    y += 4.5;
  });
  y += 6;

  const col = { date: M, job: 33, desc: 58, po: 132, wt: 174, net: pageW - M };
  const header = () => {
    doc.setFillColor(accent[0], accent[1], accent[2]);
    doc.rect(M - 2, y - 4.5, pageW - 2 * M + 4, 7, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text("Date", col.date, y);
    doc.text("Job / ticket", col.job, y);
    doc.text("Description", col.desc, y);
    doc.text("PO", col.po, y);
    doc.text("Tonnes", col.wt, y, { align: "right" });
    doc.text("Net", col.net, y, { align: "right" });
    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    y += 7;
  };
  header();

  jobs.forEach((j, i) => {
    const desc = doc.splitTextToSize(historicalJobDescription(j) || "—", 70) as string[];
    const po = doc.splitTextToSize(j.order_no || "", 24) as string[];
    const rowH = Math.max(5.5, Math.max(desc.length, po.length) * 4 + 1.5);
    if (y + rowH > pageH - 22) {
      doc.addPage();
      y = 20;
      header();
    }
    if (i % 2 === 1) {
      doc.setFillColor(246, 247, 249);
      doc.rect(M - 2, y - 4, pageW - 2 * M + 4, rowH, "F");
    }
    doc.text(fmtDate(j.job_date), col.date, y);
    doc.text(`${j.source === "midweigh" ? "MW" : "ST"} ${j.job_number}`, col.job, y);
    doc.text(desc, col.desc, y);
    doc.text(po, col.po, y);
    const tonnes = historicalJobTonnes(j);
    doc.text(tonnes == null ? "" : tonnes.toFixed(3), col.wt, y, { align: "right" });
    doc.text(j.net == null ? "—" : money(j.net), col.net, y, { align: "right" });
    y += rowH;
  });

  if (y > pageH - 60) {
    doc.addPage();
    y = 20;
  }
  y += 2;
  doc.setDrawColor(210);
  doc.line(120, y, pageW - M, y);
  y += 6;
  const totalRow = (label: string, value: string, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(bold ? 10.5 : 9);
    if (bold) doc.setTextColor(accent[0], accent[1], accent[2]);
    doc.text(label, pageW - M - 42, y, { align: "right" });
    doc.text(value, pageW - M, y, { align: "right" });
    doc.setTextColor(0, 0, 0);
    y += bold ? 7 : 5.5;
  };
  totalRow("Subtotal (net)", money(totals.net));
  totalRow(`VAT @ ${totals.vatRate}%`, money(totals.vat));
  totalRow("Total", money(totals.gross), true);

  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(90);
  const notes = [
    kind !== "copy"
      ? `${report ? "Report" : "Copy"} produced on ${new Date().toLocaleDateString("en-GB")} listing the skip (ST) and weighbridge (MW) jobs on invoice ${invoiceNumber} for your sites.`
      : `Copy invoice produced on ${new Date().toLocaleDateString("en-GB")} from the Skiptrak (ST) and Midweigh (MW) job records carrying invoice number ${invoiceNumber}.`,
    `Net amounts are the charges recorded on each job; VAT is calculated at ${totals.vatRate}%. The original invoice remains the definitive record.`,
    totals.unpriced ? `${totals.unpriced} job${totals.unpriced === 1 ? " has" : "s have"} no recorded charge and ${totals.unpriced === 1 ? "is" : "are"} not included in the totals.` : "",
  ].filter(Boolean);
  notes.forEach((n) => {
    const wrapped = doc.splitTextToSize(n, pageW - 2 * M) as string[];
    doc.text(wrapped, M, y);
    y += wrapped.length * 4 + 1;
  });
  doc.setTextColor(0, 0, 0);

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(130);
    doc.text(`Invoice ${invoiceNumber} — ${report ? "report" : "copy"} — page ${p} of ${pages}`, pageW - M, pageH - 10, { align: "right" });
    doc.setTextColor(0, 0, 0);
  }
  return doc;
}
