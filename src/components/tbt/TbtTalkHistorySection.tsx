import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardSignature, Lock, LockOpen, Pencil, Play } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCardTitle } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtLoadState } from "@/components/tbt/TbtField";
import { TbtTalkRecordDialog } from "@/components/tbt/TbtTalkRecordDialog";
import { StartSessionDialog, type SessionTalk } from "@/components/tbt/StartSessionDialog";
import { DeepLTranslateButton } from "@/components/tbt/DeepLTranslateButton";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { londonDate } from "@/lib/tbt/data";
import { statusLabel } from "@/lib/tbt/studio";
import { canPresentTalk, isLiveTalk } from "@/lib/tbt/talk-record";

/** Dashboard list of live talks (approved onwards) and previously signed talks. Each row opens its sign-offs, the editor, or a session to present it. */
export function TbtTalkHistorySection() {
  const { can } = useTbtRoles();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [present, setPresent] = useState<SessionTalk | null>(null);
  const [massSign, setMassSign] = useState<SessionTalk | null>(null);
  const query = useQuery({
    queryKey: ["tbt-talk-history-list"],
    queryFn: async () => {
      const [talks, signatures, earlier] = await Promise.all([
        supabase.from("tbt_talks").select("id,number,title,status,current_version_id,audience_groups,edit_locked").order("number", { ascending: false }),
        supabase.from("tbt_signatures").select("talk_id,signed_at").limit(10000),
        supabase.from("toolbox_talks").select("id,reference_code").eq("is_published", true),
      ]);
      // Mass sign-off still records on the earlier page, so each live talk links to its earlier copy by TBT number.
      const earlierId = new Map((earlier.data ?? []).map(e => [e.reference_code, e.id]));
      if (talks.error) throw talks.error;
      if (signatures.error) throw signatures.error;
      const byTalk = new Map<string, string[]>();
      for (const s of signatures.data ?? []) byTalk.set(s.talk_id, [...(byTalk.get(s.talk_id) ?? []), s.signed_at]);
      return {
        total: signatures.data?.length ?? 0,
        talks: (talks.data ?? [])
          .map(t => ({ ...t, massSignId: earlierId.get(`TBT-${t.number}`) ?? null, signed: (byTalk.get(t.id) ?? []).sort((a, b) => new Date(a).getTime() - new Date(b).getTime()) }))
          .filter(t => isLiveTalk(t.status, t.signed.length)),
      };
    },
  });
  const data = query.data;
  const [locking, setLocking] = useState<string | null>(null);
  const setLock = async (talkId: string, locked: boolean) => {
    setLocking(talkId);
    const { error } = await supabase.from("tbt_talks").update({ edit_locked: locked }).eq("id", talkId);
    setLocking(null);
    if (error) return void toast.error("The lock could not be changed. Try again.");
    toast.success(locked ? "Talk locked. Its wording can't be edited until it is unlocked." : "Talk unlocked for editing.");
    queryClient.invalidateQueries({ queryKey: ["tbt-studio", talkId] });
    void query.refetch();
  };
  return (
    <section className="border-y border-tbt-line py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <TbtCardTitle>Live talks</TbtCardTitle>
          <p className="mt-1 text-sm text-tbt-mute">
            {data ? `${data.talks.length} talks · ${data.total} sign-offs on record, including those taken on the earlier Toolbox Talks page` : "Approved talks and everyone who signed them"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <TbtButton variant="secondary" asChild><Link to="/toolbox-talks/sessions">All sessions</Link></TbtButton>
          <TbtButton variant="ghost" asChild><Link to="/toolbox-talks/reconciliation">Check copied sign-offs</Link></TbtButton>
        </div>
      </div>
      <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="the live talks" />
      {data && (
        <ul className="divide-y divide-tbt-line overflow-hidden rounded-[10px] border border-l-4 border-tbt-line border-l-tbt-ok bg-tbt-surface">
          {data.talks.map(t => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
              <TbtTag variant="dark">TBT-{t.number}</TbtTag>
              <div className="min-w-[220px] flex-1">
                <h3 className="font-tbt-heading text-[20px] font-semibold leading-6">{t.title}</h3>
                <p className="mt-1 text-[14px] text-tbt-mute">
                  {t.signed.length
                    ? `${t.signed.length} ${t.signed.length === 1 ? "sign-off" : "sign-offs"} · last signed ${londonDate(t.signed[t.signed.length - 1])}`
                    : "No sign-offs yet"}
                </p>
              </div>
              <TbtTag variant={canPresentTalk(t.status) ? "ok" : "neutral"}>{statusLabel(t.status)}</TbtTag>
              {canPresentTalk(t.status) && t.edit_locked && <TbtTag variant="neutral"><Lock className="size-3.5" />Locked</TbtTag>}
              <div className="flex flex-wrap gap-2">
                {can("run_sessions") && canPresentTalk(t.status) && t.current_version_id && (
                  <TbtButton onClick={() => setPresent(t)}><Play />Present</TbtButton>
                )}
                {can("run_sessions") && canPresentTalk(t.status) && (t.status === "published" && t.massSignId
                  // Talks that also sit on the earlier page keep signing there, where the Health & Safety overview counts them.
                  ? <TbtButton variant="secondary" asChild><Link to={`/mass-sign-off?type=toolbox&id=${t.massSignId}`}><ClipboardSignature />Mass sign-off</Link></TbtButton>
                  : t.current_version_id && <TbtButton variant="secondary" onClick={() => setMassSign(t)}><ClipboardSignature />Mass sign-off</TbtButton>
                )}
                {can("write_talks") && canPresentTalk(t.status) && t.current_version_id && (
                  <DeepLTranslateButton
                    versionId={t.current_version_id}
                    onTranslated={() => {
                      queryClient.invalidateQueries({ queryKey: ["tbt-print-copies", t.id, t.current_version_id] });
                      queryClient.invalidateQueries({ queryKey: ["tbt-bank"] });
                    }}
                  />
                )}
                {can("write_talks") && !(canPresentTalk(t.status) && t.edit_locked) && (
                  <TbtButton variant="secondary" asChild><Link to={`/toolbox-talks/studio/${t.id}`}><Pencil />Edit</Link></TbtButton>
                )}
                {can("write_talks") && canPresentTalk(t.status) && t.current_version_id && (
                  <TbtButton variant="secondary" disabled={locking === t.id} onClick={() => void setLock(t.id, !t.edit_locked)}>
                    {t.edit_locked ? <><LockOpen />Unlock</> : <><Lock />Lock</>}
                  </TbtButton>
                )}
                <TbtButton variant="secondary" onClick={() => setOpen(t.id)}>Sign-offs and history</TbtButton>
              </div>
            </li>
          ))}
          {data.talks.length === 0 && <li className="px-5 py-4 text-[15px] text-tbt-mute">No talks have been approved yet.</li>}
        </ul>
      )}
      <TbtTalkRecordDialog talkId={open} onClose={() => setOpen(null)} />
      <StartSessionDialog talk={present} onClose={() => setPresent(null)} />
      <StartSessionDialog signOnly talk={massSign} onClose={() => setMassSign(null)} />
    </section>
  );
}
