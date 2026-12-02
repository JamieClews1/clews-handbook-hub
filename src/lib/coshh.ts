/** Shared rules for the COSHH register (pure: no portal imports, so they can be tested alone). */

export type CoshhStatus = "assessed" | "not_assessed" | "duplicate" | "archived";
export type CoshhRiskRating = "high" | "medium" | "low";

export interface CoshhAssessment {
  id: string;
  reference_code: string | null;
  substance: string;
  status: CoshhStatus | string;
  sort_order: number;
  manufacturer: string | null;
  description: string | null;
  emergency_phone: string | null;
  location: string | null;
  activity: string | null;
  process_description: string | null;
  persons_at_risk: string[];
  hazard_classes: string[];
  routes_of_exposure: string | null;
  exposure_limits: string | null;
  risks_to_health: string | null;
  control_measures: string | null;
  ppe: string[];
  first_aid: string | null;
  storage_handling: string | null;
  disposal: string | null;
  fire_fighting: string | null;
  exposure_controlled: boolean | null;
  risk_rating: CoshhRiskRating | string | null;
  assessed_on: string | null;
  review_due: string | null;
  assessor: string | null;
  version: string | null;
  linked_rams: string | null;
  review_note: string | null;
  source_substance: string | null;
  implied_by: string | null;
  user_types: string[];
  sds_path: string | null;
  sds_name: string | null;
}

export interface CoshhSignature { assessment_id: string; user_id: string; signed_at: string; employee_name?: string | null }
export interface CoshhStaff { id: string; full_name?: string | null; email?: string | null; user_types?: string[] | null; is_archived?: boolean | null; left_at?: string | null }

/** Assessments are reviewed every 12 months. */
export const COSHH_REVIEW_MONTHS = 12;
/** Reviews falling due within this many days are shown as "Due soon". */
export const COSHH_DUE_SOON_DAYS = 30;

export const HAZARD_CLASSES = ["Flammable", "Health hazard", "Irritant", "Corrosive", "Toxic", "Oxidising", "Explosive", "Gas under pressure", "Environment"] as const;
export const PERSONS_AT_RISK = ["Employees (including trainees)", "Contractors", "Public"] as const;
export const TEAM_LABELS: Record<string, string> = { driver: "Drivers", yard: "Yard", office: "Office", management: "Management" };

export const londonToday = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

const utc = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return Date.UTC(y, m - 1, d); };
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86400000);

export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}
export const nextReviewDate = (assessedOn: string) => addMonths(assessedOn, COSHH_REVIEW_MONTHS);

export const formatDate = (iso?: string | null) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
export const formatMonth = (iso?: string | null) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }) : "—";

export const isAssessed = (a: Pick<CoshhAssessment, "status">) => a.status === "assessed" || a.status === "duplicate";

export type ReviewState = "overdue" | "due_soon" | "current" | "none";
/** A review is overdue the day after its review date; an assessment with no review date is overdue. */
export function reviewState(a: Pick<CoshhAssessment, "status" | "review_due">, today: string): ReviewState {
  if (!isAssessed(a)) return "none";
  if (!a.review_due || a.review_due < today) return "overdue";
  return daysBetween(today, a.review_due) <= COSHH_DUE_SOON_DAYS ? "due_soon" : "current";
}

/** What a complete assessment must record. */
export function missingFields(a: Pick<CoshhAssessment, "hazard_classes" | "routes_of_exposure" | "risk_rating" | "exposure_controlled" | "assessor">): string[] {
  const out: string[] = [];
  if (!a.hazard_classes?.length) out.push("classification");
  if (!a.routes_of_exposure?.trim()) out.push("route of exposure");
  if (a.exposure_controlled === null || a.exposure_controlled === undefined) out.push("“adequately controlled” answer");
  if (!a.risk_rating) out.push("risk rating after controls");
  if (!a.assessor?.trim()) out.push("assessor");
  return out;
}

export type RegisterBadge = { label: string; tone: "bad" | "warn" | "muted" | "good" };
export function registerBadge(a: CoshhAssessment, today: string): RegisterBadge {
  if (a.status === "not_assessed") return { label: "Not assessed", tone: "muted" };
  if (a.status === "duplicate") return { label: "Duplicate", tone: "warn" };
  const state = reviewState(a, today);
  if (state === "overdue") return { label: "Overdue", tone: "bad" };
  if (state === "due_soon") return { label: "Due soon", tone: "warn" };
  return { label: "Current", tone: "good" };
}

const activeStaff = (p: CoshhStaff) => !p.is_archived && !p.left_at;

/** Who must be shown an assessment, and who has signed since it was last assessed. */
export function briefing(a: Pick<CoshhAssessment, "id" | "user_types" | "assessed_on">, staff: CoshhStaff[], signatures: CoshhSignature[]) {
  const required = staff.filter(p => activeStaff(p) && (p.user_types ?? []).some(t => (a.user_types ?? []).includes(t)));
  const since = a.assessed_on ?? "0000-00-00";
  const signedAt = new Map<string, string>();
  for (const s of signatures) {
    if (s.assessment_id !== a.id || s.signed_at.slice(0, 10) < since) continue;
    const prev = signedAt.get(s.user_id);
    if (!prev || prev < s.signed_at) signedAt.set(s.user_id, s.signed_at);
  }
  const rows = required.map(p => ({ id: p.id, name: p.full_name || p.email || "Unnamed", user_types: p.user_types ?? [], signed_at: signedAt.get(p.id) ?? null }));
  const signed = rows.filter(r => r.signed_at).length;
  return { rows, required: rows.length, signed, percent: rows.length ? Math.round((signed / rows.length) * 100) : null };
}

export function coshhStats(list: CoshhAssessment[], today: string) {
  const assessed = list.filter(a => a.status === "assessed");
  const overdue = assessed.filter(a => reviewState(a, today) === "overdue");
  const incomplete = assessed.filter(a => missingFields(a).length > 0);
  const reviewDates = overdue.map(a => a.review_due).filter(Boolean).sort() as string[];
  return {
    assessed: assessed.length,
    overdue: overdue.length,
    incomplete: incomplete.length,
    notAssessed: list.filter(a => a.status === "not_assessed").length,
    duplicates: list.filter(a => a.status === "duplicate").length,
    oldestReview: reviewDates[0] ?? null,
    newestReview: reviewDates[reviewDates.length - 1] ?? null,
  };
}

/** Next free COSHH-NN reference. */
export function nextReference(list: Pick<CoshhAssessment, "reference_code">[]): string {
  const max = list.reduce((n, a) => Math.max(n, Number(/(\d+)\s*$/.exec(a.reference_code ?? "")?.[1] ?? 0)), 0);
  return `COSHH-${String(max + 1).padStart(2, "0")}`;
}

/** Plain-English issues to fix, worked out from the register as it stands. */
export function registerFindings(list: CoshhAssessment[], signedCount: number, today: string): string[] {
  const assessed = list.filter(a => a.status === "assessed");
  const out: string[] = [];
  const overdue = assessed.filter(a => reviewState(a, today) === "overdue");
  if (overdue.length) out.push(`${overdue.length} of ${assessed.length} assessments are past their review date — review each one to start a ${COSHH_REVIEW_MONTHS}-month review cycle.`);
  for (const d of list.filter(a => a.status === "duplicate")) out.push(`${d.reference_code ?? d.substance}: ${d.review_note || "marked as a duplicate — correct it or merge it with the original."}`);
  const count = (field: string) => assessed.filter(a => missingFields(a).includes(field)).length;
  const blankClass = count("classification"), blankRoute = count("route of exposure");
  if (blankClass || blankRoute) out.push(`Classification is blank on ${blankClass} and route of exposure on ${blankRoute} of ${assessed.length} assessments; take these from each product's current safety data sheet (CLP H-statements).`);
  const blankControl = count("“adequately controlled” answer"), blankRisk = count("risk rating after controls"), blankAssessor = count("assessor");
  if (blankControl || blankRisk || blankAssessor) out.push(`“Is exposure adequately controlled?” is unanswered on ${blankControl}, the risk rating after controls is missing on ${blankRisk} and no assessor is recorded on ${blankAssessor}.`);
  for (const a of assessed) if (a.review_note) out.push(`${a.substance}: ${a.review_note}`);
  const noSds = assessed.filter(a => !a.sds_path).length;
  if (noSds) out.push(`${noSds} assessment${noSds === 1 ? " has" : "s have"} no safety data sheet attached.`);
  if (assessed.length && signedCount === 0) out.push("Each assessment must be shown to all operatives working with the substance, but no sign-offs are recorded yet.");
  return out;
}

/** Turns the rows of a Word COSHH form (label cell, value cell) into assessment fields. */
export function parseCoshhRows(rows: string[][]): Partial<CoshhAssessment> {
  const clean = rows.map(r => r.map(c => c.replace(/\s+/g, " ").trim()).filter(Boolean)).filter(r => r.length);
  const beside = (label: string) => {
    for (const r of clean) { const i = r.findIndex(c => c.toLowerCase().startsWith(label)); if (i >= 0 && r[i + 1]) return r[i + 1]; }
    return null;
  };
  const below = (label: string) => { const i = clean.findIndex(r => r[0].toLowerCase().startsWith(label)); return i >= 0 && clean[i + 1] ? clean[i + 1].join(" · ") : null; };
  const between = (label: string, stop: string) => {
    const i = clean.findIndex(r => r[0].toLowerCase().startsWith(label));
    if (i < 0) return [];
    const out: string[] = [];
    for (const r of clean.slice(i + 1)) { if (r[0].toLowerCase().startsWith(stop)) break; out.push(...r); }
    return out;
  };
  const date = (v: string | null) => {
    const m = v && /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(v.trim());
    if (!m) return null;
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${year}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  };
  const limits = below("workplace exposure");
  return {
    substance: beside("substance used") ?? "",
    manufacturer: beside("manufacturer"),
    description: beside("description of product"),
    emergency_phone: beside("emergency telephone"),
    location: beside("location of process"),
    activity: beside("activity being carried out"),
    process_description: beside("describe the activity"),
    exposure_limits: limits && limits.toLowerCase() !== "n/a" ? limits : null,
    risks_to_health: below("state the risks"),
    control_measures: below("control measures"),
    ppe: between("personal protective", "first aid").map(p => p.replace(/\.$/, "")).filter(p => p.toLowerCase() !== "ventilation"),
    first_aid: below("first aid"),
    storage_handling: below("storage & handling") ?? below("storage"),
    disposal: below("disposal of"),
    fire_fighting: below("fire fighting"),
    assessed_on: date(beside("date:")),
    review_due: date(beside("review date")),
  };
}
