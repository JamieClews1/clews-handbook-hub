import { londonDate, type TbtSession, type TbtSignature } from "./data";

/** Group label the one-off copy gave to sign-offs taken on the earlier Toolbox Talks page. */
export const EARLIER_PAGE_GROUP = "Sign-offs from the earlier Toolbox Talks page";

type SessionKind = Pick<TbtSession, "source" | "group_label">;
export const fromEarlierPage = (s: SessionKind) => s.source === "legacy_paper" && s.group_label === EARLIER_PAGE_GROUP;

/** Copied sign-offs were signed on screen, so they are never described as a paper sheet. */
export const sessionKindLabel = (s: SessionKind) =>
  s.source === "live" ? "Live session" : s.source === "remote" ? "Read and sign" : fromEarlierPage(s) ? "Earlier Toolbox Talks page" : "Paper sheet";

export const signatureMethodLabel = (s: Pick<TbtSignature, "method" | "signature_svg">) =>
  s.method === "tablet" ? "On the tablet" : s.method === "remote_link" ? "Read and signed" : s.signature_svg ? "Signed on screen on the earlier page" : "Paper sheet";

/** Sign-offs that still stand: one replaced by a later signature is left out. */
export function standingSignoffs<T extends { id: string; replaces_signature_id: string | null; signed_at: string }>(signatures: readonly T[]): T[] {
  const replaced = new Set(signatures.map(s => s.replaces_signature_id).filter(Boolean));
  return signatures.filter(s => !replaced.has(s.id)).sort((a, b) => new Date(a.signed_at).getTime() - new Date(b.signed_at).getTime());
}

/** People in the talk's teams with no sign-off on the given version. */
export function stillToSign<P extends { id: string; user_types: string[] | null }>(
  people: readonly P[], groups: readonly string[], signatures: readonly { user_id: string | null; version_id: string }[], versionId: string | null,
): P[] {
  const signed = new Set(signatures.filter(s => s.version_id === versionId).map(s => s.user_id));
  return people.filter(p => (p.user_types ?? []).some(g => groups.includes(g)) && !signed.has(p.id));
}

export interface HistoryRow { event: string; from_status: string | null; to_status: string | null; note: string | null; created_at: string }
export interface TimelineEntry { at: string; title: string; detail?: string }

const words = (s: string | null) => (s ?? "").replace(/_/g, " ");
const COPIED = "Copied from the earlier Toolbox Talks page";

/** One dated list of what happened to a talk: when it was written, versions, status changes and every time it was signed. */
export function talkTimeline(
  history: readonly HistoryRow[],
  sessions: readonly (SessionKind & Pick<TbtSession, "id" | "date_time" | "site">)[],
  signatures: readonly { session_id: string; signed_at: string }[],
): TimelineEntry[] {
  const copiedAt = new Set(history.filter(h => h.event === "version_created" && (h.note ?? "").includes(COPIED)).map(h => h.created_at));
  const entries: TimelineEntry[] = [];
  for (const h of history) {
    const copied = copiedAt.has(h.created_at);
    if (h.event === "translation_status") continue;
    // The copy itself wrote a "created" and a "published" row on the copy date; neither is when it really happened.
    if (copied && (h.event === "created" || h.event === "status_changed")) continue;
    if (h.event === "legacy_created") entries.push({ at: h.created_at, title: "Added on the earlier Toolbox Talks page" });
    else if (h.event === "created") entries.push({ at: h.created_at, title: "Talk started in the new section" });
    else if (h.event === "version_created") entries.push({ at: h.created_at, title: copied ? "Copied into the new section" : "New version saved", detail: h.note ?? undefined });
    else if (h.event === "edit_locked" || h.event === "edit_unlocked") entries.push({ at: h.created_at, title: h.note ?? "Editing lock changed" });
    else if (h.event === "live_wording_edited") entries.push({ at: h.created_at, title: "Wording edited while live", detail: h.note ?? undefined });
    else if (h.event === "version_approved") entries.push({ at: h.created_at, title: "Version approved", detail: h.note ?? undefined });
    else if (h.event === "status_changed") entries.push({ at: h.created_at, title: "Status changed", detail: `${words(h.from_status)} → ${words(h.to_status)}` });
    else entries.push({ at: h.created_at, title: words(h.event), detail: h.note ?? undefined });
  }
  for (const s of sessions) {
    const signed = signatures.filter(g => g.session_id === s.id).map(g => g.signed_at).sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
    const count = `${signed.length} ${signed.length === 1 ? "sign-off" : "sign-offs"}`;
    if (fromEarlierPage(s)) {
      const first = signed[0] ?? s.date_time, last = signed[signed.length - 1] ?? s.date_time;
      const span = londonDate(first) === londonDate(last) ? londonDate(first) : `${londonDate(first)} to ${londonDate(last)}`;
      entries.push({ at: s.date_time, title: "Signed on the earlier Toolbox Talks page", detail: `${count}, ${span}` });
    } else entries.push({ at: s.date_time, title: sessionKindLabel(s), detail: `${count}${s.site ? ` · ${s.site}` : ""}` });
  }
  return entries.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}

/** A talk can be presented once a named person has approved it; the session guard also requires an approved version. */
const APPROVED_ONWARDS = ["approved", "banked", "scheduled", "published"];
export const canPresentTalk = (status: string | null) => APPROVED_ONWARDS.includes(status ?? "");

/** Live talks lists every approved talk, plus any talk that already holds sign-offs. */
export const isLiveTalk = (status: string | null, signoffs: number) => canPresentTalk(status) || signoffs > 0;
