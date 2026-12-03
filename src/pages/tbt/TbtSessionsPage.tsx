import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtDataTable } from "@/components/tbt/TbtDataTable";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtInput, TbtLoadState, TbtPageTitle, TbtSelect } from "@/components/tbt/TbtField";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { GROUPS, GROUP_LABEL, downloadCsv, errorText, groupsLabel, languageLabel, londonDateTime, type TbtSession } from "@/lib/tbt/data";
import { inGroups, loadSigners } from "@/lib/tbt/people";
import { sessionPdf } from "@/lib/tbt/session-pdf";
import { signatureSrc } from "@/lib/tbt/signature";
import { sessionKindLabel, signatureMethodLabel } from "@/lib/tbt/talk-record";
import { TbtTalkRecordDialog } from "@/components/tbt/TbtTalkRecordDialog";
import { toast } from "sonner";


export default function TbtSessionsPage() {
  const { can } = useTbtRoles();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string) =>
    setParams(prev => { const next = new URLSearchParams(prev); if (value) next.set(key, value); else next.delete(key); return next; }, { replace: true });
  const talkFilter = params.get("talk") ?? "", group = params.get("group") ?? "", from = params.get("from") ?? "", to = params.get("to") ?? "";
  const detailId = params.get("session");
  const [paper, setPaper] = useState(false);
  const [paperTalk, setPaperTalk] = useState("");
  const [paperDate, setPaperDate] = useState("");
  const [paperSite, setPaperSite] = useState("");
  const [paperPeople, setPaperPeople] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [recordTalk, setRecordTalk] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["tbt-sessions"],
    queryFn: async () => {
      const [sessions, talks, signatures, signers] = await Promise.all([
        supabase.from("tbt_sessions").select("*").order("date_time", { ascending: false }).limit(1000),
        supabase.from("tbt_talks").select("id,number,title,status,current_version_id,audience_groups").order("number"),
        supabase.from("tbt_signatures").select("id,session_id,user_id,guest_name,guest_company,language,signed_at,method").limit(10000),
        loadSigners(),
      ]);
      for (const r of [sessions, talks, signatures]) if (r.error) throw r.error;
      return { sessions: sessions.data ?? [], talks: talks.data ?? [], signatures: signatures.data ?? [], ...signers };
    },
  });
  const data = query.data;
  const talkById = useMemo(() => new Map((data?.talks ?? []).map(t => [t.id, t])), [data]);
  const rows = useMemo(() => (data?.sessions ?? []).map(s => {
    const signed = data!.signatures.filter(g => g.session_id === s.id);
    const signedIds = new Set(signed.map(g => g.user_id));
    const missed = s.source === "live" ? data!.people.filter(p => inGroups(p, s.audience_groups) && !signedIds.has(p.id)) : [];
    return { session: s, talk: talkById.get(s.talk_id), signed, missed };
  }), [data, talkById]);
  const shown = rows.filter(r =>
    (!talkFilter || r.session.talk_id === talkFilter) && (!group || r.session.audience_groups.includes(group)) &&
    (!from || r.session.date_time.slice(0, 10) >= from) && (!to || r.session.date_time.slice(0, 10) <= to));
  const detail = rows.find(r => r.session.id === detailId);

  const exportCsv = () => downloadCsv("toolbox-talk-sessions.csv", [
    ["Date", "Talk", "Title", "Group", "Where", "Delivered by", "Signed", "Not signed", "Languages", "Type", "Status", "Questions raised"],
    ...shown.map(r => [londonDateTime(r.session.date_time), `TBT-${r.talk?.number ?? ""}`, r.talk?.title ?? "", r.session.group_label ?? groupsLabel(r.session.audience_groups),
      r.session.site ?? "", r.session.delivered_by ? data!.names[r.session.delivered_by] ?? "" : "", r.signed.length, r.session.source === "live" ? r.missed.length : "",
      r.session.languages_used.map(languageLabel).join(" / "), sessionKindLabel(r.session), r.session.status, r.session.questions_raised ?? ""]),
  ]);
  const downloadPdf = async (session: TbtSession) => {
    try {
      const [talk, version, sigs] = await Promise.all([
        supabase.from("tbt_talks").select("*").eq("id", session.talk_id).single(),
        supabase.from("tbt_talk_versions").select("*").eq("id", session.version_id).single(),
        supabase.from("tbt_signatures").select("*").eq("session_id", session.id),
      ]);
      if (talk.error) throw talk.error; if (version.error) throw version.error; if (sigs.error) throw sigs.error;
      const missed = rows.find(r => r.session.id === session.id)?.missed.map(p => p.full_name ?? "Staff member") ?? [];
      sessionPdf(talk.data, version.data, session, sigs.data ?? [], data?.names ?? {}, missed).save(`TBT-${talk.data.number}-signed-${session.date_time.slice(0, 10)}.pdf`);
    } catch (e) { toast.error(errorText(e, "The PDF could not be made.")); }
  };
  const savePaper = async () => {
    const talk = talkById.get(paperTalk);
    if (!talk?.current_version_id || !paperDate || paperPeople.length === 0) return;
    setBusy(true);
    try {
      const when = new Date(`${paperDate}T12:00:00`).toISOString();
      const { data: session, error } = await supabase.from("tbt_sessions").insert({
        talk_id: talk.id, version_id: talk.current_version_id, date_time: when, site: paperSite.trim() || null, group_label: "Paper sign-off sheet",
        audience_groups: talk.audience_groups, delivered_by: user?.id ?? null, source: "legacy_paper",
      }).select("id").single();
      if (error) throw error;
      const { error: se } = await supabase.from("tbt_signatures").insert(paperPeople.map(id => ({
        session_id: session.id, talk_id: talk.id, version_id: talk.current_version_id!, user_id: id, language: "en" as const, method: "paper_entry" as const, signed_at: when,
      })));
      if (se) throw new Error(se.code === "23505" ? "One of these people already has a sign-off for this talk. Untick them and save again." : se.message);
      const { error: ce } = await supabase.from("tbt_sessions").update({ status: "closed" }).eq("id", session.id);
      if (ce) throw ce;
      toast.success(`${paperPeople.length} paper sign-offs recorded for TBT-${talk.number}`);
      setPaper(false); setPaperPeople([]);
      for (const key of ["tbt-sessions", "tbt-dashboard"]) queryClient.invalidateQueries({ queryKey: [key] });
    } catch (e) { toast.error(errorText(e)); queryClient.invalidateQueries({ queryKey: ["tbt-sessions"] }); } finally { setBusy(false); }
  };
  const paperTalkRow = talkById.get(paperTalk);
  const alreadySigned = new Set((data?.signatures ?? []).filter(g => data?.sessions.find(s => s.id === g.session_id)?.talk_id === paperTalk).map(g => g.user_id));

  return (
    <div className="space-y-5">
      <TbtPageTitle title="Sessions" note="Every time a talk is given: who it was for, who signed and what was asked.">
        {can("manage_settings") && <TbtButton variant="secondary" onClick={() => setPaper(true)}><Plus />Enter a paper sheet</TbtButton>}
        <TbtButton variant="secondary" disabled={!shown.length} onClick={exportCsv}><Download />Export CSV</TbtButton>
      </TbtPageTitle>
      <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="sessions" />
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <TbtSelect label="Talk" value={talkFilter} onChange={v => set("talk", v)} options={[{ value: "", label: "All talks" }, ...data.talks.filter(t => rows.some(r => r.session.talk_id === t.id)).map(t => ({ value: t.id, label: `TBT-${t.number} ${t.title}` }))]} />
            <TbtSelect label="Team" value={group} onChange={v => set("group", v)} options={[{ value: "", label: "All teams" }, ...GROUPS.map(g => ({ value: g, label: GROUP_LABEL[g] }))]} />
            <TbtInput label="From" type="date" value={from} onChange={e => set("from", e.target.value)} />
            <TbtInput label="To" type="date" value={to} onChange={e => set("to", e.target.value)} />
          </div>
          <TbtDataTable
            caption="Sessions" rows={shown} rowKey={r => r.session.id}
            empty={rows.length ? "No sessions match these filters." : "No talks have been given in the new section yet. Start one from the Talk bank or the dashboard."}
            onRowClick={r => (r.session.status === "open" && r.session.source === "live" && can("run_sessions") ? navigate(`/toolbox-talks/sessions/${r.session.id}/run`) : set("session", r.session.id))}
            columns={[
              { key: "date", header: "Date", cell: r => londonDateTime(r.session.date_time) },
              { key: "talk", header: "Talk", cell: r => <><strong>TBT-{r.talk?.number}</strong> {r.talk?.title}</> },
              { key: "group", header: "Group", cell: r => r.session.group_label ?? groupsLabel(r.session.audience_groups) },
              { key: "by", header: "Delivered by", cell: r => (r.session.delivered_by ? data.names[r.session.delivered_by] ?? "—" : "—") },
              { key: "signed", header: "Signed", cell: r => <span className="tabular-nums">{r.signed.length}</span> },
              { key: "missed", header: "Not signed", cell: r => <span className="tabular-nums">{r.session.source === "live" ? r.missed.length : "—"}</span> },
              { key: "lang", header: "Languages", cell: r => r.session.languages_used.map(languageLabel).join(" / ") },
              { key: "status", header: "Status", cell: r => <TbtTag variant={r.session.status === "open" ? "warn" : "ok"}>{r.session.status === "open" ? "Open" : "Closed"} · {sessionKindLabel(r.session)}</TbtTag> },
              { key: "questions", header: "Questions raised", cell: r => r.session.questions_raised?.trim() || "—" },
            ]}
          />
        </>
      )}

      <Dialog open={!!detail} onOpenChange={o => !o && set("session", "")}>
        <DialogContent className="tbt-module max-h-[90vh] max-w-2xl overflow-y-auto">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="font-tbt-heading text-2xl">TBT-{detail.talk?.number} {detail.talk?.title}</DialogTitle>
                <DialogDescription>
                  {londonDateTime(detail.session.date_time)} · {detail.session.group_label ?? groupsLabel(detail.session.audience_groups)}{detail.session.site ? ` · ${detail.session.site}` : ""} · {sessionKindLabel(detail.session)} · {detail.session.status === "open" ? "Open" : "Closed and locked"}
                </DialogDescription>
              </DialogHeader>
              <SessionSignatures sessionId={detail.session.id} names={data?.names ?? {}} />
              {detail.missed.length > 0 && <p className="text-[15px]"><strong>Not signed ({detail.missed.length}):</strong> {detail.missed.map(p => p.full_name).join(", ")}</p>}
              {detail.session.questions_raised?.trim() && <p className="text-[15px]"><strong>Questions raised:</strong> {detail.session.questions_raised}</p>}
              <div className="flex flex-wrap gap-2">
                <TbtButton onClick={() => downloadPdf(detail.session)}><FileText />PDF with signatures</TbtButton>
                <TbtButton variant="secondary" onClick={() => { setRecordTalk(detail.session.talk_id); set("session", ""); }}>All sign-offs for this talk</TbtButton>
                {detail.session.status === "open" && detail.session.source === "live" && can("run_sessions") && (
                  <TbtButton variant="hivis" onClick={() => navigate(`/toolbox-talks/sessions/${detail.session.id}/run`)}>Carry on with this session</TbtButton>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <TbtTalkRecordDialog talkId={recordTalk} onClose={() => setRecordTalk(null)} />

      <Dialog open={paper} onOpenChange={o => !busy && setPaper(o)}>
        <DialogContent className="tbt-module max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-tbt-heading text-2xl">Enter a paper sign-off sheet</DialogTitle>
            <DialogDescription>For sheets signed on paper that are not in the portal yet. Tick the people on the sheet; each is recorded as signed on paper on that date. Keep the paper sheet on file.</DialogDescription>
          </DialogHeader>
          <TbtSelect label="Talk" value={paperTalk} onChange={v => { setPaperTalk(v); setPaperPeople([]); }}
            options={[{ value: "", label: "Choose a talk" }, ...(data?.talks ?? []).filter(t => ["approved", "banked", "scheduled", "published"].includes(t.status)).map(t => ({ value: t.id, label: `TBT-${t.number} ${t.title}` }))]} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TbtInput label="Date on the sheet" type="date" value={paperDate} max={new Date().toISOString().slice(0, 10)} onChange={e => setPaperDate(e.target.value)} />
            <TbtInput label="Where" value={paperSite} onChange={e => setPaperSite(e.target.value)} />
          </div>
          {paperTalkRow && (
            <fieldset>
              <legend className="text-[14px] font-medium text-tbt-mute">People on the sheet ({paperPeople.length} ticked)</legend>
              <div className="mt-2 grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
                {(data?.people ?? []).map(p => {
                  const done = alreadySigned.has(p.id);
                  return (
                    <label key={p.id} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-[15px] hover:bg-tbt-panel">
                      <input type="checkbox" className="size-4" disabled={done} checked={paperPeople.includes(p.id)} onChange={e => setPaperPeople(prev => (e.target.checked ? [...prev, p.id] : prev.filter(x => x !== p.id)))} />
                      <span>{p.full_name}{done && <span className="text-tbt-mute"> · already signed</span>}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
          <TbtButton disabled={busy || !paperTalkRow || !paperDate || paperPeople.length === 0} onClick={savePaper}>{busy ? "Saving…" : "Record paper sign-offs"}</TbtButton>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SessionSignatures({ sessionId, names }: { sessionId: string; names: Record<string, string> }) {
  const query = useQuery({
    queryKey: ["tbt-session-signatures", sessionId],
    queryFn: async () => {
      const { data, error } = await supabase.from("tbt_signatures").select("*").eq("session_id", sessionId).order("signed_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  if (query.isLoading) return <p role="status" className="text-[15px] text-tbt-mute">Loading signatures…</p>;
  if (query.isError) return <p role="alert" className="text-[15px] text-tbt-bad">Signatures could not be loaded.</p>;
  if (!query.data?.length) return <p className="text-[15px] text-tbt-mute">No signatures recorded.</p>;
  return (
    <ul className="divide-y divide-tbt-line rounded-[10px] border border-tbt-line">
      {query.data.map(s => {
        const src = signatureSrc(s.signature_svg);
        return (
          <li key={s.id} className="flex items-center justify-between gap-3 p-3 text-[15px]">
            <div className="min-w-0">
              <strong>{s.user_id ? names[s.user_id] ?? "Staff member" : `${s.guest_name} (visitor${s.guest_company ? `, ${s.guest_company}` : ""})`}</strong>
              <p className="text-[14px] text-tbt-mute">{londonDateTime(s.signed_at)} · {languageLabel(s.language)} · {signatureMethodLabel(s)}</p>
            </div>
            {src ? <img src={src} alt="Signature" className="h-10 w-28 object-contain" /> : <span className="text-[14px] text-tbt-mute">{s.method === "paper_entry" ? "On paper sheet" : "—"}</span>}
          </li>
        );
      })}
    </ul>
  );
}
