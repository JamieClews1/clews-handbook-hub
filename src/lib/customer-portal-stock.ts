import { differenceInDays, format } from "date-fns";
import { friendlyJobSite, portalWaste, type PortalJob, type PortalSite } from "@/lib/customer-portal";

export interface PortalContainerEstimate {
  key: string;
  siteName: string;
  containerType: string;
  wasteType: string;
  count: number;
  lastActivityDate: string | null;
  lastJobNumber: string | null;
  daysOnSite: number;
}

/** Same read-only delivery/collection estimate used by the existing portal services view. */
export function estimatePortalContainers(jobs: PortalJob[], sites: PortalSite[]): PortalContainerEstimate[] {
  const today = format(new Date(), "yyyy-MM-dd");
  const aggregates = new Map<string, { delivered: number; collected: number; exchanges: number; lastDate: string | null; lastMovement: string | null; lastJob: string | null; siteName: string; container: string; waste: string }>();
  for (const job of jobs) {
    if (job.source !== "skiptrak" || !job.container_type || !job.job_date || job.job_date > today || !["Deliver", "Exchange", "Collect"].includes(job.movement_type ?? "")) continue;
    const siteName = friendlyJobSite(job, sites);
    const waste = portalWaste(job).label;
    const key = `${siteName}\u0000${job.container_type}\u0000${waste}`;
    const current = aggregates.get(key) ?? { delivered: 0, collected: 0, exchanges: 0, lastDate: null, lastMovement: null, lastJob: null, siteName, container: job.container_type, waste };
    if (!current.lastDate || job.job_date > current.lastDate) {
      current.lastDate = job.job_date;
      current.lastMovement = job.movement_type;
      current.lastJob = job.job_number;
    }
    if (job.movement_type === "Deliver") current.delivered += 1;
    if (job.movement_type === "Exchange") current.exchanges += 1;
    if (job.movement_type === "Collect") current.collected += 1;
    aggregates.set(key, current);
  }
  return Array.from(aggregates.entries()).flatMap(([key, value]) => {
    let count = value.delivered - value.collected;
    if (count <= 0 && value.exchanges > 0 && value.lastMovement !== "Collect") count = 1;
    if (count <= 0) return [];
    return [{
      key,
      siteName: value.siteName,
      containerType: value.container,
      wasteType: value.waste,
      count,
      lastActivityDate: value.lastDate,
      lastJobNumber: value.lastJob,
      daysOnSite: value.lastDate ? differenceInDays(new Date(), new Date(`${value.lastDate}T00:00:00`)) : 0,
    }];
  }).sort((a, b) => a.siteName.localeCompare(b.siteName) || a.containerType.localeCompare(b.containerType));
}
