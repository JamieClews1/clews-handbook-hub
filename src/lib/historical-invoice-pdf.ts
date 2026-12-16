import { jsPDF } from "jspdf";
import { fmtDate, money } from "./finance";
import { hexToRgb, resolveTemplate, type InvoiceTemplate } from "./invoice-template";
import type { CompanyBranding } from "./invoice-pdf";
import {
  historicalInvoiceChargeBreakdown,
  historicalInvoiceTotals,
  historicalJobDescription,
  historicalJobTonnes,
  historicalJobWasteCostPerTonne,
  type HistoricalInvoiceJob,
} from "./historical-invoices";

const M = 14;

const unique = (values: (string | null | undefined)[]) =>
  Array.from(new Set(values.filter((v): v is string => !!v && !!v.trim())));

/** The company's usual details for the top of an invoice: name, addresses, contact, VAT and company number. */
export function companyLetterheadLines(company: CompanyBranding, withName: boolean): string[] {
  const oneLine = (v?: string | null) => (v || "").split("\n").map((s) => s.trim()).filter(Boolean);
  const trading = oneLine(company.operational_address);
  const registered = oneLine(company.registered_address);
  const same = trading.join(" ").toLowerCase() === registered.join(" ").toLowerCase();
  return [
    withName ? company.company_name || "" : "",
    ...(trading.length ? trading : registered),
    trading.length && registered.length && !same ? `Registered office: ${registered.join(", ")}` : "",
    company.telephone ? `Tel: ${company.telephone}` : "",
    company.email || "",
    company.website || "",
    company.vat_number ? `VAT No: ${company.vat_number}` : "",
    company.company_registration_number ? `Company No: ${company.company_registration_number}` : "",
  ].filter(Boolean);
}

/** Who the invoice is for: account name first, then the names, accounts and sites recorded on its jobs. */
export function invoiceCustomerDetails(jobs: HistoricalInvoiceJob[], customerName?: string | null) {
  const name = (customerName ?? "").trim();
  const recorded = unique(jobs.map((j) => j.customer?.trim())).filter((c) => c.toLowerCase() !== name.toLowerCase());
  return {
    customers: name ? [name, ...recorded] : recorded,
    accounts: unique(jobs.map((j) => j.account_code?.trim())),
    sites: unique(jobs.map((j) => j.site?.trim())),
  };
}

function imageFormat(src: string): "PNG" | "JPEG" {
  return /^data:image\/jpe?g|\.jpe?g($|\?)/i.test(src) ? "JPEG" : "PNG";
}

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
  /** Account name to print above the names recorded on the jobs (customer portal). */
  customerName?: string | null,
): jsPDF {
  const report = kind === "report";
  const t = resolveTemplate(template);
  const accent = hexToRgb(t.invoice_accent_color);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const totals = historicalInvoiceTotals(jobs);
  const chargeBreakdown = historicalInvoiceChargeBreakdown(jobs);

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
  companyLetterheadLines(company, !!logo)
    .flatMap((l) => doc.splitTextToSize(l, 105) as string[])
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
  const blockTop = y;
  const { customers, accounts, sites } = invoiceCustomerDetails(jobs, customerName);
  [
    ...customers,
    accounts.length ? `Account: ${accounts.join(", ")}` : "",
    ...sites.slice(0, 4).map((s) => `Site: ${s}`),
    sites.length > 4 ? `+ ${sites.length - 4} more sites (see lines below)` : "",
  ]
    .filter(Boolean)
    .flatMap((l) => doc.splitTextToSize(l, 95) as string[])
    .forEach((l) => {
      doc.text(String(l), M, y);
      y += 4.5;
    });

  // Customer order numbers sit beside the customer, however many the invoice covers.
  const orderX = 120;
  let orderY = blockTop - 5;
  doc.setFont("helvetica", "bold");
  doc.text(orders.length > 1 ? "Customer order numbers" : "Customer order number", orderX, orderY);
  orderY += 5;
  doc.setFont("helvetica", "normal");
  const orderLines = doc.splitTextToSize(orders.length ? orders.join(", ") : "None recorded", pageW - M - orderX) as string[];
  const shownOrders = orderLines.slice(0, 6);
  if (orderLines.length > 6) shownOrders.push("… each line below shows its order number");
  shownOrders.forEach((l) => {
    doc.text(l, orderX, orderY);
    orderY += 4.5;
  });
  y = Math.max(y, orderY) + 6;

  const col = { date: M, job: 32, desc: 54, order: 96, haulage: 136, waste: 156, added: 174, net: pageW - M };
  const header = () => {
    doc.setFillColor(accent[0], accent[1], accent[2]);
    doc.rect(M - 2, y - 4.5, pageW - 2 * M + 4, 7, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.text("Date", col.date, y);
    doc.text("Job", col.job, y);
    doc.text("Description / weight", col.desc, y);
    doc.text("PO/Order", col.order, y);
    doc.text("Haulage", col.haulage, y, { align: "right" });
    doc.text("Cost of waste", col.waste, y, { align: "right" });
    doc.text("Added items", col.added, y, { align: "right" });
    doc.text("Net", col.net, y, { align: "right" });
    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.4);
    y += 7;
  };
  header();

  jobs.forEach((j, i) => {
    const tonnes = historicalJobTonnes(j);
    const jobLines = doc.splitTextToSize(`JOB ${j.job_number}`, 20) as string[];
    const desc = doc.splitTextToSize(historicalJobDescription(j) || "—", 38) as string[];
    const orderLines = j.order_no ? doc.splitTextToSize(j.order_no, 24) as string[] : [];
    const costPerTonne = historicalJobWasteCostPerTonne(j);
    const ticketCost = [
      j.weighbridge_tickets.length ? j.weighbridge_tickets.map((ticket) => `WB ${ticket}`).join(", ") : "",
      costPerTonne == null ? "" : `${money(costPerTonne)}/t`,
    ].filter(Boolean).join(" · ");
    // Keep the ticket and cost adjacent, with weight above, within the description column.
    doc.setFont("helvetica", "bold");
    const weightTicketLines = [
      ...(tonnes == null ? [] : [`${tonnes.toFixed(3)} t`]),
      ...(ticketCost ? doc.splitTextToSize(ticketCost, 38) as string[] : []),
    ];
    doc.setFont("helvetica", "normal");
    const detailLineCount = desc.length + weightTicketLines.length;
    const rowH = Math.max(6.5, Math.max(detailLineCount, jobLines.length, orderLines.length) * 3.8 + 2);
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
    doc.text(jobLines, col.job, y);
    doc.text(desc, col.desc, y);
    if (orderLines.length) doc.text(orderLines, col.order, y);
    const detailY = y + desc.length * 3.8;
    if (weightTicketLines.length) {
      doc.setFont("helvetica", "bold");
      doc.setTextColor(accent[0], accent[1], accent[2]);
      doc.text(weightTicketLines, col.desc, detailY);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(0, 0, 0);
    }
    doc.text(j.haulage == null ? "—" : money(j.haulage), col.haulage, y, { align: "right" });
    doc.text(j.waste == null ? "—" : money(j.waste), col.waste, y, { align: "right" });
    doc.text(j.added == null ? "—" : money(j.added), col.added, y, { align: "right" });
    doc.text(j.net == null ? "—" : money(j.net), col.net, y, { align: "right" });
    y += rowH;
  });

  if (y > pageH - 85) {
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
  totalRow("Haulage", money(chargeBreakdown.haulage));
  totalRow("Cost of waste", money(chargeBreakdown.waste));
  totalRow("Added items", money(chargeBreakdown.added));
  if (Math.abs(chargeBreakdown.unsplit) >= 0.01) totalRow("Charges without split", money(chargeBreakdown.unsplit));
  totalRow("Subtotal (net)", money(totals.net));
  totalRow(`VAT @ ${totals.vatRate}%`, money(totals.vat));
  totalRow("Total", money(totals.gross), true);

  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(90);
  const notes = [
    kind !== "copy"
      ? `${report ? "Report" : "Copy"} produced on ${new Date().toLocaleDateString("en-GB")} listing the jobs on invoice ${invoiceNumber} for your sites.`
      : `Copy invoice produced on ${new Date().toLocaleDateString("en-GB")} from the job records carrying invoice number ${invoiceNumber}.`,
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
