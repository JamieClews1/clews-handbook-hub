import { parseBankJson, type ParsedBankTalk } from "../toolbox-talk-bank";

export interface DraftTalkInput {
  title: string;
  audience: string[];
  body_markdown: string;
  category?: string;
  season?: string;
  duration_minutes?: number;
  mandatory?: boolean;
  summary?: string;
  source_ref?: string;
}

/**
 * Wording arriving from a connected assistant is never checked on screen first, so written-in
 * HTML is neutralised and only web/email links survive before it is stored.
 */
export function safeTalkMarkdown(md: string): string {
  return String(md ?? "").replace(/</g, "&lt;");
}

export function safeTalkHtml(html: string): string {
  return html.replace(/\s(href|src)="(?!https?:\/\/|mailto:)[^"]*"/gi, "");
}

/** Reads a connected assistant's talk with the same rules as Import from Claude. */
export function draftFromAssistant(input: DraftTalkInput): ParsedBankTalk {
  const [talk] = parseBankJson(JSON.stringify([{
    title: input.title, audience: input.audience, body: safeTalkMarkdown(input.body_markdown),
    category: input.category ?? "", season: input.season ?? "", duration: input.duration_minutes ?? "",
    mandatory: input.mandatory ?? false, summary: input.summary ?? "", source_ref: input.source_ref ?? "",
  }]));
  return { ...talk, body: safeTalkHtml(talk.body) };
}

/** The bank row for an assistant's talk: always a Draft, never live. */
export function bankRowFromDraft(talk: ParsedBankTalk, userId: string | null) {
  return {
    title: talk.title.trim().slice(0, 200),
    summary: talk.summary.trim().slice(0, 400),
    body: talk.body,
    category: talk.category,
    suggested_audience: talk.suggested_audience,
    duration_minutes: talk.duration_minutes,
    season: talk.season,
    default_mandatory: talk.default_mandatory,
    source: "Claude (connected)",
    source_ref: talk.source_ref.slice(0, 300) || null,
    status: "draft" as const,
    created_by: userId,
  };
}
