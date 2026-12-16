import type jsPDF from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { toDataUrl } from "@/lib/brand-logo";
import { buildHistoricalInvoicePdf } from "@/lib/historical-invoice-pdf";
import type { HistoricalInvoiceJob } from "@/lib/historical-invoices";

let letterhead: Promise<{ company: any; template: any }> | null = null;

/** Company details and invoice look printed on a customer's copy; bank details are never included. */
function fetchInvoiceLetterhead() {
  letterhead ??= (async () => {
    const { data, error } = await (supabase as any).rpc("get_invoice_letterhead");
    if (error) throw error;
    const company = { ...(data?.company ?? {}) };
    if (company.brand_logo_url) company.brand_logo_url = await toDataUrl(company.brand_logo_url).catch(() => null);
    return { company, template: data?.template ?? {} };
  })().catch((e) => {
    letterhead = null;
    throw e;
  });
  return letterhead;
}

/**
 * The customer's copy of an invoice, built from the jobs they can see, on the company letterhead.
 * `customerName` is the customer's account name as the portal shows it.
 */
export async function portalInvoicePdf(
  invoice: string,
  jobs: HistoricalInvoiceJob[],
  kind: "report" | "customer" = "customer",
  customerName?: string | null,
): Promise<jsPDF> {
  const { company, template } = await fetchInvoiceLetterhead().catch(() => ({ company: {}, template: {} }));
  const branding = company.company_name ? company : { ...company, company_name: "Clews Recycling Ltd" };
  return buildHistoricalInvoicePdf(invoice, jobs, branding, template, kind, customerName);
}
