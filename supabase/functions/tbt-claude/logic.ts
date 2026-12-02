// Pure helpers for the Toolbox Talks Claude service. No network or database access here, so the
// rules (what Claude may write, what is stripped before sending) can be tested on their own.

export const PROMPT_VERSION = "tbt-2026-12-02";

export const ACTIONS = [
  "write_from_idea", "write_from_event", "check_standard", "rewrite_section", "check_facts",
  "translate", "convert_upload", "suggest_ideas", "bank_gaps", "ask",
] as const;
export type TbtClaudeAction = (typeof ACTIONS)[number];

/** First drafts and conversions use the drafting model; checks, rewrites and translations the checking model. */
export function modelFor(action: TbtClaudeAction, models: { draft?: string; check?: string }): string {
  const drafting = action === "write_from_idea" || action === "write_from_event" || action === "convert_upload";
  return (drafting ? models.draft : models.check) || models.check || models.draft || "";
}

export const AUDIENCE_FORMATS = ["shared", "separate", "drivers_only", "yard_only", "all_staff"] as const;
export type AudienceFormat = (typeof AUDIENCE_FORMATS)[number];
export const SECTIONS = ["why", "key_hazards", "expectations", "key_messages", "discussion_questions"] as const;
export type SectionKey = (typeof SECTIONS)[number];

const strings = { type: "array", items: { type: "string" } };
const expectationsSchema = {
  type: "object",
  properties: { shared: strings, drivers: strings, yard: strings, emergency_steps: strings },
  required: ["shared", "drivers", "yard", "emergency_steps"],
};
const contentProps = {
  why: { type: "string", description: "Short intro, 3-5 bullets (each on its own line starting with '- '), one closing line." },
  key_hazards: { ...strings, description: "5 to 7 hazards" },
  expectations: expectationsSchema,
  key_messages: { ...strings, description: "Exactly 5 one-line messages" },
  discussion_questions: { ...strings, description: "Exactly 5 questions" },
};
const sourcesSchema = {
  type: "array",
  items: {
    type: "object",
    properties: {
      claim: { type: "string" }, label: { type: "string" },
      url: { type: ["string", "null"] }, verified: { type: "boolean" },
    },
    required: ["claim", "label", "url", "verified"],
  },
};

export const TOOLS = {
  submit_talk: {
    name: "submit_talk",
    description: "Submit the finished toolbox talk in house sections.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Title only. Never include a TBT number." },
        audience_format: { type: "string", enum: AUDIENCE_FORMATS },
        duration_minutes: { type: "integer" },
        ...contentProps,
        sources: sourcesSchema,
        overlaps: { type: "array", items: { type: "object", properties: { talk_number: { type: "integer" }, note: { type: "string" } }, required: ["talk_number", "note"] } },
        notes_for_reviewer: { type: "string" },
      },
      required: ["title", "audience_format", "duration_minutes", "why", "key_hazards", "expectations", "key_messages", "discussion_questions", "sources", "overlaps", "notes_for_reviewer"],
    },
  },
  submit_standard_check: {
    name: "submit_standard_check",
    description: "Report whether the talk meets each rule of the writing standard.",
    input_schema: {
      type: "object",
      properties: {
        checks: { type: "array", items: { type: "object", properties: {
          section: { type: "string", enum: [...SECTIONS, "general"] }, rule: { type: "string" },
          pass: { type: "boolean" }, issue: { type: "string" }, fix: { type: "string" },
        }, required: ["section", "rule", "pass", "issue", "fix"] } },
        summary: { type: "string" },
      },
      required: ["checks", "summary"],
    },
  },
  submit_edits: {
    name: "submit_edits",
    description: "Suggest replacement wording. Include only the sections you are changing.",
    input_schema: {
      type: "object",
      properties: { explanation: { type: "string" }, changes: { type: "object", properties: contentProps } },
      required: ["explanation", "changes"],
    },
  },
  submit_sources: {
    name: "submit_sources",
    description: "List every factual claim in the talk with its source, or mark it unverified.",
    input_schema: { type: "object", properties: { sources: sourcesSchema }, required: ["sources"] },
  },
  submit_translations: {
    name: "submit_translations",
    description: "Submit the translations with an English back-translation of each.",
    input_schema: {
      type: "object",
      properties: { translations: { type: "array", items: { type: "object", properties: {
        language: { type: "string", enum: ["pl", "uk", "ro"] },
        content: { type: "object", properties: { title: { type: "string" }, ...contentProps }, required: ["title", ...SECTIONS] },
        back_translation: { type: "string" },
      }, required: ["language", "content", "back_translation"] } } },
      required: ["translations"],
    },
  },
  submit_ideas: {
    name: "submit_ideas",
    description: "Suggest up to 10 new talk ideas that are not already in the library or ideas bank.",
    input_schema: {
      type: "object",
      properties: { ideas: { type: "array", maxItems: 10, items: { type: "object", properties: {
        audience: { type: "string", enum: ["drivers", "yard", "all_staff"] }, topic: { type: "string" }, area: { type: "string" },
        covers: { type: "string" }, why_now: { type: "string" }, priority: { type: "string", enum: ["high", "medium", "low"] },
        format: { type: "string", enum: AUDIENCE_FORMATS }, format_reason: { type: "string" },
      }, required: ["audience", "topic", "area", "covers", "why_now", "priority", "format", "format_reason"] } } },
      required: ["ideas"],
    },
  },
  submit_gaps: {
    name: "submit_gaps",
    description: "Suggest up to 3 talks worth keeping ready in the bank.",
    input_schema: {
      type: "object",
      properties: { gaps: { type: "array", maxItems: 3, items: { type: "object", properties: {
        topic: { type: "string" }, reason: { type: "string" },
        audience: { type: "string", enum: ["drivers", "yard", "all_staff"] }, format: { type: "string", enum: AUDIENCE_FORMATS },
      }, required: ["topic", "reason", "audience", "format"] } } },
      required: ["gaps"],
    },
  },
} as const;

export function toolFor(action: TbtClaudeAction) {
  switch (action) {
    case "write_from_idea": case "write_from_event": case "convert_upload": return TOOLS.submit_talk;
    case "check_standard": return TOOLS.submit_standard_check;
    case "rewrite_section": case "ask": return TOOLS.submit_edits;
    case "check_facts": return TOOLS.submit_sources;
    case "translate": return TOOLS.submit_translations;
    case "suggest_ideas": return TOOLS.submit_ideas;
    case "bank_gaps": return TOOLS.submit_gaps;
  }
}

export const ROLE_PROMPT = `You write toolbox talks for Clews Recycling, a skip, RoRo and waste-recycling company in England with HGV drivers and yard staff. Many staff speak Polish, Ukrainian or Romanian as a first language.
Write in plain UK English: short sentences, everyday words, "we" and "our yard". Be firm about rules. No jargon without a plain explanation.
Follow the writing standard exactly: section order, bullet counts, exactly 5 key messages and 5 discussion questions (at least one about our own site and one "what would you do" scenario), two A4 pages maximum.
Shared talks put role-specific actions under Drivers and Yard sub-headings.
Never invent statistics, dates, case details or legal requirements. Every factual claim goes into sources with a URL, or is marked unverified. If a law item's verification is "check" or "planned", say the date may change.
Do not repeat an existing talk. If the topic overlaps, name the talk and link to it rather than duplicating it.
Never include personal names from incident reports.
Never write a TBT number into a title.
You draft and suggest only. You cannot approve, bank, schedule or publish a talk; a named person does that.`;

type StandardRow = { sections?: unknown; rules?: unknown; version?: number };
export function standardText(standard: StandardRow | null): string {
  if (!standard) return "Writing standard: not available.";
  const sections = Array.isArray(standard.sections) ? standard.sections as { order?: number; name?: string; rule?: string }[] : [];
  const rules = Array.isArray(standard.rules) ? standard.rules as { name?: string; rule?: string }[] : [];
  return [
    `Writing standard, version ${standard.version ?? "?"}`,
    ...[...sections].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(s => `${s.order}. ${s.name}: ${s.rule}`),
    ...rules.map(r => `Rule - ${r.name}: ${r.rule}`),
  ].join("\n");
}

/** System blocks repeat on every call, so each is marked for prompt caching. */
export function systemBlocks(standard: StandardRow | null, companyProfile: unknown) {
  const cache = { cache_control: { type: "ephemeral" } };
  return [
    { type: "text", text: ROLE_PROMPT, ...cache },
    { type: "text", text: standardText(standard), ...cache },
    { type: "text", text: `Company profile: ${JSON.stringify(companyProfile ?? {})}`, ...cache },
  ];
}

/** Strip emails, phone numbers, vehicle registrations and names that follow a title or role word. */
export function anonymise(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email removed]")
    .replace(/(?:\+44\s?|\b0)\d(?:[\s-]?\d){8,9}\b/g, "[phone removed]")
    .replace(/\b[A-Z]{2}\d{2}\s?[A-Z]{3}\b/g, "[registration removed]")
    .replace(/\b[A-Z]\d{1,3}\s?[A-Z]{3}\b/g, "[registration removed]")
    .replace(/\b(Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/g, "[name removed]")
    .replace(/\b((?:d|D)river|(?:o|O)perator|(?:b|B)anksman|(?:s|S)upervisor|(?:m|M)anager|(?:c|C)olleague|(?:e|E)mployee|(?:w|W)orker|(?:l|L)abourer)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/g, "$1 [name removed]");
}

const list = (value: unknown, max = 20): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").map(v => v.trim()).filter(Boolean).slice(0, max) : [];
const text = (value: unknown, max = 6000): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

export function cleanTitle(value: unknown): string {
  return text(value, 200).replace(/\bTBT[\s\-]*\d+\s*(v\d+)?[\s:–—-]*/gi, "").replace(/\s{2,}/g, " ").trim() || "Untitled talk";
}

export function cleanExpectations(value: unknown) {
  const o = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return { shared: list(o.shared), drivers: list(o.drivers), yard: list(o.yard), emergency_steps: list(o.emergency_steps) };
}

export function cleanSources(value: unknown) {
  return (Array.isArray(value) ? value : []).slice(0, 40).flatMap(raw => {
    const s = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const claim = text(s.claim, 500);
    if (!claim) return [];
    const url = typeof s.url === "string" && /^https?:\/\//i.test(s.url.trim()) ? s.url.trim().slice(0, 500) : null;
    // A claim with no web address can never count as verified, whatever the model says.
    return [{ claim, label: text(s.label, 200), url, verified: s.verified === true && !!url }];
  });
}

export function cleanContent(input: Record<string, unknown>) {
  return {
    why: text(input.why),
    key_hazards: list(input.key_hazards),
    expectations: cleanExpectations(input.expectations),
    key_messages: list(input.key_messages),
    discussion_questions: list(input.discussion_questions),
  };
}

const GROUPS: Record<AudienceFormat, string[]> = {
  shared: ["driver", "yard"], separate: ["driver", "yard"], drivers_only: ["driver"], yard_only: ["yard"],
  all_staff: ["driver", "yard", "office", "management"],
};
export const groupsForFormat = (format: AudienceFormat) => GROUPS[format];

/** Rows for a talk Claude drafted. There is deliberately no status here: the database starts every
 *  new talk as a draft, and only a named person can move it on. */
export function draftRows(input: Record<string, unknown>, opts: { ownerId: string; ideaId?: string | null; area?: string | null }) {
  const format = (AUDIENCE_FORMATS as readonly string[]).includes(String(input.audience_format)) ? input.audience_format as AudienceFormat : "shared";
  const minutes = Number(input.duration_minutes);
  return {
    talk: {
      title: cleanTitle(input.title),
      audience_format: format,
      audience_groups: groupsForFormat(format),
      duration_minutes: Number.isFinite(minutes) ? Math.min(60, Math.max(5, Math.round(minutes))) : 15,
      owner_id: opts.ownerId,
      source_idea_id: opts.ideaId ?? null,
      area: opts.area ?? null,
    },
    version: {
      version_no: 1,
      ...cleanContent(input),
      sources: cleanSources(input.sources),
      author_type: "claude" as const,
      change_note: text(input.notes_for_reviewer, 1000) || null,
    },
    overlaps: (Array.isArray(input.overlaps) ? input.overlaps : []).slice(0, 10),
  };
}

/** Only the sections asked for come back as a suggestion; anything else the model adds is dropped. */
export function cleanChanges(input: unknown, only?: SectionKey): Partial<ReturnType<typeof cleanContent>> {
  const o = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const all = cleanContent(o);
  const out: Record<string, unknown> = {};
  for (const key of SECTIONS) {
    if (only && key !== only) continue;
    if (o[key] === undefined || o[key] === null) continue;
    out[key] = all[key];
  }
  return out;
}

export const REWRITE_STYLES: Record<string, string> = {
  simpler: "Rewrite in simpler words that someone with English as a second language can follow.",
  shorter: "Make it shorter without losing a rule.",
  firmer: "Make it firmer: clear rules, no soft wording.",
  site: "Make it more specific to our own yard, vehicles and work.",
};

export function claudeErrorMessage(status: number, reason: string): string {
  if (/credit balance|billing/i.test(reason)) return "The Claude account has run out of credit. Top it up, then try again.";
  if (status === 404 || /model/i.test(reason) && /not.?found|does not exist|invalid/i.test(reason)) return "The Claude model named in the Toolbox Talks settings was not recognised. Check the model names on the Writing standard page.";
  if (status === 429 || status === 529) return "Claude is busy right now. Please try again in a minute.";
  if (status === 401 || status === 403) return "The Claude connection was refused. Check the saved Claude key.";
  return "Claude could not complete this request. Please try again.";
}
