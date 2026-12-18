import { useQuery } from "@tanstack/react-query";
import { format, addMonths, subMonths } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { ALL_PORTAL_SITES, type PortalBooking, type PortalJob, type PortalSite } from "@/lib/customer-portal";
import { jobBelongsToPortalSites, historicalJobWeighbridgeTickets } from "@/lib/historical-invoices";
import { groupPortalInvoices, portalInvoiceJob, withInvoicePayments, type PortalInvoice } from "@/lib/portal-invoices";
import { fetchInvoicePayments } from "@/lib/historical-invoice-payments";
import { fetchLinkedWeighbridgeTickets } from "@/lib/invoice-weighbridge-tickets";

const SITE_COLUMNS = "id, site_name, broker_subclient, data_hub_customer, data_hub_site, data_hub_site_2, data_hub_site_3, data_hub_site_4, data_hub_site_5, load_report_type";
const JOB_COLUMNS = "id, source, job_number, job_date, customer, account_code, site, postcode, movement_type, job_type, container_type, waste_description, ewc, weight_t, vehicle_registration, category, driver, tipping_location, order_number_override, invoice_number, invoice_ref, linked_skip_job, raw";
const PAGE = 1000;
const MAX_JOBS = 20000;

async function pagedJobs(apply: (query: any) => any, fromDate: string, toDate: string) {
  const rows: PortalJob[] = [];
  for (let from = 0; ; from += PAGE) {
    let query: any = supabase
      .from("data_hub_jobs")
      .select(JOB_COLUMNS)
      .gte("job_date", fromDate)
      .lte("job_date", toDate)
      .order("job_date", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    query = apply(query);
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...((data ?? []) as PortalJob[]));
    if (!data || data.length < PAGE) return rows;
    if (rows.length >= MAX_JOBS) throw new Error("This site has too much activity to show together. Choose one site or a shorter report period.");
  }
}

async function fetchBookings(siteIds: string[]) {
  if (!siteIds.length) return [] as PortalBooking[];
  const rows: PortalBooking[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("bookings")
      .select("id, booking_reference, customer_id, site_id, collection_date, collection_time_slot, container_type, waste_type, quantity, status, special_instructions, created_at, service_type, po_number")
      .in("site_id", siteIds)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as PortalBooking[]));
    if (!data || data.length < PAGE) return rows;
    if (rows.length >= 10000) throw new Error("Your booking history is too large to load together. Please contact the office.");
  }
}

export interface CustomerPortalSnapshot {
  sites: PortalSite[];
  selectedSites: PortalSite[];
  jobs: PortalJob[];
  reportJobs: PortalJob[];
  bookings: PortalBooking[];
  invoices: PortalInvoice[];
}

async function fetchSnapshot(customerId: string, accessibleSiteIds: string[] | undefined, selectedSiteId: string): Promise<CustomerPortalSnapshot> {
  let siteQuery: any = supabase.from("customer_sites").select(SITE_COLUMNS).eq("customer_id", customerId).order("site_name");
  if (accessibleSiteIds) {
    if (!accessibleSiteIds.length) return { sites: [], selectedSites: [], jobs: [], reportJobs: [], bookings: [], invoices: [] };
    siteQuery = siteQuery.in("id", accessibleSiteIds);
  }
  const { data: siteRows, error: siteError } = await siteQuery;
  if (siteError) throw siteError;
  const sites = (siteRows ?? []) as PortalSite[];
  const selectedSites = selectedSiteId === ALL_PORTAL_SITES ? sites : sites.filter((site) => site.id === selectedSiteId);
  if (!selectedSites.length) return { sites, selectedSites, jobs: [], reportJobs: [], bookings: [], invoices: [] };

  const fromDate = format(subMonths(new Date(), 12), "yyyy-MM-dd");
  const toDate = format(addMonths(new Date(), 12), "yyyy-MM-dd");
  const siteNames = Array.from(new Set(selectedSites.flatMap((site) => [site.data_hub_site, site.data_hub_site_2, site.data_hub_site_3, site.data_hub_site_4, site.data_hub_site_5]).filter(Boolean) as string[]));
  const customerNames = Array.from(new Set(selectedSites.map((site) => site.data_hub_customer).filter(Boolean) as string[]));
  const batches = await Promise.all([
    siteNames.length ? pagedJobs((query) => query.in("site", siteNames), fromDate, toDate) : Promise.resolve([]),
    customerNames.length ? pagedJobs((query) => query.in("customer", customerNames).is("site", null), fromDate, toDate) : Promise.resolve([]),
  ]);
  const seen = new Set<string>();
  const jobs = batches.flat().filter((job) => !seen.has(job.id) && seen.add(job.id) && jobBelongsToPortalSites(job, selectedSites));
  const reportJobs = jobs.filter((job) => !(job.source === "midweigh" && String(job.linked_skip_job ?? "").trim()));
  const bookings = await fetchBookings(selectedSites.map((site) => site.id));
  const linkedTickets = await fetchLinkedWeighbridgeTickets(
    jobs.filter((job) => job.source === "skiptrak" && historicalJobWeighbridgeTickets(job, job.raw).length === 0).map((job) => job.job_number),
  );
  const groupedInvoices = groupPortalInvoices(jobs.filter((job) => job.invoice_number).map((job) => ({
    invoice_number: job.invoice_number as string,
    job: portalInvoiceJob(job, linkedTickets.get(job.job_number) ?? []),
  })));
  const invoices = withInvoicePayments(groupedInvoices, await fetchInvoicePayments(groupedInvoices.map((invoice) => invoice.invoice)));
  return { sites, selectedSites, jobs, reportJobs, bookings, invoices };
}

export function useCustomerPortalData(customerId: string | null | undefined, accessibleSiteIds: string[] | undefined, selectedSiteId: string) {
  const accessKey = accessibleSiteIds ? [...accessibleSiteIds].sort().join(",") : "all-customer-sites";
  const query = useQuery({
    queryKey: ["customer-portal-v2", customerId, accessKey, selectedSiteId],
    enabled: !!customerId,
    queryFn: () => fetchSnapshot(customerId as string, accessibleSiteIds, selectedSiteId),
  });
  const empty: CustomerPortalSnapshot = { sites: [], selectedSites: [], jobs: [], reportJobs: [], bookings: [], invoices: [] };
  return { ...query, data: query.data ?? empty, hasLoaded: !!query.data };
}
