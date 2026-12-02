export interface TalkSource { claim: string; label: string; url: string | null; verified: boolean }
export type ClaudeChanges = Partial<{
  why: string; key_hazards: string[]; key_messages: string[]; discussion_questions: string[];
  expectations: { shared: string[]; drivers: string[]; yard: string[]; emergency_steps: string[] };
}>;

const LABEL: Record<string, string> = {
  why: "Why we are talking about this", key_hazards: "Key hazards", expectations: "What we expect from you",
  key_messages: "Key messages", discussion_questions: "Discussion questions",
};
const SUB: Record<string, string> = { shared: "Shared", drivers: "Drivers", yard: "Yard", emergency_steps: "Emergency steps" };

function asText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.filter(v => typeof v === "string" && v.trim()).map(v => `• ${v.trim()}`).join("\n");
  if (value && typeof value === "object")
    return Object.entries(SUB).map(([k, label]) => {
      const lines = asText((value as Record<string, unknown>)[k]);
      return lines ? `${label}\n${lines}` : "";
    }).filter(Boolean).join("\n\n");
  return "";
}

/** Before and after wording for each section a suggestion would really change. */
export function changedSections(current: Record<string, unknown>, changes: ClaudeChanges) {
  return Object.keys(LABEL).flatMap(key => {
    if (!(key in changes)) return [];
    const before = asText(current[key]), after = asText((changes as Record<string, unknown>)[key]);
    return before === after ? [] : [{ key, label: LABEL[key], before, after }];
  });
}

/** Facts recorded on a version. A claim only counts as verified when it has a web address. */
export function sourceList(value: unknown): TalkSource[] {
  return (Array.isArray(value) ? value : []).flatMap(raw => {
    const s = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    if (typeof s.claim !== "string" || !s.claim.trim()) return [];
    const url = typeof s.url === "string" && /^https?:\/\//i.test(s.url) ? s.url : null;
    return [{ claim: s.claim, label: typeof s.label === "string" ? s.label : "", url, verified: s.verified === true && !!url }];
  });
}

/** Approval needs every fact verified, or a written note accepting the unverified ones. */
export function approvalBlockedByFacts(sources: unknown, note: string): boolean {
  return sourceList(sources).some(s => !s.verified) && !note.trim();
}
