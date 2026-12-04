import type { Database } from "@/integrations/supabase/types";
import type { TbtTalk, TbtVersion } from "./studio";

export type UnlockableTalk = Pick<TbtTalk, "status" | "current_version_id">;
type ApprovedVersion = Pick<TbtVersion, "id" | "approved_at">;
type VersionInsert = Database["public"]["Tables"]["tbt_talk_versions"]["Insert"];

const LIVE_STATUSES = new Set(["approved", "banked", "scheduled", "published"]);

/** Only the current approved version of a live talk can be unlocked. */
export function canUnlockLiveTalk(
  talk: UnlockableTalk,
  version: ApprovedVersion | null | undefined,
) {
  return Boolean(
    LIVE_STATUSES.has(talk.status) &&
      talk.current_version_id &&
      version?.id === talk.current_version_id &&
      version.approved_at,
  );
}

/**
 * Locking a live talk is optional. An unlocked live talk can be corrected in place,
 * but only until someone has signed that version: signed wording always stays as signed.
 */
export function canEditLiveInPlace(
  talk: UnlockableTalk & { edit_locked: boolean },
  version: ApprovedVersion | null | undefined,
  signOffs: number,
) {
  return canUnlockLiveTalk(talk, version) && !talk.edit_locked && signOffs === 0;
}

export function nextVersionNumber(versions: readonly Pick<TbtVersion, "version_no">[]) {
  return Math.max(0, ...versions.map((version) => version.version_no)) + 1;
}

/** Copy an approved version into a new, unapproved draft without changing the source object. */
export function draftFromApprovedVersion(
  version: TbtVersion,
  versionNo: number,
): VersionInsert {
  return {
    talk_id: version.talk_id,
    version_no: versionNo,
    why: version.why,
    key_hazards: [...version.key_hazards],
    expectations: structuredClone(version.expectations),
    key_messages: [...version.key_messages],
    discussion_questions: [...version.discussion_questions],
    sources: structuredClone(version.sources),
    author_type: version.author_type,
    change_note: `Unlocked from approved v${version.version_no}; earlier wording and signatures preserved`,
  };
}
