import type jsPDF from "jspdf";
import { fetchCompanyBranding, fetchFinanceSettings } from "@/lib/invoice-service";
import { buildHistoricalInvoicePdf } from "@/lib/historical-invoice-pdf";
import type { HistoricalInvoiceJob } from "@/lib/historical-invoices";

/**
 * The customer's copy of an invoice, built from the jobs they can see.
 * Customers cannot read the company profile or invoice design, so it falls back to the plain company name.
 */
export async function portalInvoicePdf(
  invoice: string,
  jobs: HistoricalInvoiceJob[],
  kind: "report" | "customer" = "customer",
): Promise<jsPDF> {
  const [company, settings] = await Promise.all([
    fetchCompanyBranding().catch(() => ({})),
    fetchFinanceSettings().catch(() => ({})),
  ]);
  const branding = (company as any).company_name ? company : { ...company, company_name: "Clews Recycling Ltd" };
  return buildHistoricalInvoicePdf(invoice, jobs, branding as any, settings as any, kind);
}
