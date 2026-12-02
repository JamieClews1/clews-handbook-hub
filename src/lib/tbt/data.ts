import type { Database } from "@/integrations/supabase/types";
import type { TbtTagVariant } from "@/components/tbt/TbtTag";

type Tables = Database["public"]["Tables"];
export type TbtIdea = Tables["tbt_ideas"]["Row"];
export type TbtPlanSlot = Tables["tbt_plan_slots"]["Row"];
export type TbtLawItem = Tables["tbt_law_items"]["Row"];
export type TbtSession = Tables["tbt_sessions"]["Row"];
export type TbtSignature = Tables["tbt_signatures"]["Row"];
export type TbtTranslation = Tables["tbt_talk_translations"]["Row"];
export type TbtStandard = Tables["tbt_standard"]["Row"];
export type TbtLanguage = Database["public"]["Enums"]["tbt_language"];
export type TbtSeason = Database["public"]["Enums"]["tbt_season"];
export type TbtFormat = Database["public"]["Enums"]["tbt_audience_format"];

export const FORMAT_LABEL: Record<TbtFormat, string> = {
  shared: "Shared", separate: "Separate", drivers_only: "Drivers only", yard_only: "Yard only", all_staff: "All staff",
};
export const FORMAT_GROUPS: Record<TbtFormat, string[]> = {
  shared: ["driver", "yard"], separate: ["driver", "yard"], drivers_only: ["driver"], yard_only: ["yard"],
  all_staff: ["driver", "yard", "office", "management"],
};
export const GROUPS = ["driver", "yard", "office", "management"] as const;
export const GROUP_LABEL: Record<string, string> = { driver: "Drivers", yard: "Yard", office: "Office", management: "Management" };
export const groupsLabel = (groups: readonly string[]) => groups.map(g => GROUP_LABEL[g] ?? g).join(", ") || "No team chosen";

export const LANGUAGES: { code: TbtLanguage; label: string; name: string }[] = [
  { code: "en", label: "EN", name: "English" },
  { code: "pl", label: "PL", name: "Polish" },
  { code: "uk", label: "UA", name: "Ukrainian" },
  { code: "ro", label: "RO", name: "Romanian" },
];
export const languageLabel = (code: string) => LANGUAGES.find(l => l.code === code)?.label ?? code.toUpperCase();

export const IDEA_AUDIENCE_LABEL = { drivers: "Drivers", yard: "Yard", all_staff: "All staff" } as const;
export const PRIORITY_TAG: Record<string, TbtTagVariant> = { high: "bad", medium: "warn", low: "neutral" };
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export const IDEA_STATUS_LABEL: Record<string, string> = {
  idea: "Idea", planned: "Planned", drafting: "Drafting", in_review: "In review", approved: "Approved",
};
export const ideaStatusTag = (status: string): TbtTagVariant =>
  status === "approved" ? "ok" : status === "drafting" ? "info" : status === "idea" ? "neutral" : "warn";

export const talkStatusTag = (status: string): TbtTagVariant =>
  status === "published" || status === "banked" || status === "approved" || status === "scheduled" ? "ok"
    : status === "retired" ? "neutral" : status === "drafting" ? "info" : "warn";

/** Meteorological seasons, as the seasonal plan uses them. */
export function seasonOfMonth(monthIndex: number): TbtSeason {
  if (monthIndex === 11 || monthIndex <= 1) return "winter";
  if (monthIndex <= 4) return "spring";
  if (monthIndex <= 7) return "summer";
  return "autumn";
}
export const SEASON_BORDER: Record<TbtSeason, string> = {
  winter: "border-t-tbt-winter", spring: "border-t-tbt-spring", summer: "border-t-tbt-summer", autumn: "border-t-tbt-autumn",
};

/** First-of-month key (yyyy-MM-01) built from calendar parts, so it cannot shift at a timezone boundary. */
export const monthKey = (year: number, monthIndex: number) => {
  const d = new Date(Date.UTC(year, monthIndex, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
};
export const todayMonthKey = (now = new Date()) => monthKey(now.getFullYear(), now.getMonth());
export function monthLabel(key: string, short = false) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: short ? "short" : "long", year: "numeric", timeZone: "UTC" });
}
export function nextMonths(count: number, fromKey = todayMonthKey()): string[] {
  const [y, m] = fromKey.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => monthKey(y, m - 1 + i));
}
export const seasonOfKey = (key: string) => seasonOfMonth(Number(key.split("-")[1]) - 1);

/** Monday of an ISO week. */
export function isoWeekStart(year: number, week: number): Date {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + (week - 1) * 7);
  return monday;
}
export function isoWeekOf(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return { year: d.getUTCFullYear(), week: Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7) };
}
/** The next `count` weeks from today, each with the month its Thursday falls in (the ISO rule). */
export function upcomingWeeks(count: number, now = new Date()) {
  const { year, week } = isoWeekOf(now);
  const start = isoWeekStart(year, week);
  return Array.from({ length: count }, (_, i) => {
    const monday = new Date(start); monday.setUTCDate(start.getUTCDate() + i * 7);
    const thursday = new Date(monday); thursday.setUTCDate(monday.getUTCDate() + 3);
    const w = isoWeekOf(new Date(thursday.getUTCFullYear(), thursday.getUTCMonth(), thursday.getUTCDate()));
    return {
      week: w.week, month: monthKey(thursday.getUTCFullYear(), thursday.getUTCMonth()),
      label: `Week ${w.week} · from ${monday.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`,
    };
  });
}

/** Next free idea code for an audience: D for drivers, Y for yard, A for all staff. */
export function nextIdeaCode(audience: keyof typeof IDEA_AUDIENCE_LABEL, codes: readonly string[]): string {
  const prefix = audience === "drivers" ? "D" : audience === "yard" ? "Y" : "A";
  const max = codes.reduce((m, c) => {
    const hit = new RegExp(`^${prefix}(\\d+)$`).exec(c);
    return hit ? Math.max(m, Number(hit[1])) : m;
  }, 0);
  return `${prefix}${String(max + 1).padStart(2, "0")}`;
}

/** A banked talk is ready when its English is approved and every language the company needs has a translation (translations have no review step). */
export function bankReady(row: { status: string | null; english_approved: boolean | null; approved_languages: string[] | null }, needed: readonly string[]) {
  if (row.status === "in_review" || row.status === "drafting") return false;
  return !!row.english_approved && needed.every(l => (row.approved_languages ?? []).includes(l));
}

export const londonDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const londonDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });

export function csvCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
export function downloadCsv(name: string, rows: unknown[][]) {
  const blob = new Blob(["\ufeff" + rows.map(r => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const errorText = (error: unknown, fallback = "That could not be saved. Please try again.") =>
  error instanceof Error ? error.message
    : typeof error === "object" && error && "message" in error && typeof error.message === "string" ? error.message : fallback;

export const DECLARATIONS: Record<TbtLanguage, string> = {
  en: "I have read, understood and will follow the instructions in this Toolbox Talk. I will ask my supervisor if anything is unclear.",
  pl: "Przeczytałem(-am) i zrozumiałem(-am) tę pogadankę i będę przestrzegać zawartych w niej zasad. Jeśli coś będzie niejasne, zapytam przełożonego.",
  uk: "Я прочитав(-ла) і зрозумів(-ла) цей інструктаж та дотримуватимуся його правил. Якщо щось буде незрозуміло, я запитаю у свого керівника.",
  ro: "Am citit și am înțeles această instruire și voi respecta regulile din ea. Dacă ceva nu este clar, îl voi întreba pe supervizorul meu.",
};

export type TalkContent = {
  title?: string; why: string; key_hazards: string[];
  expectations: { shared: string[]; drivers: string[]; yard: string[]; emergency_steps: string[] };
  key_messages: string[]; discussion_questions: string[];
};
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** Read a version or a translation's content as the same shape, whatever is missing. */
export function talkContent(value: unknown): TalkContent {
  const o = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const e = o.expectations && typeof o.expectations === "object" ? (o.expectations as Record<string, unknown>) : {};
  return {
    title: typeof o.title === "string" ? o.title : undefined,
    why: typeof o.why === "string" ? o.why : "",
    key_hazards: strs(o.key_hazards),
    expectations: { shared: strs(e.shared), drivers: strs(e.drivers), yard: strs(e.yard), emergency_steps: strs(e.emergency_steps) },
    key_messages: strs(o.key_messages),
    discussion_questions: strs(o.discussion_questions),
  };
}
/** The screens shown one at a time when a talk is presented. */
export function presentSlides(c: TalkContent) {
  const e = c.expectations;
  return [
    { title: "Why we are talking about this", text: c.why, items: [] as string[], numbered: false },
    { title: "Key hazards", text: "", items: c.key_hazards, numbered: false },
    ...(e.shared.length ? [{ title: "What we expect from you", text: "", items: e.shared, numbered: false }] : []),
    ...(e.drivers.length ? [{ title: "What we expect · Drivers", text: "", items: e.drivers, numbered: false }] : []),
    ...(e.yard.length ? [{ title: "What we expect · Yard", text: "", items: e.yard, numbered: false }] : []),
    ...(e.emergency_steps.length ? [{ title: "In an emergency", text: "", items: e.emergency_steps, numbered: true }] : []),
    { title: "Key messages", text: "", items: c.key_messages, numbered: true },
  ].filter(s => s.text.trim() || s.items.length);
}
