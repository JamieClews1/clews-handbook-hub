// Invoice numbers recorded against Skiptrak / Midweigh jobs.
// One invoice can cover jobs from both systems, so everything here keys on the
// invoice number alone and never on the source.

export type InvoiceSource = "skiptrak" | "midweigh";

export interface ParsedInvoiceRef {
  /** Primary invoice number used to group jobs. */
  invoice_number: string;
  /** Reference exactly as recorded (tidied spacing only). */
  invoice_ref: string;
}

export interface InvoicePair extends ParsedInvoiceRef {
  job_number: string;
}

const DIRECTIONS = ["INWARD", "OUTWARD"];
const isDirection = (v: unknown) => DIRECTIONS.includes(String(v ?? "").trim().toUpperCase());

/**
 * Reads an invoice reference from an upload cell. Returns null for blanks and
 * for anything without a digit (shifted rows put a haulier name in the column)
 * or that is a date/time.
 */
export function parseInvoiceRef(value: unknown): ParsedInvoiceRef | null {
  if (value == null) return null;
  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    text = Number.isInteger(value) ? String(value) : String(value).replace(/\.0+$/, "");
  } else {
    text = String(value).replace(/\s+/g, " ").trim();
    if (/^\d+\.0+$/.test(text)) text = text.replace(/\.0+$/, "");
  }
  if (!text || !/\d/.test(text)) return null;
  if (/\d{1,2}\/\d{1,2}\/\d{2,4}/.test(text) || /\d{1,2}:\d{2}/.test(text)) return null;

  const first = text.split("/")[0].trim();
  let primary = /\d/.test(first) ? first : text;
  const proForma = primary.match(/^pro\s*-?\s*(?:forma)?\s*-?\s*(\d+)$/i);
  primary = proForma ? `PRO ${proForma[1]}` : primary.toUpperCase();
  return { invoice_number: primary, invoice_ref: text };
}

const MIDWEIGH_SHIFT_CHAIN = ["EWC Desc", "Job Type", "Time", "INV", "Haulier", "In / Out", "Container", "Skip job"];

/**
 * Some Midweigh rows export with no EWC description, which slides every later
 * cell one column to the left (direction ends up under "Haulier", the invoice
 * number under "Time"). Puts those cells back under their own headings.
 * Only applies to the layout that includes the INV column.
 */
export function realignShiftedMidweighRow<T extends Record<string, unknown>>(row: T): T {
  if (!("INV" in row)) return row;
  if (isDirection(row["In / Out"]) || !isDirection(row["Haulier"])) return row;
  const out: Record<string, unknown> = { ...row };
  for (let i = MIDWEIGH_SHIFT_CHAIN.length - 1; i > 0; i--) {
    out[MIDWEIGH_SHIFT_CHAIN[i]] = row[MIDWEIGH_SHIFT_CHAIN[i - 1]] ?? null;
  }
  out[MIDWEIGH_SHIFT_CHAIN[0]] = null;
  // The newer layout ends with the customer's order number, which slides under "Skip job".
  const orderHeading = Object.keys(row).find((key) => /^(order\s*\/\s*po|po\s*\/\s*order)/i.test(key.trim()));
  if (orderHeading) out[orderHeading] = row["Skip job"] ?? null;
  return out as T;
}

/** Invoice reference for one upload row (row already realigned for Midweigh). */
export function invoiceFromUploadRow(row: Record<string, unknown>): ParsedInvoiceRef | null {
  const key = Object.keys(row).find((k) => ["inv", "invoice", "invoice no", "invoice number"].includes(k.trim().toLowerCase()));
  return key ? parseInvoiceRef(row[key]) : null;
}

export function hasInvoiceColumn(headers: string[]): boolean {
  return headers.some((h) => ["inv", "invoice", "invoice no", "invoice number"].includes(h.trim().toLowerCase()));
}

/** Works out which system a file came from by its headings. */
export function detectInvoiceFileSource(headers: string[]): InvoiceSource | null {
  const set = new Set(headers.map((h) => h.trim().toLowerCase()));
  if (set.has("company /surname") || set.has("company/surname") || set.has("carrier no")) return "midweigh";
  if (set.has("movement type") || set.has("container type")) return "skiptrak";
  return null;
}

/** Ticket → invoice pairs from a whole file. Voided Skiptrak rows are left out. */
export function invoicePairsFromRows(rows: Record<string, unknown>[], source: InvoiceSource): InvoicePair[] {
  const byJob = new Map<string, InvoicePair>();
  for (const original of rows) {
    const row = source === "midweigh" ? realignShiftedMidweighRow(original) : original;
    if (source === "skiptrak" && String(row["Status"] ?? "").trim().toUpperCase() === "V") continue;
    const ticketRaw = row["Ticket"] ?? row["Job Number"];
    const ticket = String(ticketRaw ?? "").trim().replace(/\.0+$/, "");
    if (!ticket) continue;
    const parsed = invoiceFromUploadRow(row);
    if (parsed) byJob.set(ticket, { job_number: ticket, ...parsed });
  }
  return Array.from(byJob.values());
}

// ---------- Reprints ----------

export const HISTORICAL_INVOICE_VAT_RATE = 20;

export interface HistoricalInvoiceJob {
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
  order_no: string | null;
  net: number | null;
  haulage: number | null;
  waste: number | null;
  added: number | null;
  weighbridge_tickets: string[];
  invoice_ref: string | null;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Net from the recorded job charges, VAT at the standard rate, and gross. */
export function historicalInvoiceTotals(jobs: Pick<HistoricalInvoiceJob, "net">[], vatRate = HISTORICAL_INVOICE_VAT_RATE) {
  const net = round2(jobs.reduce((s, j) => s + Number(j.net ?? 0), 0));
  const vat = round2((net * vatRate) / 100);
  return { net, vat, gross: round2(net + vat), vatRate, unpriced: jobs.filter((j) => j.net == null).length };
}

/** Invoice charge split; older rows without an added-cost column remain explicitly unsplit. */
export function historicalInvoiceChargeBreakdown(
  jobs: Pick<HistoricalInvoiceJob, "net" | "haulage" | "waste" | "added">[],
) {
  const sum = (key: "haulage" | "waste" | "added") => round2(jobs.reduce((s, j) => s + Number(j[key] ?? 0), 0));
  const haulage = sum("haulage");
  const waste = sum("waste");
  const added = sum("added");
  const net = round2(jobs.reduce((s, j) => s + Number(j.net ?? 0), 0));
  return { haulage, waste, added, unsplit: round2(net - haulage - waste - added) };
}

/** Recorded weighbridge ticket(s): a Midweigh line is itself the ticket; Skiptrak carries its ticket reference. */
export function historicalJobWeighbridgeTickets(
  job: Pick<HistoricalInvoiceJob, "source" | "job_number">,
  raw?: unknown,
  linkedTickets: string[] = [],
): string[] {
  const recorded = raw && typeof raw === "object" && !Array.isArray(raw)
    ? String((raw as Record<string, unknown>)["Weighbridge"] ?? "").trim().replace(/\.0+$/, "")
    : "";
  return Array.from(new Set([
    ...(job.source === "midweigh" ? [job.job_number] : []),
    ...(job.source === "skiptrak" && recorded && recorded !== "0" && !/^n\/?a$/i.test(recorded) ? [recorded] : []),
    ...linkedTickets.map((t) => String(t).trim()),
  ].filter(Boolean)));
}

/** Weight in tonnes: Skiptrak records tonnes, Midweigh records kilograms. */
export function historicalJobTonnes(job: Pick<HistoricalInvoiceJob, "source" | "weight_t">): number | null {
  if (job.weight_t == null) return null;
  const w = Number(job.weight_t);
  if (!Number.isFinite(w)) return null;
  return job.source === "midweigh" ? w / 1000 : w;
}

/** Effective waste cost per tonne, excluding haulage and extras; never invent a missing split or weight. */
export function historicalJobWasteCostPerTonne(job: Pick<HistoricalInvoiceJob, "source" | "weight_t" | "waste">): number | null {
  const tonnes = historicalJobTonnes(job);
  if (tonnes == null || tonnes <= 0 || job.waste == null || !Number.isFinite(job.waste)) return null;
  const cost = job.waste / tonnes;
  return Number.isFinite(cost) ? round2(cost) : null;
}

export const sourceLabel = (source: string) => (source === "midweigh" ? "Midweigh" : source === "skiptrak" ? "Skiptrak" : source);

export function historicalJobDescription(job: HistoricalInvoiceJob): string {
  const what = job.source === "midweigh"
    ? [job.job_type, job.waste_description]
    : [job.movement_type, job.container_type, job.waste_description];
  // Older shifted Midweigh rows stored a time in the job-type box; leave it off the description.
  const parts = what.filter((v): v is string => !!v && !/\d{1,2}:\d{2}/.test(v));
  return [job.site, Array.from(new Set(parts)).join(" · ")].filter(Boolean).join(" — ");
}

// ---------- Customer portal ----------

export interface PortalSiteMapping {
  data_hub_customer: string | null;
  data_hub_site: string | null;
  data_hub_site_2: string | null;
  data_hub_site_3: string | null;
  data_hub_site_4: string | null;
  data_hub_site_5: string | null;
}

/**
 * True when a job belongs to one of the portal user's sites, using the same
 * matching as the site report: the job's site is one of the site's mapped
 * names (and its customer matches where the site names one); a job with no
 * site matches on the mapped customer alone.
 */
export function jobBelongsToPortalSites(
  job: { customer: string | null; site: string | null },
  sites: PortalSiteMapping[],
): boolean {
  const jobSite = (job.site ?? "").trim();
  return sites.some((s) => {
    const names = [s.data_hub_site, s.data_hub_site_2, s.data_hub_site_3, s.data_hub_site_4, s.data_hub_site_5].filter(Boolean);
    if (jobSite) {
      return names.includes(job.site as string) && (!s.data_hub_customer || s.data_hub_customer === job.customer);
    }
    return !!s.data_hub_customer && s.data_hub_customer === job.customer;
  });
}
