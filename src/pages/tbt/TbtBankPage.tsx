import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Minus, Plus, Sparkles, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard, TbtCardTitle } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtLoadState, TbtPageTitle, TbtSelect, TbtTextarea } from "@/components/tbt/TbtField";
import { StartSessionDialog, type SessionTalk } from "@/components/tbt/StartSessionDialog";
import { WriteWithClaudeDialog, type WritePrefill } from "@/components/tbt/WriteWithClaudeDialog";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { tbtClaude } from "@/lib/tbt/claude";
import {
  FORMAT_LABEL, GROUPS, GROUP_LABEL, LANGUAGES, bankReady, cap, errorText, londonDate, monthLabel, nextMonths, seasonOfKey, upcomingWeeks,
} from "@/lib/tbt/data";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const BANK_STATUSES = ["in_review", "approved", "banked", "scheduled"] as const;
type Gap = { topic: string; reason: string; audience: string; format: string };

export default function TbtBankPage() {
  const { can } = useTbtRoles();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string) =>
    setParams(prev => { const next = new URLSearchParams(prev); if (value) next.set(key, value); else next.delete(key); return next; }, { replace: true });
  const chip = params.get("show") ?? "all";
  const audience = params.get("audience") ?? "";
  const season = params.get("season") ?? "";
  const area = params.get("area") ?? "";
  const lang = params.get("lang") ?? "";
  const [runTalk, setRunTalk] = useState<SessionTalk | null>(null);
  const [schedule, setSchedule] = useState<{ id: string; number: number; title: string } | null>(null);
  const [week, setWeek] = useState("0");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [gaps, setGaps] = useState<Gap[] | null>(null);
  const [gapError, setGapError] = useState("");
  const [gapBusy, setGapBusy] = useState(false);
  const [write, setWrite] = useState<WritePrefill | null>(null);
  const weeks = useMemo(() => upcomingWeeks(16), []);
  const nextMonth = nextMonths(2)[1];

  const query = useQuery({
    queryKey: ["tbt-bank"],
    queryFn: async () => {
      const { data: talks, error } = await supabase.from("tbt_talks")
        .select("id,number,title,status,audience_format,audience_groups,area,season_tags,current_version_id,last_run_at,mandatory,paired_talk_id")
        .in("status", [...BANK_STATUSES]).order("number");
      if (error) throw error;
      const versionIds = (talks ?? []).map(t => t.current_version_id).filter((v): v is string => !!v);
      const [versions, translations, slots, settings, nextSlots] = await Promise.all([
        versionIds.length ? supabase.from("tbt_talk_versions").select("id,approved_at").in("id", versionIds) : Promise.resolve({ data: [], error: null }),
        versionIds.length ? supabase.from("tbt_talk_translations").select("version_id,language,status").in("version_id", versionIds) : Promise.resolve({ data: [], error: null }),
        supabase.from("tbt_plan_slots").select("talk_id,month,week").not("talk_id", "is", null).gte("month", nextMonths(1)[0]).order("month"),
        supabase.from("tbt_settings").select("value").eq("key", "required_languages").maybeSingle(),
        supabase.from("tbt_plan_slots").select("id,talk_id,idea_id").eq("month", nextMonth),
      ]);
      for (const r of [versions, translations, slots, settings, nextSlots]) if (r.error) throw r.error;
      return {
        talks: talks ?? [], versions: versions.data ?? [], translations: translations.data ?? [], slots: slots.data ?? [],
        needed: Array.isArray(settings.data?.value) ? (settings.data.value as string[]) : [], nextSlots: nextSlots.data ?? [],
      };
    },
  });

  const cards = useMemo(() => {
    const d = query.data;
    if (!d) return [];
    return d.talks.map(t => {
      const approvedLanguages = d.translations.filter(tr => tr.version_id === t.current_version_id && tr.status === "approved").map(tr => tr.language as string);
      const englishApproved = !!d.versions.find(v => v.id === t.current_version_id)?.approved_at;
      const slot = d.slots.find(s => s.talk_id === t.id);
      return { ...t, approvedLanguages, englishApproved, slot, ready: bankReady({ status: t.status, english_approved: englishApproved, approved_languages: approvedLanguages }, d.needed) };
    });
  }, [query.data]);
  const areas = useMemo(() => [...new Set(cards.map(c => c.area).filter((a): a is string => !!a))].sort(), [cards]);
  const shown = cards.filter(c =>
    (chip === "all" || (chip === "ready" ? c.ready : !c.ready)) &&
    (!audience || c.audience_groups.includes(audience)) &&
    (!season || c.season_tags.includes(season) || c.season_tags.includes("all_year")) &&
    (!area || c.area === area) &&
    (!lang || c.approvedLanguages.includes(lang)));
  const readyCount = cards.filter(c => c.ready).length;
  const notReadyNext = (query.data?.nextSlots ?? []).filter(s => !s.talk_id || !cards.find(c => c.id === s.talk_id)?.ready).length;

  const refresh = () => { for (const key of ["tbt-bank", "tbt-dashboard", "tbt-plan", "tbt-studio-list"]) queryClient.invalidateQueries({ queryKey: [key] }); };
  const confirmSchedule = async () => {
    if (!schedule) return;
    const chosen = weeks[Number(week)];
    setBusy(true);
    try {
      const { error } = await supabase.from("tbt_plan_slots").insert({
        month: chosen.month, week: chosen.week, season: seasonOfKey(chosen.month), item_type: "talk", talk_id: schedule.id, kind: "new", note: schedule.title,
      });
      if (error) throw error;
      const { error: statusError } = await supabase.from("tbt_talks").update({ status: "scheduled" }).eq("id", schedule.id);
      if (statusError) throw statusError;
      toast.success(`TBT-${schedule.number} scheduled for week ${chosen.week}`);
      setSchedule(null); refresh();
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  };
  const findGaps = async () => {
    setGapBusy(true); setGapError("");
    try { setGaps((await tbtClaude<{ gaps: Gap[] }>("bank_gaps")).gaps ?? []); }
    catch (e) { setGapError(errorText(e)); } finally { setGapBusy(false); }
  };

  return (
    <div className="space-y-5">
      <TbtPageTitle
        title="Talk bank"
        note="Talks written and approved in advance, ready to pick up when the plan, the weather or an incident calls for them. Nothing in the bank is live: nobody is asked to sign until you schedule it or run it."
      >
        {can("write_talks") && <TbtButton variant="secondary" onClick={() => setAdding(true)}><Plus />Add to bank</TbtButton>}
        {can("write_talks") && <TbtButton variant="claude" disabled={gapBusy} onClick={findGaps}><Sparkles />{gapBusy ? "Checking…" : "Fill gaps with Claude"}</TbtButton>}
      </TbtPageTitle>
      <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="the talk bank" />
      {query.data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { value: cards.length, label: "talks in the bank", tone: "text-tbt-ink" },
              { value: readyCount, label: "ready to run", tone: "text-tbt-ok" },
              { value: cards.length - readyCount, label: "awaiting approval", tone: "text-tbt-warn" },
              { value: notReadyNext, label: `${monthLabel(nextMonth).split(" ")[0]} talks not ready yet`, tone: "text-tbt-bad" },
            ].map(k => (
              <TbtCard key={k.label} className="p-4">
                <strong className={cn("font-tbt-heading text-[32px] leading-9 tabular-nums", k.tone)}>{k.value}</strong>
                <p className="text-[14px] text-tbt-mute">{k.label}</p>
              </TbtCard>
            ))}
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
              {[
                { key: "all", label: `All ${cards.length}` },
                { key: "ready", label: `Ready ${readyCount}` },
                { key: "awaiting", label: `Awaiting approval ${cards.length - readyCount}` },
              ].map(c => (
                <button key={c.key} type="button" aria-pressed={chip === c.key} onClick={() => set("show", c.key === "all" ? "" : c.key)}
                  className={cn("min-h-11 rounded-lg border px-3 text-[15px] font-semibold", chip === c.key ? "border-tbt-ink bg-tbt-ink text-white" : "border-tbt-line bg-tbt-surface text-tbt-ink")}>
                  {c.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <TbtSelect label="Audience" value={audience} onChange={v => set("audience", v)} options={[{ value: "", label: "All" }, ...GROUPS.map(g => ({ value: g, label: GROUP_LABEL[g] }))]} />
              <TbtSelect label="Season" value={season} onChange={v => set("season", v)} options={[{ value: "", label: "All" }, ...["winter", "spring", "summer", "autumn"].map(s => ({ value: s, label: cap(s) }))]} />
              <TbtSelect label="Area" value={area} onChange={v => set("area", v)} options={[{ value: "", label: "All" }, ...areas.map(a => ({ value: a, label: a }))]} />
              <TbtSelect label="Approved in" value={lang} onChange={v => set("lang", v)} options={[{ value: "", label: "Any" }, ...LANGUAGES.filter(l => l.code !== "en").map(l => ({ value: l.code, label: l.name }))]} />
            </div>
          </div>
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {shown.length === 0 && (
                <p className="rounded-[10px] border border-tbt-line bg-tbt-surface p-6 text-[15px] text-tbt-mute sm:col-span-2 2xl:col-span-3">
                  {cards.length ? "No banked talks match these filters." : "The bank is empty. Talks appear here once they are sent for approval or approved in the Talk creator."}
                </p>
              )}
              {shown.map(c => (
                <TbtCard key={c.id} className={cn("flex flex-col border-t-[5px] p-4", c.ready ? "border-t-tbt-ok" : "border-t-tbt-warn")}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="font-tbt-heading text-[19px]">TBT-{c.number}</strong>
                    <TbtTag variant={c.ready ? "ok" : "warn"}>
                      {c.status === "in_review" ? "Awaiting approval" : c.ready ? (c.status === "scheduled" ? "Scheduled" : "Ready to run") : "Translation needed"}
                    </TbtTag>
                  </div>
                  <h3 className="mt-2 font-tbt-heading text-[21px] font-bold leading-6">{c.title}</h3>
                  <p className="mt-1 text-[14px] text-tbt-mute">
                    {FORMAT_LABEL[c.audience_format]}{c.area ? ` · ${c.area}` : ""} · {c.season_tags.map(cap).join(", ") || "Any season"}{c.mandatory ? " · Mandatory" : ""}
                  </p>
                  <p className="mt-2 flex flex-wrap gap-x-3 text-[14px] font-semibold" aria-label="Languages approved">
                    {LANGUAGES.map(l => {
                      const ok = l.code === "en" ? c.englishApproved : c.approvedLanguages.includes(l.code);
                      return (
                        <span key={l.code} className={ok ? "text-tbt-ink" : "text-tbt-mute"}>
                          {l.label} {ok ? <Check className="inline size-3.5" aria-label="approved" /> : <Minus className="inline size-3.5" aria-label="not approved" />}
                        </span>
                      );
                    })}
                  </p>
                  <p className="mt-1 text-[14px] text-tbt-mute">
                    {c.slot ? `${c.ready ? "Planned" : "Needed by"}: ${c.slot.week ? `week ${c.slot.week}, ` : ""}${monthLabel(c.slot.month, true)}` : `Last run: ${c.last_run_at ? londonDate(c.last_run_at) : "never"}`}
                  </p>
                  <div className="mt-auto flex flex-wrap gap-2 pt-4">
                    {c.ready ? (
                      <>
                        {can("approve") && <TbtButton variant="secondary" onClick={() => { setWeek("0"); setSchedule({ id: c.id, number: c.number, title: c.title }); }}>Schedule</TbtButton>}
                        {can("run_sessions") && <TbtButton onClick={() => setRunTalk(c)}>Run now</TbtButton>}
                        <TbtButton variant="ghost" asChild><Link to={`/toolbox-talks/studio/${c.id}`}>Open</Link></TbtButton>
                      </>
                    ) : (
                      <TbtButton variant="secondary" asChild>
                        <Link to={`/toolbox-talks/studio/${c.id}`}>{c.status === "in_review" ? (can("approve") ? "Review and approve" : "Open for review") : "Open translations"}</Link>
                      </TbtButton>
                    )}
                  </div>
                </TbtCard>
              ))}
            </div>
            <aside className="space-y-4">
              <TbtCard className="p-5">
                <TbtCardTitle className="text-xl">Ways to use the bank</TbtCardTitle>
                <dl className="mt-3 space-y-3 text-[14px]">
                  {[
                    ["Schedule", "Drop a talk into a week of the seasonal plan."],
                    ["Run now", "Start a session straight away, e.g. after a near miss."],
                    ["Swap", "Replace this week's talk when an event beats the calendar."],
                    ["Induction", "Mandatory talks run with every new or agency starter."],
                  ].map(([term, text]) => (
                    <div key={term}><dt className="font-semibold text-tbt-ink">{term}</dt><dd className="text-tbt-mute">{text}</dd></div>
                  ))}
                </dl>
              </TbtCard>
              {(gaps || gapError) && (
                <div className="rounded-[10px] bg-tbt-claude-bg p-5">
                  <div className="flex items-center gap-2"><TbtTag variant="claude"><Sparkles />Claude</TbtTag><strong className="font-tbt-heading text-[19px]">Bank gaps</strong></div>
                  {gapError && <p role="alert" className="mt-3 text-[15px] text-tbt-bad">{gapError}</p>}
                  {gaps?.length === 0 && <p className="mt-3 text-[15px]">Claude found no gaps for the next three months.</p>}
                  <ul className="mt-3 space-y-4">
                    {gaps?.map(g => (
                      <li key={g.topic} className="text-[15px]">
                        <strong>{g.topic}</strong>
                        <p className="text-tbt-mute">{g.reason}</p>
                        <TbtButton className="mt-2" variant="claude" onClick={() => setWrite({ topic: g.topic, audience: g.audience, format: g.format, notes: g.reason })}>Draft it</TbtButton>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
          </div>
        </>
      )}

      <StartSessionDialog talk={runTalk} onClose={() => setRunTalk(null)} />
      <WriteWithClaudeDialog open={!!write} onOpenChange={open => !open && setWrite(null)} prefill={write ?? undefined} />
      <Dialog open={!!schedule} onOpenChange={open => !open && setSchedule(null)}>
        <DialogContent className="tbt-module max-w-md">
          <DialogHeader>
            <DialogTitle className="font-tbt-heading text-2xl">Schedule TBT-{schedule?.number}</DialogTitle>
            <DialogDescription>{schedule?.title}. This adds the talk to the seasonal plan. It still isn't published to staff.</DialogDescription>
          </DialogHeader>
          <TbtSelect label="Week" value={week} onChange={setWeek} options={weeks.map((w, i) => ({ value: String(i), label: w.label }))} />
          <TbtButton disabled={busy} onClick={confirmSchedule}>{busy ? "Saving…" : "Add to the plan"}</TbtButton>
        </DialogContent>
      </Dialog>
      <AddToBankDialog open={adding} onOpenChange={setAdding} onAdded={refresh} />
    </div>
  );
}

const MAX_FILE = 5 * 1024 * 1024;
async function fileToBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Paste a talk or attach PDF/Word files. Claude sorts each into the house sections; it lands as awaiting approval. */
function AddToBankDialog({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange: (open: boolean) => void; onAdded: () => void }) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ name: string; ok: boolean; message: string; talkId?: string }[]>([]);

  const convert = async () => {
    setBusy(true);
    const out: typeof results = [];
    const jobs: { name: string; payload: () => Promise<Record<string, unknown>> }[] = [
      ...(text.trim().length >= 50 ? [{ name: "Pasted talk", payload: async () => ({ text: text.trim() }) }] : []),
      ...files.map(file => ({
        name: file.name,
        payload: async () => {
          if (file.size > MAX_FILE) throw new Error("This file is over 5 MB.");
          if (/\.pdf$/i.test(file.name)) return { pdf_base64: await fileToBase64(file), filename: file.name };
          if (/\.docx$/i.test(file.name)) {
            const mammoth = await import("mammoth");
            const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
            if (value.trim().length < 50) throw new Error("No wording could be read from this file.");
            return { text: value.slice(0, 60000), filename: file.name };
          }
          return { text: (await file.text()).slice(0, 60000), filename: file.name };
        },
      })),
    ];
    for (const job of jobs) {
      try {
        const result = await tbtClaude<{ talk_id: string; number: number; title: string }>("convert_upload", await job.payload());
        // The person adding it sends it for approval; Claude itself can only ever create a draft.
        const { error } = await supabase.from("tbt_talks").update({ status: "in_review" }).eq("id", result.talk_id);
        out.push({ name: job.name, ok: true, talkId: result.talk_id, message: `TBT-${result.number} ${result.title} — ${error ? "saved as a draft" : "awaiting approval"}` });
      } catch (e) {
        out.push({ name: job.name, ok: false, message: errorText(e, "This talk could not be converted.") });
      }
      setResults([...out]);
    }
    setBusy(false);
    if (out.some(r => r.ok)) { onAdded(); setText(""); setFiles([]); }
  };
  return (
    <Dialog open={open} onOpenChange={next => { if (!busy) { onOpenChange(next); if (!next) setResults([]); } }}>
      <DialogContent className="tbt-module max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-tbt-heading text-2xl">Add to bank</DialogTitle>
          <DialogDescription>Paste a talk or attach PDF or Word files. Claude sorts each one into the house sections and it joins the bank as awaiting approval. Nothing goes live.</DialogDescription>
        </DialogHeader>
        <TbtTextarea label="Paste a talk" rows={7} value={text} onChange={e => setText(e.target.value)} />
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-tbt-line bg-tbt-panel px-3 text-[15px]">
          <Upload className="size-4" />
          <span>{files.length ? files.map(f => f.name).join(", ") : "Attach PDF or Word files (up to 5 MB each)"}</span>
          <input type="file" multiple accept=".pdf,.docx,.txt,.md" className="sr-only" onChange={e => setFiles(Array.from(e.target.files ?? []))} />
        </label>
        {results.length > 0 && (
          <ul className="space-y-2 text-[15px]" aria-live="polite">
            {results.map((r, i) => (
              <li key={i} className={cn("rounded-lg p-3", r.ok ? "bg-tbt-ok-bg" : "bg-tbt-bad-bg")}>
                <strong>{r.name}:</strong> {r.message}{" "}
                {r.talkId && <Link className="font-semibold underline" to={`/toolbox-talks/studio/${r.talkId}`}>Open</Link>}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TbtButton variant="ghost" asChild><Link to="/toolbox-talks/studio/new">Type it in yourself instead</Link></TbtButton>
          <TbtButton variant="claude" disabled={busy || (text.trim().length < 50 && files.length === 0)} onClick={convert}>
            <Sparkles />{busy ? "Converting…" : "Convert and add"}
          </TbtButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
