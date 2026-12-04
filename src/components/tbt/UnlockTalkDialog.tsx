import { useEffect, useState } from "react";
import { LockOpen } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TbtButton } from "./TbtButton";
import {
  canUnlockLiveTalk,
  draftFromApprovedVersion,
  nextVersionNumber,
} from "@/lib/tbt/unlock";
import type { TbtTalk } from "@/lib/tbt/studio";

export type UnlockTalk = Pick<TbtTalk, "id" | "number" | "title" | "status" | "current_version_id">;
export interface UnlockResult {
  talkId: string;
  versionId: string;
  versionNo: number;
}

interface Props {
  talk: UnlockTalk | null;
  onClose: () => void;
  onUnlocked: (result: UnlockResult) => void | Promise<void>;
}

/** Unlocks a live talk by copying its approved wording into a new draft version. */
export function UnlockTalkDialog({ talk, onClose, onUnlocked }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
    setBusy(false);
  }, [talk?.id]);

  const unlock = async () => {
    if (!talk?.current_version_id) return;
    setBusy(true);
    setError("");
    try {
      const [{ data: currentTalk, error: talkError }, { data: versions, error: versionsError }] = await Promise.all([
        supabase.from("tbt_talks").select("id,status,current_version_id").eq("id", talk.id).single(),
        supabase.from("tbt_talk_versions").select("*").eq("talk_id", talk.id),
      ]);
      if (talkError) throw talkError;
      if (versionsError) throw versionsError;
      const currentVersion = (versions ?? []).find((version) => version.id === currentTalk.current_version_id);
      if (!canUnlockLiveTalk(currentTalk, currentVersion)) {
        throw new Error("This talk already has a draft version or its current version is not approved. Reload the talk and try again.");
      }

      const versionNo = nextVersionNumber(versions ?? []);
      const { data: newVersion, error: insertError } = await supabase
        .from("tbt_talk_versions")
        .insert(draftFromApprovedVersion(currentVersion!, versionNo))
        .select("id,version_no")
        .single();
      if (insertError) throw insertError;

      const { error: updateError } = await supabase
        .from("tbt_talks")
        .update({ current_version_id: newVersion.id, status: "drafting" })
        .eq("id", talk.id)
        .eq("current_version_id", currentVersion!.id)
        .select("id")
        .single();
      if (updateError) {
        await supabase.from("tbt_talk_versions").delete().eq("id", newVersion.id);
        throw updateError;
      }

      toast.success(`Draft v${newVersion.version_no} created. The approved version and its sign-offs are unchanged.`);
      await onUnlocked({ talkId: talk.id, versionId: newVersion.id, versionNo: newVersion.version_no });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The talk could not be unlocked. Try again.";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!talk} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="tbt-module max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-tbt-heading text-2xl">Start a new version of TBT-{talk?.number}?</DialogTitle>
          <DialogDescription>{talk?.title}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-[15px] leading-6">
          <p>This creates a new draft version from the approved wording, so you can make changes safely.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>The approved version and its PDF stay unchanged.</li>
            <li>Every existing sign-off stays attached to the version that was signed.</li>
            <li>The new version must be approved again before it can be presented.</li>
          </ul>
        </div>
        {error && <p role="alert" className="border-l-4 border-tbt-warn bg-tbt-warn-bg p-3 text-sm">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <TbtButton variant="secondary" onClick={onClose} disabled={busy}>Cancel</TbtButton>
          <TbtButton onClick={() => void unlock()} disabled={busy || !talk?.current_version_id}>
            <LockOpen />{busy ? "Creating…" : "Start new version"}
          </TbtButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
