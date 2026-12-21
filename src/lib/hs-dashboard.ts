/**
 * Health & Safety overview maths (pure). Reads what each H&S area already records and
 * never writes anything: every figure links back to the page that owns it.
 */
import { addMonths, briefing, daysBetween, formatDate, formatMonth, isAssessed, reviewState, type CoshhAssessment, type CoshhSignature } from "./coshh";

export type Rag = "red" | "amber" | "green";
export type Team = "all" | "driver" | "yard" | "office" | "management";
export const TEAMS: Exclude<Team, "all">[] = ["driver", "yard", "office", "management"];

export interface HsStaff { id: string; full_name?: string | null; user_types?: string[] | null; is_archived?: boolean | null; left_at?: string | null }
export interface HsSignable { id: string; label: string; user_types?: string[] | null; assigned_users?: string[] | null; mandatory?: boolean; everyone?: boolean }
export interface HsSignature { doc_id: string; user_id: string }

export interface HsInput {
  today: string;
  team: Team;
  staff: HsStaff[];
  fire: {
    lastTest: string | null;
    lastDrill: string | null;
    checks: { item_type?: string | null; item_ref?: string | null; last_checked_on: string | null; frequency_days: number }[];
    actions: { finding?: string | null; status: string; due_date: string | null; owner?: string | null }[];
    responsible: string[];
  };
  nearMisses: { report_date: string; status: string }[];
  talks: (HsSignable & { due?: string | null; delivery?: string | null })[];
  talkSignatures: HsSignature[];
  documents: (HsSignable & { category: string })[];
  documentSignatures: HsSignature[];
  visitorSignatures: { signed_at: string }[];
  rams: (HsSignable & { review_date: string | null })[];
  ramsSignatures: HsSignature[];
  walkJobs: { item_label: string; status: string; due_date: string; assigned_name: string | null }[];
  lastWalkAround: string | null;
  coshh: CoshhAssessment[];
  coshhSignatures: CoshhSignature[];
}

export interface ModuleCard { key: string; label: string; headline: string; detail: string; rag: Rag; href: string; progress: number | null }
export interface ActItem { label: string; module: string; due: string; tone: "overdue" | "outstanding" | "soon"; owner: string; cta: string; href: string; rank: number }
export interface UpcomingItem { date: string; title: string; detail: string; href: string }
export interface SignOffRow { label: string; href: string; cells: Record<Team, number | null> }

const DAY_LIMIT_TEST = 7;
const DRILL_DAYS = 182;
const NEAR_MISS_REVIEW_DAYS = 14;
const VISITOR_VALID_MONTHS = 12;

const active = (p: HsStaff) => !p.is_archived && !p.left_at && (p.user_types ?? []).length > 0;
const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (done: number, total: number) => (total ? Math.round((done / total) * 100) : null);

const applies = (doc: HsSignable, p: HsStaff) =>
  (doc.assigned_users ?? []).includes(p.id) ||
  (doc.everyone && !(doc.user_types ?? []).length) ||
  (doc.user_types ?? []).some(t => (p.user_types ?? []).includes(t));

/** Required and recorded sign-offs for a set of documents among the given people. */
export function signOffTotals(docs: HsSignable[], people: HsStaff[], signatures: HsSignature[]) {
  const signed = new Set(signatures.map(s => `${s.doc_id}|${s.user_id}`));
  let required = 0, done = 0;
  for (const doc of docs) for (const p of people) {
    if (!applies(doc, p)) continue;
    required += 1;
    if (signed.has(`${doc.id}|${p.id}`)) done += 1;
  }
  return { required, done, owed: required - done, percent: pct(done, required) };
}

const ragFor = (percent: number | null): Rag => (percent === null ? "amber" : percent >= 90 ? "green" : percent >= 50 ? "amber" : "red");

export function buildHsDashboard(input: HsInput) {
  const { today, team } = input;
  const staff = input.staff.filter(active);
  const people = team === "all" ? staff : staff.filter(p => (p.user_types ?? []).includes(team));
  const act: ActItem[] = [];
  const upcoming: UpcomingItem[] = [];
  const within30 = (date: string) => date > today && daysBetween(today, date) <= 30;
  let onTime = 0, total = 0;
  const score = (ok: boolean) => { total += 1; if (ok) onTime += 1; };
  const fireOwner = input.fire.responsible.join(", ") || "Unassigned";

  // ---- Fire safety
  const testAge = input.fire.lastTest ? daysBetween(input.fire.lastTest, today) : null;
  const testLate = testAge === null || testAge > DAY_LIMIT_TEST;
  score(!testLate);
  if (testLate) act.push({ label: testAge === null ? "Weekly fire alarm test — never logged" : `Weekly fire alarm test — last logged ${formatDate(input.fire.lastTest)}`, module: "Fire Safety", due: "Overdue", tone: "overdue", owner: fireOwner, cta: "Log test", href: "/fire-safety", rank: testAge ?? 9999 });
  else upcoming.push({ date: addDays(input.fire.lastTest!, 7), title: "Weekly fire alarm test", detail: "Fire Safety · then every week", href: "/fire-safety" });
  const drillDue = input.fire.lastDrill ? addDays(input.fire.lastDrill, DRILL_DAYS) : null;
  const drillLate = !drillDue || drillDue < today;
  score(!drillLate);
  if (drillLate) act.push({ label: drillDue ? `Fire drill — last held ${formatDate(input.fire.lastDrill)}` : "Fire drill — no drill recorded", module: "Fire Safety", due: "Overdue", tone: "overdue", owner: fireOwner, cta: "Schedule", href: "/fire-safety", rank: drillDue ? daysBetween(drillDue, today) : 9998 });
  else if (within30(drillDue!)) upcoming.push({ date: drillDue!, title: "Fire drill due", detail: "Fire Safety · six-monthly", href: "/fire-safety" });
  let lateChecks = 0;
  for (const c of input.fire.checks) {
    const due = c.last_checked_on ? addDays(c.last_checked_on, c.frequency_days) : null;
    const late = !due || due < today;
    score(!late);
    if (late) lateChecks += 1;
    else if (within30(due!)) upcoming.push({ date: due!, title: `Fire equipment check: ${c.item_ref || c.item_type || "item"}`, detail: "Fire Safety", href: "/fire-safety" });
  }
  if (lateChecks) act.push({ label: `${plural(lateChecks, "fire equipment check")} overdue`, module: "Fire Safety", due: "Overdue", tone: "overdue", owner: "Fire wardens", cta: "View checks", href: "/fire-safety", rank: 9000 });
  const openActions = input.fire.actions.filter(a => a.status !== "complete");
  let lateActions = 0;
  for (const a of openActions) {
    const late = !!a.due_date && a.due_date < today;
    score(!late);
    if (late) lateActions += 1;
    else if (a.due_date && within30(a.due_date)) upcoming.push({ date: a.due_date, title: `Fire risk action: ${a.finding || "finding"}`, detail: `Fire Safety · ${a.owner || "no owner"}`, href: "/fire-safety" });
  }
  if (lateActions) act.push({ label: `${plural(lateActions, "fire risk assessment action")} overdue`, module: "Fire Safety", due: "Overdue", tone: "overdue", owner: fireOwner, cta: "View actions", href: "/fire-safety", rank: 8900 });
  const fireOverdue = (testLate ? 1 : 0) + (drillLate ? 1 : 0) + lateChecks + lateActions;

  // ---- Near misses
  const pending = input.nearMisses.filter(n => n.status === "pending");
  const oldest = pending.map(n => n.report_date).sort()[0] ?? null;
  const oldestDays = oldest ? daysBetween(oldest, today) : 0;
  for (const n of input.nearMisses) score(n.status !== "pending" || daysBetween(n.report_date, today) <= NEAR_MISS_REVIEW_DAYS);
  if (pending.length) act.push({ label: `${plural(pending.length, "near miss", "near misses")} awaiting review`, module: "Near Misses", due: `Since ${formatDate(oldest)}`, tone: oldestDays > NEAR_MISS_REVIEW_DAYS ? "overdue" : "outstanding", owner: "Unassigned", cta: "Review", href: "/near-miss", rank: oldestDays });
  const year = today.slice(0, 4);
  const byMonth = Array.from({ length: 12 }, (_, i) => ({ month: "JFMAMJJASOND"[i], name: new Date(Date.UTC(2000, i, 1)).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }), count: 0 }));
  for (const n of input.nearMisses) if (n.report_date.slice(0, 4) === year) byMonth[Number(n.report_date.slice(5, 7)) - 1].count += 1;

  // ---- Sign-offs
  const talkTotals = signOffTotals(input.talks, people, input.talkSignatures);
  const mandatoryTalks = signOffTotals(input.talks.filter(t => t.mandatory), people, input.talkSignatures);
  const inductions = input.documents.filter(d => d.category === "site_induction");
  const fireDocs = input.documents.filter(d => d.category === "fire_safety");
  const inductionTotals = signOffTotals(inductions, people, input.documentSignatures);
  const fireDocTotals = signOffTotals(fireDocs, people, input.documentSignatures);
  const ramsMandatory = signOffTotals(input.rams.filter(r => r.mandatory), people, input.ramsSignatures);
  const owed = inductionTotals.owed + fireDocTotals.owed + mandatoryTalks.owed;
  onTime += inductionTotals.done + fireDocTotals.done + mandatoryTalks.done;
  total += inductionTotals.required + fireDocTotals.required + mandatoryTalks.required;
  for (const d of [...fireDocs, ...inductions]) {
    const t = signOffTotals([d], people, input.documentSignatures);
    if (t.owed) act.push({ label: `${d.label} — ${t.done} of ${t.required} signed`, module: d.category === "fire_safety" ? "Fire Safety" : "Site Inductions", due: "Outstanding", tone: "outstanding", owner: `${t.owed} staff`, cta: "Open", href: `/health-safety/documents/${d.id}`, rank: t.owed });
  }
  if (mandatoryTalks.owed) act.push({ label: `Mandatory toolbox talks — ${mandatoryTalks.done} of ${mandatoryTalks.required} sign-offs`, module: "Toolbox Talks", due: "Outstanding", tone: "outstanding", owner: `${mandatoryTalks.owed} sign-offs`, cta: "Open", href: "/toolbox-talks", rank: mandatoryTalks.owed });
  for (const t of input.talks) {
    const date = t.due || t.delivery;
    if (date && within30(date)) upcoming.push({ date, title: t.label, detail: `Toolbox Talks · ${t.due ? "sign-off due" : "delivery date"}`, href: "/toolbox-talks" });
  }

  const cell = (docs: HsSignable[], sigs: HsSignature[], who: Team) =>
    signOffTotals(docs, who === "all" ? staff : staff.filter(p => (p.user_types ?? []).includes(who)), sigs).percent;
  const row = (label: string, href: string, docs: HsSignable[], sigs: HsSignature[]): SignOffRow =>
    ({ label, href, cells: Object.fromEntries((["all", ...TEAMS] as Team[]).map(t => [t, cell(docs, sigs, t)])) as Record<Team, number | null> });
  const assessed = input.coshh.filter(a => a.status === "assessed");
  const coshhDocs: HsSignable[] = assessed.map(a => ({ id: a.id, label: a.substance, user_types: a.user_types }));
  const coshhSigs: HsSignature[] = [];
  for (const a of assessed) for (const r of briefing(a, staff, input.coshhSignatures).rows) if (r.signed_at) coshhSigs.push({ doc_id: a.id, user_id: r.id });
  const signOff: SignOffRow[] = [
    ...inductions.map(d => row(d.label, `/health-safety/documents/${d.id}`, [d], input.documentSignatures)),
    row("Toolbox Talks (all published)", "/toolbox-talks", input.talks, input.talkSignatures),
    ...fireDocs.map(d => row(d.label, `/health-safety/documents/${d.id}`, [d], input.documentSignatures)),
    row("RAMS (mandatory)", "/rams", input.rams.filter(r => r.mandatory), input.ramsSignatures),
    row("COSHH briefings", "/coshh", coshhDocs, coshhSigs),
  ];

  // ---- COSHH
  const coshhOverdue = assessed.filter(a => reviewState(a, today) === "overdue");
  for (const a of assessed) {
    const state = reviewState(a, today);
    score(state !== "overdue");
    if (state === "overdue") act.push({ label: `COSHH: ${a.substance} review`, module: "COSHH", due: a.review_due ? `Since ${formatMonth(a.review_due)}` : "No review date", tone: "overdue", owner: a.assessor || "Unassigned", cta: "Review", href: `/coshh?id=${a.id}`, rank: a.review_due ? daysBetween(a.review_due, today) : 9000 });
    else if (a.review_due && within30(a.review_due)) upcoming.push({ date: a.review_due, title: `COSHH review: ${a.substance}`, detail: "COSHH", href: `/coshh?id=${a.id}` });
  }
  const coshhBriefed = signOffTotals(coshhDocs, people, coshhSigs);
  const reviewYears = [...new Set(coshhOverdue.map(a => a.review_due?.slice(0, 4)).filter(Boolean))].sort();

  // ---- RAMS
  const ramsLate = input.rams.filter(r => r.review_date && r.review_date < today).length;
  for (const r of input.rams) {
    if (r.review_date && r.review_date < today) act.push({ label: `${r.label} review`, module: "RAMS", due: `Since ${formatMonth(r.review_date)}`, tone: "overdue", owner: "Management", cta: "Review", href: `/rams/${r.id}`, rank: daysBetween(r.review_date, today) });
  }

  // ---- Walk around
  const openJobs = input.walkJobs.filter(j => j.status !== "done");
  const lateJobs = openJobs.filter(j => j.due_date < today);
  const soonJobs = openJobs.filter(j => j.due_date >= today && daysBetween(today, j.due_date) <= 7);
  for (const j of input.walkJobs) score(j.status === "done" || j.due_date >= today);
  for (const j of lateJobs) act.push({ label: j.item_label, module: "Walk Around", due: `${plural(daysBetween(j.due_date, today), "day")} late`, tone: "overdue", owner: j.assigned_name || "Unassigned", cta: j.assigned_name ? "Open" : "Assign", href: "/walk-around-checks/jobs", rank: daysBetween(j.due_date, today) });
  const jobsByDate = new Map<string, typeof openJobs>();
  for (const j of openJobs) if (j.due_date >= today && daysBetween(today, j.due_date) <= 30) jobsByDate.set(j.due_date, [...(jobsByDate.get(j.due_date) ?? []), j]);
  for (const [date, jobs] of jobsByDate) {
    const unassigned = jobs.filter(j => !j.assigned_name).length;
    if (daysBetween(today, date) <= 7) act.push({ label: `${plural(jobs.length, "walk around job")} due ${date === today ? "today" : formatDate(date)}`, module: "Walk Around", due: date === today ? "Today" : daysBetween(today, date) === 1 ? "Tomorrow" : formatDate(date), tone: "soon", owner: unassigned ? `${unassigned} unassigned` : "Assigned", cta: unassigned ? "Assign" : "Open", href: "/walk-around-checks/jobs", rank: -daysBetween(today, date) });
    else upcoming.push({ date, title: `${plural(jobs.length, "walk around job")} due`, detail: "Walk Around Job List", href: "/walk-around-checks/jobs" });
    if (daysBetween(today, date) <= 7 && date > today) upcoming.push({ date, title: `${plural(jobs.length, "walk around job")} due`, detail: "Walk Around Job List", href: "/walk-around-checks/jobs" });
  }
  const nextWalk = input.lastWalkAround ? addMonths(input.lastWalkAround, 1) : null;
  if (nextWalk && within30(nextWalk)) upcoming.push({ date: nextWalk, title: "Monthly walk around check", detail: "Walk Around Checks", href: "/walk-around-checks" });
  if (!nextWalk || nextWalk < today) act.push({ label: nextWalk ? `Monthly walk around check — last done ${formatDate(input.lastWalkAround)}` : "Monthly walk around check — none submitted", module: "Walk Around", due: "Overdue", tone: "overdue", owner: "Unassigned", cta: "Start check", href: "/walk-around-checks", rank: nextWalk ? daysBetween(nextWalk, today) : 9000 });

  // ---- Contractors
  const validVisitors = input.visitorSignatures.filter(s => addMonths(s.signed_at.slice(0, 10), VISITOR_VALID_MONTHS) >= today).length;
  const expiredVisitors = input.visitorSignatures.length - validVisitors;

  const tone = { overdue: 0, outstanding: 1, soon: 2 };
  act.sort((a, b) => tone[a.tone] - tone[b.tone] || b.rank - a.rank);
  upcoming.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

  const modules: ModuleCard[] = [
    { key: "fire", label: "Fire Safety", headline: fireOverdue ? `${fireOverdue} overdue` : "Up to date", detail: [testAge === null ? "Alarm test never logged" : `Alarm test ${plural(testAge, "day")} ago`, drillLate ? "drill due now" : `drill due ${formatDate(drillDue)}`].join(" · "), rag: fireOverdue ? "red" : "green", href: "/fire-safety", progress: null },
    { key: "near-miss", label: "Near Misses", headline: pending.length ? `${pending.length} unreviewed` : "All reviewed", detail: `${input.nearMisses.length - pending.length} reviewed${pending.length ? ` · oldest ${plural(oldestDays, "day")}` : ""}`, rag: !pending.length ? "green" : oldestDays > NEAR_MISS_REVIEW_DAYS ? "red" : "amber", href: "/near-miss", progress: null },
    { key: "talks", label: "Toolbox Talks", headline: talkTotals.percent === null ? "Nothing to sign" : `${talkTotals.percent}% signed`, detail: `${talkTotals.done} of ${talkTotals.required} · ${mandatoryTalks.owed} mandatory outstanding`, rag: ragFor(talkTotals.percent), href: "/toolbox-talks", progress: talkTotals.percent },
    { key: "coshh", label: "COSHH", headline: coshhOverdue.length ? `${coshhOverdue.length} overdue` : `${assessed.length} current`, detail: coshhOverdue.length ? `${reviewYears.length ? `Review due since ${reviewYears[0]}${reviewYears.length > 1 ? `–${reviewYears[reviewYears.length - 1].slice(2)}` : ""}` : "No review dates"} · ${coshhBriefed.done} of ${coshhBriefed.required} briefings` : `${coshhBriefed.done} of ${coshhBriefed.required} briefings signed`, rag: coshhOverdue.length ? "red" : ragFor(coshhBriefed.percent), href: "/coshh", progress: null },
    { key: "inductions", label: "Site Inductions", headline: inductionTotals.percent === null ? "Nothing to sign" : `${inductionTotals.percent}% inducted`, detail: `${plural(inductions.length, "induction")} · ${inductionTotals.owed} sign-offs outstanding`, rag: ragFor(inductionTotals.percent), href: "/site-inductions", progress: inductionTotals.percent },
    { key: "rams", label: "RAMS", headline: `${input.rams.length} listed`, detail: `${ramsLate} past review date · ${ramsMandatory.percent === null ? "no mandatory sign-offs" : `${ramsMandatory.percent}% of mandatory signed`}`, rag: ramsLate ? "red" : ragFor(ramsMandatory.percent), href: "/rams", progress: ramsMandatory.percent },
    { key: "walk", label: "Walk Around", headline: `${plural(openJobs.length, "open job")}`, detail: `${lateJobs.length} overdue · ${nextWalk ? `next check ${formatDate(nextWalk)}` : "no check submitted"}`, rag: lateJobs.length ? "red" : openJobs.length ? "amber" : "green", href: "/walk-around-checks/jobs", progress: null },
    { key: "contractors", label: "Contractors", headline: plural(validVisitors, "visitor"), detail: input.visitorSignatures.length ? `inducted in the last ${VISITOR_VALID_MONTHS} months · ${expiredVisitors} expired` : "No visitor inductions signed yet", rag: validVisitors ? "green" : "amber", href: "/site-inductions", progress: null },
  ];

  return {
    score: pct(onTime, total),
    onTime, total,
    overdue: act.filter(a => a.tone === "overdue").length,
    dueSoon: soonJobs.length,
    signaturesOwed: owed,
    unassigned: openJobs.filter(j => !j.assigned_name).length,
    modules, act, upcoming, signOff,
    nearMiss: { byMonth, year, pending: pending.length, oldestDays, total: input.nearMisses.length },
    coshh: { assessed: assessed.length, overdue: coshhOverdue.length, notAssessed: input.coshh.filter(a => a.status === "not_assessed"), listed: input.coshh.filter(isAssessed) },
  };
}
export type HsDashboard = ReturnType<typeof buildHsDashboard>;
