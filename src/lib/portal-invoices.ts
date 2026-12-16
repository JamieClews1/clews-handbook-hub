// Customer portal invoices: invoiced jobs for the customer's own sites, grouped by invoice number.
import { jobCharges } from "@/lib/portal-job-charges";
import { historicalInvoiceTotals, type HistoricalInvoiceJob } from "@/lib/historical-invoices";

export const PORTAL_INVOICE_JOB_COLUMNS =
  "id, source, job_number, job_date, customer, account_code, site, postcode, movement_type, job_type, container_type, waste_description, ewc, weight_t, order_number_override, invoice_number, invoice_ref, raw";

/** A stored job row as the customer-facing invoice line (charges and order number from the uploaded row). */
export function portalInvoiceJob(j: any): HistoricalInvoiceJob {
  const charges = jobCharges(j.raw);
  const rawOrder = j.raw && typeof j.raw === "object" ? String(j.raw["Order No"] ?? "").trim() : "";
  return {
    id: j.id,
    source: j.source,
    job_number: j.job_number,
    job_date: j.job_date,
    customer: j.customer,
    account_code: j.account_code,
    site: j.site,
    postcode: j.postcode,
    movement_type: j.movement_type,
    job_type: j.job_type,
    container_type: j.container_type,
    waste_description: j.waste_description,
    ewc: j.ewc,
    weight_t: j.weight_t,
    order_no: (j.order_number_override ?? "").trim() || rawOrder || null,
    net: charges.total ?? (charges.haulage != null ? charges.haulage + (charges.added ?? 0) : null),
    invoice_ref: j.invoice_ref,
  };
}

export interface PortalInvoice {
  invoice: string;
  jobs: HistoricalInvoiceJob[];
  from: string | null;
  to: string | null;
  customers: string[];
  sites: string[];
  orderNos: string[];
  totals: ReturnType<typeof historicalInvoiceTotals>;
}

const uniq = (values: (string | null | undefined)[]) =>
  Array.from(new Set(values.map((v) => (v ?? "").trim()).filter(Boolean)));

/** One entry per invoice number, newest invoice first; jobs inside run oldest first. */
export function groupPortalInvoices(rows: { invoice_number: string; job: HistoricalInvoiceJob }[]): PortalInvoice[] {
  const byInvoice = new Map<string, HistoricalInvoiceJob[]>();
  for (const r of rows) {
    if (!r.invoice_number) continue;
    const list = byInvoice.get(r.invoice_number) ?? [];
    list.push(r.job);
    byInvoice.set(r.invoice_number, list);
  }
  const invoices = Array.from(byInvoice, ([invoice, jobs]) => {
    jobs.sort((a, b) => (a.job_date ?? "").localeCompare(b.job_date ?? "") || a.job_number.localeCompare(b.job_number, undefined, { numeric: true }));
    const dates = jobs.map((j) => j.job_date).filter(Boolean) as string[];
    return {
      invoice,
      jobs,
      from: dates[0] ?? null,
      to: dates[dates.length - 1] ?? null,
      customers: uniq(jobs.map((j) => j.customer)),
      sites: uniq(jobs.map((j) => j.site)),
      orderNos: uniq(jobs.map((j) => j.order_no)),
      totals: historicalInvoiceTotals(jobs),
    };
  });
  return invoices.sort((a, b) => (b.to ?? "").localeCompare(a.to ?? "") || b.invoice.localeCompare(a.invoice, undefined, { numeric: true }));
}
