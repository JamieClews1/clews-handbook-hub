import { addMonths, daysBetween, londonToday } from "@/lib/coshh";

/** RAMS status model (design brief §4). Signing is allowed only while a RAMS is in date or due for review. */
export type RamsStatus = "draft" | "in_date" | "due" | "overdue" | "archived";
export const RAMS_DUE_DAYS = 30;
export const RAMS_STATUS_LABEL: Record<RamsStatus, string> = {
  draft: "Draft", in_date: "In date", due: "Review due", overdue: "Review overdue", archived: "Archived",
};

export interface RamsLike {
  id: string;
  reference_code: string;
  title: string;
  review_date: string | null;
  status?: string | null;
  archived_at?: string | null;
  version?: number | null;
  user_types?: string[] | null;
  assigned_users?: string[] | null;
}

export function ramsStatus(r: Pick<RamsLike, "review_date" | "status" | "archived_at">, today: string = londonToday()): RamsStatus {
  if (r.archived_at) return "archived";
  if (r.status === "draft") return "draft";
  if (!r.review_date) return "overdue";
  const days = daysBetween(today, r.review_date);
  if (days < 0) return "overdue";
  if (days <= RAMS_DUE_DAYS) return "due";
  return "in_date";
}

export const canSign = (s: RamsStatus) => s === "in_date" || s === "due";
export const needsAttention = (s: RamsStatus) => s === "overdue" || s === "due" || s === "draft";

export const blockedReason = (r: Pick<RamsLike, "reference_code">, s: RamsStatus): string | null => {
  const ref = cleanRef(r.reference_code);
  if (s === "overdue") return `${ref} is past its review date. Ask a manager to review it before anyone signs.`;
  if (s === "draft") return `${ref} is a draft. It can be signed once a manager publishes it.`;
  if (s === "archived") return `${ref} is archived and can't be signed.`;
  return null;
};

export const nextReviewFrom = (today: string, months = 12) => addMonths(today, months);

/** Fixed groups taken from the staff list; stored tags vary in case and plural ("Drivers", "driver"). */
export type RamsGroup = "yard" | "driver" | "office" | "management";
export const RAMS_GROUPS: RamsGroup[] = ["yard", "driver", "office", "management"];
export const GROUP_LABEL: Record<RamsGroup, string> = { yard: "Yard", driver: "Drivers", office: "Office", management: "Management" };
export function normaliseGroup(tag: string): RamsGroup | null {
  const t = tag.trim().toLowerCase().replace(/s$/, "");
  if (t === "yard") return "yard";
  if (t === "driver") return "driver";
  if (t === "office") return "office";
  if (t === "management" || t === "manager") return "management";
  return null;
}
export const ramsGroups = (r: Pick<RamsLike, "user_types">): RamsGroup[] =>
  RAMS_GROUPS.filter(g => (r.user_types ?? []).some(t => normaliseGroup(t) === g));
export const groupsLabel = (r: Pick<RamsLike, "user_types">) => ramsGroups(r).map(g => GROUP_LABEL[g]).join(", ") || "Not set";

export const cleanRef = (ref: string) => ref.replace(/\s+/g, " ").trim();
export const refNumber = (ref: string) => { const m = ref.match(/\d+/); return m ? Number(m[0]) : Number.MAX_SAFE_INTEGER; };
export const sortByRef = <T extends Pick<RamsLike, "reference_code">>(rows: T[]) =>
  [...rows].sort((a, b) => refNumber(a.reference_code) - refNumber(b.reference_code) || a.reference_code.localeCompare(b.reference_code));

/** Risk bands used on every RAMS screen. The score is never changed; only its band is derived. */
export type RiskBand = "low" | "medium" | "high" | "very_high";
export const RISK_BAND_LABEL: Record<RiskBand, string> = { low: "Low", medium: "Medium", high: "High", very_high: "Very high" };
export function riskBand(score: number): RiskBand {
  if (score <= 4) return "low";
  if (score <= 9) return "medium";
  if (score <= 15) return "high";
  return "very_high";
}
export const formatRisk = (likelihood: number, severity: number) => {
  const score = likelihood * severity;
  return `${likelihood} × ${severity} = ${score} ${RISK_BAND_LABEL[riskBand(score)]}`;
};

export const formatDay = (iso?: string | null) => {
  if (!iso) return "—";
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};
export const formatDayTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }) : "—";

/** People who sign: active staff, never shared logins, each listed once per RAMS. */
export interface RamsPerson { id: string; full_name: string | null; user_types: string[] | null; is_archived?: boolean | null; left_at?: string | null; is_shared_login?: boolean | null }
export interface RamsSignatureRow { rams_id: string; user_id: string; version: number; signed_at: string }

export const canPersonSign = (p: RamsPerson) => !p.is_archived && !p.left_at && !p.is_shared_login;

export function peopleInScope(r: Pick<RamsLike, "user_types" | "assigned_users">, people: RamsPerson[]): RamsPerson[] {
  const groups = ramsGroups(r);
  const assigned = new Set(r.assigned_users ?? []);
  const seen = new Set<string>();
  return people.filter(p => {
    if (seen.has(p.id) || !canPersonSign(p)) return false;
    const inGroup = (p.user_types ?? []).some(t => { const g = normaliseGroup(t); return g !== null && groups.includes(g); });
    if (!inGroup && !assigned.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}

/** The group a person is listed under on a RAMS: the first of the RAMS's groups they belong to. */
export function primaryGroup(r: Pick<RamsLike, "user_types">, p: RamsPerson): RamsGroup | "assigned" {
  const groups = ramsGroups(r);
  const own = (p.user_types ?? []).map(normaliseGroup);
  return groups.find(g => own.includes(g)) ?? "assigned";
}

export function coverage(r: Pick<RamsLike, "id" | "version" | "user_types" | "assigned_users">, people: RamsPerson[], sigs: RamsSignatureRow[]) {
  const scope = peopleInScope(r, people);
  const version = r.version ?? 1;
  const signedIds = new Set(sigs.filter(s => s.rams_id === r.id && s.version === version).map(s => s.user_id));
  const signed = scope.filter(p => signedIds.has(p.id)).length;
  return { signed, total: scope.length, percent: scope.length ? Math.round((signed / scope.length) * 100) : null };
}

export type RamsFilter = "all" | "attention" | RamsGroup | "archived";
export function filterRams<T extends RamsLike>(rows: T[], filter: RamsFilter, search: string, today: string = londonToday()): T[] {
  const q = search.trim().toLowerCase();
  return rows.filter(r => {
    const s = ramsStatus(r, today);
    if (filter === "archived") { if (s !== "archived") return false; }
    else if (s === "archived") return false;
    else if (filter === "attention" && !needsAttention(s)) return false;
    else if (filter !== "all" && filter !== "attention" && !ramsGroups(r).includes(filter)) return false;
    return !q || `${cleanRef(r.reference_code)} ${r.title}`.toLowerCase().includes(q);
  });
}

export const csvCell = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export const deviceLabel = (width: number) => (width < 768 ? "Phone" : width < 1100 ? "Tablet" : "Computer");
