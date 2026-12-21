import { boardJobType } from "@/lib/route-board-presentation";

export type DriverJobSource = "routeone" | "skiptrak";
export type DriverStopState = "to-do" | "on-the-way" | "done" | "problem";

export interface DriverJobLike {
  id?: string;
  job_number?: string | number | null;
  customer_name?: string | null;
  customer?: string | null;
  site_name?: string | null;
  site?: string | null;
  site_address?: string | null;
  site_address_2?: string | null;
  site_postcode?: string | null;
  postcode?: string | null;
  job_type?: string | null;
  movement_type?: string | null;
  status?: string | null;
  scheduled_time?: string | null;
  container_type?: string | null;
  container_size?: string | null;
  weight_t?: number | string | null;
  is_test?: boolean | null;
}

export interface DriverJobEntry {
  source: DriverJobSource;
  job: DriverJobLike;
}

export interface DriverStop {
  key: string;
  entries: DriverJobEntry[];
  site: string;
  customer: string;
  address: string;
  postcode: string;
  summary: string;
  palette: string;
  firstIndex: number;
  done: boolean;
  inProgress: boolean;
  problem: boolean;
}

const text = (value: unknown) => {
  if (value === null || value === undefined) return "";
  return String(value).trim();
};

export function driverJobType(job: DriverJobLike): string {
  const raw = text(job.job_type || job.movement_type).toLowerCase();
  if (raw.includes("exchange") || raw.includes("swap")) return "exchange";
  if (raw.includes("collect") || raw.includes("removal") || raw.includes("uplift") || raw === "pickup") return "collection";
  if (raw.includes("waste") || raw.includes("tip")) return "waste_truck";
  if (raw.includes("deliver")) return "delivery";
  return text(job.job_type) || "delivery";
}

export function driverJobTypeLabel(job: DriverJobLike): string {
  const type = driverJobType(job);
  const labels: Record<string, string> = {
    delivery: "Delivery",
    exchange: "Exchange",
    collection: "Collection",
    waste_truck: "Waste",
    waste_out_skip: "Waste out",
    wasted_journey: "Wasted journey",
  };
  return labels[type] || text(job.movement_type) || text(job.job_type) || "Job";
}

export function driverPalette(job: DriverJobLike): string {
  return boardJobType(driverJobType(job), driverJobTypeLabel(job)).palette;
}

export function driverStatus(job: DriverJobLike): DriverStopState {
  if (job.status === "completed") return "done";
  if (job.status === "query") return "problem";
  if (job.status === "in_progress") return "on-the-way";
  return "to-do";
}

export function driverStatusLabel(state: DriverStopState): string {
  return {
    "to-do": "To do",
    "on-the-way": "On the way",
    done: "Done",
    problem: "Problem",
  }[state];
}

export function driverSite(job: DriverJobLike): string {
  return text(job.site_name) || text(job.site) || text(job.customer_name) || text(job.customer) || "Unknown site";
}

export function driverCustomer(job: DriverJobLike): string {
  return text(job.customer_name) || text(job.customer) || "Unknown customer";
}

export function driverPostcode(job: DriverJobLike): string {
  return text(job.site_postcode) || text(job.postcode);
}

export function driverAddress(job: DriverJobLike): string {
  return [text(job.site_address), text(job.site_address_2)].filter(Boolean).join(", ");
}

function stopKey(entry: DriverJobEntry): string {
  const site = driverSite(entry.job).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const postcode = driverPostcode(entry.job).toLowerCase().replace(/\s/g, "");
  if (site || postcode) return `${site}|${postcode}`;
  return `${entry.source}:${text(entry.job.id) || text(entry.job.job_number)}`;
}

export function groupDriverStops(entries: DriverJobEntry[]): DriverStop[] {
  const byKey = new Map<string, DriverStop>();
  entries.forEach((entry, index) => {
    const key = stopKey(entry);
    const existing = byKey.get(key);
    if (existing) {
      existing.entries.push(entry);
      existing.done = existing.done && entry.job.status === "completed";
      existing.inProgress = existing.inProgress || entry.job.status === "in_progress";
      existing.problem = existing.problem || entry.job.status === "query";
      return;
    }
    byKey.set(key, {
      key,
      entries: [entry],
      site: driverSite(entry.job),
      customer: driverCustomer(entry.job),
      address: driverAddress(entry.job),
      postcode: driverPostcode(entry.job),
      summary: driverJobTypeLabel(entry.job),
      palette: driverPalette(entry.job),
      firstIndex: index,
      done: entry.job.status === "completed",
      inProgress: entry.job.status === "in_progress",
      problem: entry.job.status === "query",
    });
  });

  return Array.from(byKey.values()).map((stop) => {
    if (stop.entries.length > 1) {
      const labels = new Set(stop.entries.map((entry) => driverJobTypeLabel(entry.job)));
      stop.summary = labels.size === 1
        ? `${stop.entries.length} ${Array.from(labels)[0].toLowerCase()}s`
        : `${stop.entries.length} jobs`;
    }
    return stop;
  }).sort((a, b) => Number(a.done) - Number(b.done) || a.firstIndex - b.firstIndex);
}

export function driverStopState(stop: DriverStop): DriverStopState {
  if (stop.done) return "done";
  if (stop.problem) return "problem";
  if (stop.inProgress) return "on-the-way";
  return "to-do";
}

export function formatDriverWeight(value: number | string | null | undefined): string {
  const raw = text(value);
  if (!raw || !Number.isFinite(Number(raw))) return "";
  return `${raw} t`;
}

export function driverContainerLabel(job: DriverJobLike): string {
  const type = text(job.container_type);
  const size = text(job.container_size);
  if (!type) return size;
  if (!size || type.toLowerCase().includes(size.toLowerCase())) return type;
  return `${type} · ${size}`;
}

export function driverNavigationAddress(job: DriverJobLike): string {
  return [driverAddress(job), driverPostcode(job)].filter(Boolean).join(", ") || [driverSite(job), driverPostcode(job)].filter(Boolean).join(" ");
}
