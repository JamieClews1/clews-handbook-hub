import { marked } from "marked";
import { AUDIENCE_LABELS, talkNumber } from "./toolbox-talk-list";

/**
 * Toolbox Talk Bank: pre-written talks held until a manager publishes one.
 * A banked talk is never live; publishing copies it into a new live talk.
 */
export const BANK_CATEGORIES = [
  "Vehicles & Driving", "Yard & Plant", "Weather & Seasonal", "Health & Welfare",
  "PPE", "Fire", "Manual Handling", "Other",
] as const;
export const BANK_SEASONS = ["All year", "Winter", "Spring", "Summer", "Autumn"] as const;
export const BANK_AUDIENCES = ["driver", "yard", "office", "management"] as const;
export type BankStatus = "draft" | "ready" | "archived";

export interface BankTalk {
  id: string;
  title: string;
  summary: string;
  body: string;
  category: string;
  suggested_audience: string[];
  duration_minutes: number | null;
  season: string;
  default_mandatory: boolean;
  source: string | null;
  source_ref: string | null;
  status: BankStatus;
  times_used: number;
  last_used_at: string | null;
  created_at: string;
}

/** A live talk that was published from the bank. */
export interface BankUse {
  id: string;
  reference_code: string;
  template_id: string | null;
  created_date: string;
}

/** The fields the portal picks up from a talk written in Claude. */
export interface ParsedBankTalk {
  title: string;
  summary: string;
  /** Talk wording as HTML (sanitised where it is shown). */
  body: string;
  category: string;
  suggested_audience: string[];
  duration_minutes: number | null;
  season: string;
  default_mandatory: boolean;
  source_ref: string;
  /** Section headings found in the talk. */
  sections: string[];
  /** Problems that stop the talk being saved. */
  errors: string[];
  /** Things worth checking that do not stop a save. */
  warnings: string[];
}

export const EXPECTED_SECTIONS = [
  "Why we are talking about this", "Key points", "Discussion questions", "Actions / what we expect",
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

const pick = <T extends string>(options: readonly T[], value: string, fallback: T): { value: T; matched: boolean } => {
  const hit = options.find((o) => norm(o) === norm(value));
  return hit ? { value: hit, matched: true } : { value: fallback, matched: false };
};

/** "Drivers, Yard" or ["Drivers"] -> ["driver", "yard"]; "All" means every group. */
export function parseAudience(value: unknown): string[] {
  const parts = Array.isArray(value) ? value.map(String) : String(value ?? "").split(/[,;/&]|\band\b/i);
  const out: string[] = [];
  for (const raw of parts) {
    const n = norm(raw);
    if (!n) continue;
    if (n === "all" || n === "allstaff" || n === "everyone") return [...BANK_AUDIENCES];
    const key = BANK_AUDIENCES.find((k) => n === k || n === norm(AUDIENCE_LABELS[k]) || n === `${k}s` || n === `${k}staff` || n === `${k}team`);
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

const truthy = (v: unknown) => v === true || /^(true|yes|y|1)$/i.test(String(v ?? "").trim());

export const markdownToHtml = (md: string): string =>
  String(marked.parse(md ?? "", { async: false, gfm: true })).trim();

const plain = (md: string) => md.replace(/^#+\s.*$/gm, "").replace(/[*_`>#-]/g, "").replace(/\s+/g, " ").trim();

function build(fields: Record<string, unknown>, bodyMd: string): ParsedBankTalk {
  const errors: string[] = [];
  const warnings: string[] = [];
  const title = String(fields.title ?? "").trim();
  if (!title) errors.push("Title is missing");
  const suggested_audience = parseAudience(fields.audience ?? fields.suggested_audience);
  if (suggested_audience.length === 0) errors.push("Audience is missing (Drivers, Yard, Office or Management)");
  if (!bodyMd.trim()) errors.push("The talk has no wording");

  const categoryText = String(fields.category ?? "").trim();
  const category = pick(BANK_CATEGORIES, categoryText, "Other");
  if (categoryText && !category.matched) warnings.push(`Category "${categoryText}" isn't one of ours, so it is filed under Other`);
  const seasonText = String(fields.season ?? "").trim();
  const season = pick(BANK_SEASONS, seasonText, "All year");
  if (seasonText && !season.matched) warnings.push(`Season "${seasonText}" wasn't recognised, so it is set to All year`);

  const minutes = parseInt(String(fields.duration ?? fields.duration_minutes ?? ""), 10);
  const sections = [...bodyMd.matchAll(/^##\s+(.+?)\s*#*$/gm)].map((m) => m[1].trim());
  const missing = EXPECTED_SECTIONS.filter((s) => !sections.some((f) => norm(f) === norm(s)));
  if (bodyMd.trim() && missing.length) warnings.push(`Usual sections not found: ${missing.join(", ")}`);

  const summary = String(fields.summary ?? "").trim() || plain(bodyMd).slice(0, 160);
  return {
    title, summary, body: markdownToHtml(bodyMd), category: category.value, suggested_audience,
    duration_minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
    season: season.value, default_mandatory: truthy(fields.mandatory ?? fields.default_mandatory),
    source_ref: String(fields.source_ref ?? "").trim().replace(/^\(optional\)$/i, ""),
    sections, errors, warnings,
  };
}

/** Reads one talk in the agreed layout: details between --- lines, then the talk itself. */
export function parseTalkMarkdown(text: string): ParsedBankTalk {
  const src = String(text ?? "").replace(/\r\n?/g, "\n").trim();
  const fields: Record<string, string> = {};
  let body = src;
  const fm = src.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (fm) {
    for (const line of fm[1].split("\n")) {
      const m = line.match(/^\s*([A-Za-z_ ]+?)\s*:\s*(.*)$/);
      if (m) fields[m[1].trim().toLowerCase().replace(/\s+/g, "_")] = m[2].trim().replace(/^["']|["']$/g, "");
    }
    body = fm[2].trim();
  }
  if (!fields.title) {
    const h1 = body.match(/^#\s+(.+)$/m);
    if (h1) { fields.title = h1[1].trim(); body = body.replace(h1[0], "").trim(); }
  }
  return build(fields, body);
}

/** Reads a list of talks from a .json file: [{ title, audience, body, ... }]. */
export function parseBankJson(text: string): ParsedBankTalk[] {
  const data = JSON.parse(text);
  if (!Array.isArray(data)) throw new Error("The file must contain a list of talks");
  return data.map((row) => {
    const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
    return build(r, String(r.body ?? r.content ?? ""));
  });
}

/** Meteorological season for a calendar key such as "2026-12-02". */
export function seasonFor(dateKey: string): string {
  const month = Number(dateKey.slice(5, 7));
  if (month === 12 || month <= 2) return "Winter";
  if (month <= 5) return "Spring";
  if (month <= 8) return "Summer";
  return "Autumn";
}

const daysBetween = (fromKey: string, toKey: string) =>
  Math.round((Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / 86_400_000);

export const usedWithinDays = (lastUsed: string | null, todayKey: string, days: number): boolean =>
  !!lastUsed && daysBetween(lastUsed.slice(0, 10), todayKey) <= days;

/** Up to four ready talks for the current season that have not been used in the last 12 months. */
export function suggestedTalks(talks: BankTalk[], todayKey: string, max = 4): BankTalk[] {
  const season = seasonFor(todayKey);
  return talks
    .filter((t) => t.status === "ready" && t.season === season && !usedWithinDays(t.last_used_at, todayKey, 365))
    .sort((a, b) => String(a.last_used_at ?? "").localeCompare(String(b.last_used_at ?? "")) || a.title.localeCompare(b.title))
    .slice(0, max);
}

export interface BankFilters {
  q: string; category: string; audience: string; season: string; duration: string; usage: string; showArchived: boolean;
}
export type BankSort = "recent" | "title" | "least-used";

export function filterBank(talks: BankTalk[], f: BankFilters, todayKey: string): BankTalk[] {
  const q = f.q.trim().toLowerCase();
  return talks.filter((t) => {
    if (t.status === "archived" && !f.showArchived) return false;
    if (q && !`${t.title} ${t.summary} ${t.category} ${t.source_ref ?? ""}`.toLowerCase().includes(q)) return false;
    if (f.category && t.category !== f.category) return false;
    if (f.audience && !t.suggested_audience.includes(f.audience)) return false;
    if (f.season && t.season !== f.season) return false;
    const mins = t.duration_minutes;
    if (f.duration === "short" && !(mins != null && mins <= 10)) return false;
    if (f.duration === "medium" && !(mins != null && mins > 10 && mins <= 20)) return false;
    if (f.duration === "long" && !(mins != null && mins > 20)) return false;
    if (f.usage === "never" && t.times_used > 0) return false;
    if (f.usage === "used" && t.times_used === 0) return false;
    if (f.usage === "recent" && !usedWithinDays(t.last_used_at, todayKey, 365)) return false;
    return true;
  });
}

export function sortBank(talks: BankTalk[], sort: BankSort): BankTalk[] {
  const list = [...talks];
  if (sort === "title") return list.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "least-used") {
    // Never-used talks first, then the longest since last delivered.
    return list.sort((a, b) => String(a.last_used_at ?? "").localeCompare(String(b.last_used_at ?? "")) || a.title.localeCompare(b.title));
  }
  return list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

/** "2026-11-18" -> "18/11/2026". */
export const ukDate = (key: string | null | undefined): string => {
  const m = String(key ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

export const usageLabel = (t: Pick<BankTalk, "times_used" | "last_used_at">): string =>
  t.times_used > 0 ? `Used ${t.times_used}×${t.last_used_at ? ` · last ${ukDate(t.last_used_at)}` : ""}` : "Never used";

/** Live talks published from one banked talk, newest first. */
export const usesOf = (templateId: string, uses: BankUse[]): BankUse[] =>
  uses.filter((u) => u.template_id === templateId)
    .sort((a, b) => String(b.created_date).localeCompare(String(a.created_date)) || talkNumber(b.reference_code) - talkNumber(a.reference_code));

/** Warning text when the same banked talk went out in the last 90 days, otherwise null. */
export function recentDeliveryWarning(talk: BankTalk, uses: BankUse[], todayKey: string, days = 90): string | null {
  const last = usesOf(talk.id, uses)[0];
  if (last && last.created_date.slice(0, 10) > todayKey) {
    return `This talk is already scheduled as ${last.reference_code} for ${ukDate(last.created_date)}. Publish again?`;
  }
  if (last && usedWithinDays(last.created_date, todayKey, days)) {
    return `This talk was delivered as ${last.reference_code} on ${ukDate(last.created_date)}. Publish again?`;
  }
  if (!last && usedWithinDays(talk.last_used_at, todayKey, days)) {
    return `This talk was last delivered on ${ukDate(talk.last_used_at)}. Publish again?`;
  }
  return null;
}

export interface StaffMember { id: string; full_name?: string | null; user_types?: string[] | null }

/** People in one audience group. */
export const groupSize = (staff: StaffMember[], type: string): number =>
  staff.filter((p) => (p.user_types ?? []).includes(type)).length;

/** People who will be asked to sign: in a chosen group or named, each counted once. */
export const signOffCount = (staff: StaffMember[], userTypes: string[], assignedUsers: string[] = []): number =>
  staff.filter((p) => (p.user_types ?? []).some((t) => userTypes.includes(t)) || assignedUsers.includes(p.id)).length;

/** ["driver", "yard"] -> "Drivers & Yard". */
export function audienceText(userTypes: string[]): string {
  const labels = userTypes.map((t) => AUDIENCE_LABELS[t] ?? t);
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} & ${labels[labels.length - 1]}`;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Adds local site notes to the end of this live talk only. */
export function withSiteNotes(html: string, notes: string): string {
  const text = notes.trim();
  if (!text) return html;
  const paras = text.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `${html}<h2>Site notes</h2>${paras}`;
}
