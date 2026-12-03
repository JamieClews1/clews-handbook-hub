import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtLoadState } from "@/components/tbt/TbtField";
import { errorText, groupsLabel, languageLabel, londonDate, londonDateTime } from "@/lib/tbt/data";
import { loadSigners } from "@/lib/tbt/people";
import { talkRecordPdf } from "@/lib/tbt/session-pdf";
import { signatureSrc } from "@/lib/tbt/signature";
import { signatureMethodLabel, standingSignoffs, stillToSign, talkTimeline } from "@/lib/tbt/talk-record";

/** Read-only record of one talk: everyone who signed it (with their signature), who has not, and what happened to it and when. */
export function TbtTalkRecordDialog({ talkId, onClose }: { talkId: string | null; onClose: () => void }) {
  const query = useQuery({
    queryKey: ["tbt-talk-record", talkId],
    enabled: !!talkId,
    queryFn: async () => {
      const [talk, versions, sessions, signatures, history, signers] = await Promise.all([
        supabase.from("tbt_talks").select("*").eq("id", talkId!).single(),
        supabase.from("tbt_talk_versions").select("*").eq("talk_id", talkId!).order("version_no"),
        supabase.from("tbt_sessions").select("*").eq("talk_id", talkId!).order("date_time"),
        supabase.from("tbt_signatures").select("*").eq("talk_id", talkId!).order("signed_at"),
        supabase.from("tbt_talk_history").select("event,from_status,to_status,note,created_at").eq("talk_id", talkId!).order("created_at"),
        loadSigners(),
      ]);
      for (const r of [talk, versions, sessions, signatures, history]) if (r.error) throw r.error;
      return { talk: talk.data!, versions: versions.data ?? [], sessions: sessions.data ?? [], signatures: signatures.data ?? [], history: history.data ?? [], ...signers };
    },
  });
  const d = query.data;
  const view = useMemo(() => {
    if (!d) return null;
    const signoffs = standingSignoffs(d.signatures);
    const versionNo = new Map(d.versions.map(v => [v.id, v.version_no]));
    const outstanding = d.talk.status === "published" ? stillToSign(d.people, d.talk.audience_groups, signoffs, d.talk.current_version_id) : [];
    return { signoffs, versionNo, outstanding, timeline: talkTimeline(d.history, d.sessions, d.signatures) };
  }, [d]);

  const downloadPdf = () => {
    if (!d || !view) return;
    const version = d.versions.find(v => v.id === d.talk.current_version_id);
    if (!version) { toast.error("This talk has no saved wording yet."); return; }
    try {
      const current = view.signoffs.filter(s => s.version_id === version.id);
      const sessionCount = new Set(current.map(s => s.session_id)).size;
      talkRecordPdf(d.talk, version, sessionCount, current, d.names, view.outstanding.map(p => p.full_name ?? "Staff member")).save(`TBT-${d.talk.number}-all-sign-offs.pdf`);
    } catch (e) { toast.error(errorText(e, "The PDF could not be made.")); }
  };

  return (
    <Dialog open={!!talkId} onOpenChange={o => !o && onClose()}>
      <DialogContent className="tbt-module max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-tbt-heading text-2xl">{d ? `TBT-${d.talk.number} ${d.talk.title}` : "Sign-offs and history"}</DialogTitle>
          <DialogDescription>
            {d ? `For ${groupsLabel(d.talk.audience_groups)}. Everyone who has signed this talk, including sign-offs taken on the earlier Toolbox Talks page.` : "Loading the talk's record."}
          </DialogDescription>
        </DialogHeader>
        <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="this talk's history" />
        {d && view && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <TbtTag variant={view.signoffs.length ? "ok" : "neutral"}>{view.signoffs.length} {view.signoffs.length === 1 ? "sign-off" : "sign-offs"}</TbtTag>
              {d.talk.status === "published" && <TbtTag variant={view.outstanding.length ? "warn" : "ok"}>{view.outstanding.length} still to sign</TbtTag>}
              {view.signoffs.length > 0 && <span className="text-[14px] text-tbt-mute">First signed {londonDate(view.signoffs[0].signed_at)} · last signed {londonDate(view.signoffs[view.signoffs.length - 1].signed_at)}</span>}
              <TbtButton className="ml-auto" variant="secondary" disabled={!view.signoffs.length} onClick={downloadPdf}><FileText />PDF with all signatures</TbtButton>
            </div>

            <section aria-labelledby="tbt-record-signed">
              <h3 id="tbt-record-signed" className="font-tbt-heading text-[19px] font-bold">Signed</h3>
              {view.signoffs.length === 0 ? <p className="mt-2 text-[15px] text-tbt-mute">Nobody has signed this talk yet.</p> : (
                <ul className="mt-2 divide-y divide-tbt-line rounded-[10px] border border-tbt-line">
                  {view.signoffs.map(s => {
                    const src = signatureSrc(s.signature_svg);
                    return (
                      <li key={s.id} className="flex items-center justify-between gap-3 p-3 text-[15px]">
                        <div className="min-w-0">
                          <strong>{s.user_id ? d.names[s.user_id] ?? "Staff member" : `${s.guest_name} (visitor${s.guest_company ? `, ${s.guest_company}` : ""})`}</strong>
                          <p className="text-[14px] text-tbt-mute">
                            {londonDateTime(s.signed_at)} · {languageLabel(s.language)} · {signatureMethodLabel(s)}{d.versions.length > 1 ? ` · Version ${view.versionNo.get(s.version_id) ?? "?"}` : ""}
                          </p>
                        </div>
                        {src ? <img src={src} alt={`Signature of ${s.user_id ? d.names[s.user_id] ?? "staff member" : s.guest_name}`} className="h-12 w-32 shrink-0 rounded border border-tbt-line bg-white object-contain" />
                          : <span className="shrink-0 text-[14px] text-tbt-mute">{s.method === "paper_entry" ? "On paper sheet" : "No signature image"}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {view.outstanding.length > 0 && (
              <section aria-labelledby="tbt-record-outstanding">
                <h3 id="tbt-record-outstanding" className="font-tbt-heading text-[19px] font-bold">Still to sign</h3>
                <p className="mt-2 text-[15px]">{view.outstanding.map(p => p.full_name ?? "Staff member").join(", ")}</p>
              </section>
            )}

            <section aria-labelledby="tbt-record-history">
              <h3 id="tbt-record-history" className="font-tbt-heading text-[19px] font-bold">History</h3>
              <ol className="mt-2 space-y-2 border-l-2 border-tbt-line pl-4">
                {view.timeline.map((e, i) => (
                  <li key={`${e.at}-${i}`} className="text-[15px]">
                    <span className="text-[14px] tabular-nums text-tbt-mute">{londonDate(e.at)}</span> · <strong>{e.title}</strong>
                    {e.detail && <p className="text-[14px] text-tbt-mute">{e.detail}</p>}
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
