import { format } from "date-fns";
import { formatEwc, ewcKey, resolveWasteStream, standardWasteName } from "@/lib/waste-streams";
import { historicalJobTonnes } from "@/lib/historical-invoices";
import { jobCharges } from "@/lib/portal-job-charges";
export { historicalJobTonnes };

export const ALL_PORTAL_SITES = "__all_sites__";

export interface PortalSite {
  id: string;
  site_name: string;
  broker_subclient: string | null;
  data_hub_customer: string | null;
  data_hub_site: string | null;
  data_hub_site_2: string | null;
  data_hub_site_3: string | null;
  data_hub_site_4: string | null;
  data_hub_site_5: string | null;
  load_report_type?: string | null;
}

export interface PortalJob {
  id: string;
  source: string;
  job_number: string;
  job_date: string | null;
  customer: string | null;
  account_code: string | null;
  site: string | null;
  postcode: string | null;
  movement_type: string | null;
  job_type: string | null;
  container_type: string | null;
  waste_description: string | null;
  ewc: string | null;
  weight_t: number | null;
  vehicle_registration: string | null;
  category: string | null;
  driver: string | null;
  tipping_location: string | null;
  order_number_override: string | null;
  invoice_number: string | null;
  invoice_ref: string | null;
  linked_skip_job: string | null;
  raw: Record<string, unknown> | null;
}

export interface PortalBooking {
  id: string;
  booking_reference: string;
  customer_id: string | null;
  site_id: string | null;
  collection_date: string | null;
  collection_time_slot: string | null;
  container_type: string | null;
  waste_type: string | null;
  quantity: number | null;
  status: string;
  special_instructions: string | null;
  created_at: string;
  service_type?: "exchange" | "collection" | "delivery" | "wait_and_load" | null;
  po_number?: string | null;
}

const rawText = (raw: Record<string, unknown> | null, key: string) => {
  const value = raw?.[key];
  return value == null ? "" : String(value).trim();
};

export function portalOrderNumber(job: Pick<PortalJob, "order_number_override" | "raw">): string | null {
  const override = job.order_number_override?.trim();
  if (override) return override;
  for (const key of ["Order No", "Order no", "Order", "order_number", "PO", "Cust Ticket", "Cust. Ticket", "Customer Ticket"]) {
    const value = rawText(job.raw, key);
    if (value && value.toUpperCase() !== "TBC") return value;
  }
  return null;
}

export function portalHasMissingPo(job: Pick<PortalJob, "order_number_override" | "raw">): boolean {
  const override = job.order_number_override?.trim();
  if (override) return override.toUpperCase() === "TBC";
  for (const key of ["Order No", "Order no", "Order", "order_number", "PO", "Cust Ticket", "Cust. Ticket", "Customer Ticket"]) {
    const value = rawText(job.raw, key);
    if (value) return value.toUpperCase() === "TBC";
  }
  return true;
}

function sentenceCase(value: string): string {
  const result = value.trim().toLowerCase().replace(/(^|[\s–—/-])([a-z])/g, (_, prefix, letter) => `${prefix}${letter.toUpperCase()}`);
  return result
    .replace(/\bWeee\b/g, "WEEE")
    .replace(/\bPops\b/g, "POPs")
    .replace(/\bEwc\b/g, "EWC")
    .replace(/\bRoro\b/g, "RoRo");
}

/** Customer wording is presentation-only; stored waste names and operational mappings stay untouched. */
export function portalWaste(job: Pick<PortalJob, "waste_description" | "ewc" | "source"> & { raw?: Record<string, unknown> | null }, includeEwc = true) {
  const productCode = rawText(job.raw, "Product");
  const stream = resolveWasteStream({ name: job.waste_description, ewc: job.ewc, source: job.source, productCode });
  const recorded = standardWasteName(job.waste_description, job.ewc, { source: job.source, productCode });
  const code = formatEwc(job.ewc || stream?.ewc);
  if (!recorded || /^unknown$/i.test(recorded)) {
    return { name: "Waste type to confirm", ewc: code, label: "Waste type to confirm", needsConfirmation: true };
  }
  // The customer review names the familiar customer-facing wording for this code.
  const name = ewcKey(code) === "200301" && /mixed municipal|general waste|mix mun/i.test(`${recorded} ${productCode}`)
    ? "Mixed municipal waste"
    : sentenceCase(recorded);
  return { name, ewc: code, label: includeEwc && code ? `${name} (${code})` : name, needsConfirmation: false };
}

const asLocalDate = (value: string | Date) => {
  if (value instanceof Date) return value;
  const datePart = value.slice(0, 10);
  return new Date(`${datePart}T00:00:00`);
};

export function portalDate(value: string | Date | null | undefined, withWeekday = false): string {
  if (!value) return "Date to confirm";
  const date = asLocalDate(value);
  return Number.isNaN(date.getTime()) ? "Date to confirm" : format(date, withWeekday ? "EEE d MMM yyyy" : "d MMM yyyy");
}

export function portalDateRange(from: string | Date | null | undefined, to: string | Date | null | undefined): string {
  if (!from || !to) return "Choose dates";
  const start = asLocalDate(from);
  const end = asLocalDate(to);
  if (format(start, "yyyy-MM-dd") === format(end, "yyyy-MM-dd")) return format(end, "d MMM yyyy");
  if (start.getFullYear() !== end.getFullYear()) return `${format(start, "d MMM yyyy")} – ${format(end, "d MMM yyyy")}`;
  if (start.getMonth() === end.getMonth()) return `${format(start, "d")} – ${format(end, "d MMM yyyy")}`;
  return `${format(start, "d MMM")} – ${format(end, "d MMM yyyy")}`;
}

export const portalCount = (count: number, word: string, pluralWord = `${word}s`) => `${count} ${count === 1 ? word : pluralWord}`;

export const portalMoney = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value)
    ? "Not available"
    : new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(value);

export const portalTotalTonnes = (value: number) => `${new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)} t`;
export const portalTicketTonnes = (job: Pick<PortalJob, "source" | "weight_t">) => {
  const tonnes = historicalJobTonnes(job);
  return tonnes == null ? "Weight to confirm" : `${new Intl.NumberFormat("en-GB", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(tonnes)} t`;
};

export function portalService(job: Pick<PortalJob, "source" | "movement_type" | "job_type" | "container_type">): string {
  if (job.source === "midweigh") return `Weighbridge · ${(job.movement_type || job.job_type || "inward").toLowerCase()}`;
  return [job.movement_type || job.job_type || "Service", job.container_type].filter(Boolean).join(" · ");
}

export function portalSiteName(siteId: string | null, sites: PortalSite[]): string {
  return sites.find((site) => site.id === siteId)?.site_name ?? "Site to confirm";
}

export function friendlyJobSite(job: Pick<PortalJob, "site">, sites: PortalSite[]): string {
  if (!job.site) return "Weighbridge";
  const match = sites.find((site) => [site.data_hub_site, site.data_hub_site_2, site.data_hub_site_3, site.data_hub_site_4, site.data_hub_site_5].includes(job.site));
  return match?.site_name ?? job.site;
}

export type CustomerBookingStatus = "Booked" | "Date confirmed" | "On the way" | "Done" | "Cancelled";
export function customerBookingStatus(status: string): CustomerBookingStatus {
  if (status === "completed") return "Done";
  if (status === "in_progress") return "On the way";
  if (status === "confirmed" || status === "scheduled") return "Date confirmed";
  if (status === "cancelled") return "Cancelled";
  return "Booked";
}

export function bookingNeedsWaste(booking: Pick<PortalBooking, "waste_type">): boolean {
  return !booking.waste_type?.trim() || /^unknown$/i.test(booking.waste_type.trim());
}

/** A PO total is shown only when every included job has a recorded invoice-style net total. */
export function poChargeSummary(jobs: Pick<PortalJob, "raw">[]) {
  const values = jobs.map((job) => jobCharges(job.raw).total);
  const missing = values.filter((value) => value == null).length;
  const recorded = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  return {
    net: missing === 0 ? Math.round((recorded + Number.EPSILON) * 100) / 100 : null,
    recorded,
    missing,
    label: missing === 0 ? null : missing === jobs.length ? "Net value to confirm" : `${missing} job${missing === 1 ? "" : "s"} need their net value confirmed`,
  };
}

export function bookingStatusClass(status: CustomerBookingStatus): string {
  if (status === "Cancelled") return "border-border bg-muted text-muted-foreground";
  if (status === "Booked") return "border-warning/20 bg-warning-subtle text-warning-text";
  return "border-primary/15 bg-primary-subtle text-foreground";
}
