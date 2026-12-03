import { Fragment, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DndContext, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { ChevronDown, ChevronRight, Download, GripVertical, Plus, Sparkles } from "lucide-react";
import { jsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtInput, TbtLoadState, TbtPageTitle, TbtSelect, TbtTextarea } from "@/components/tbt/TbtField";
import { WriteWithClaudeDialog, type WritePrefill } from "@/components/tbt/WriteWithClaudeDialog";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { tbtClaude } from "@/lib/tbt/claude";
import { statusLabel } from "@/lib/tbt/studio";
import {
  FORMAT_GROUPS, FORMAT_LABEL, IDEA_AUDIENCE_LABEL, IDEA_STATUS_LABEL, PRIORITY_TAG, SEASON_BORDER, cap, downloadCsv, errorText, ideaStatusTag,
  monthLabel, nextIdeaCode, nextMonths, seasonOfKey, talkStatusTag, todayMonthKey, type TbtFormat, type TbtIdea, type TbtPlanSlot,
} from "@/lib/tbt/data";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type TalkLite = { id: string; number: number; title: string; status: string };
type Suggestion = { audience: keyof typeof IDEA_AUDIENCE_LABEL; topic: string; area: string; covers: string; why_now: string; priority: "high" | "medium" | "low"; format: TbtFormat; format_reason: string };
const blankIdea = { audience: "drivers", topic: "", area: "", covers: "", why_now: "", priority: "medium", format: "shared" };
const opts = (record: Record<string, string>, all = "All") => [{ value: "", label: all }, ...Object.entries(record).map(([value, label]) => ({ value, label }))];

export default function TbtIdeasPage() {
  const { can } = useTbtRoles();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string) =>
    setParams(prev => { const next = new URLSearchParams(prev); if (value) next.set(key, value); else next.delete(key); return next; }, { replace: true });
  const q = params.get("q") ?? "", audience = params.get("audience") ?? "", format = params.get("format") ?? "", area = params.get("area") ?? "";
  const priority = params.get("priority") ?? "", status = params.get("status") ?? "", yearView = params.get("plan") === "year";
  const [open, setOpen] = useState<string | null>(null);
  const [write, setWrite] = useState<WritePrefill | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(blankIdea);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestNote, setSuggestNote] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [suggestError, setSuggestError] = useState("");
  const [busy, setBusy] = useState(false);
  const thisMonth = todayMonthKey();
  const months = useMemo(() => nextMonths(12), []);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const query = useQuery({
    queryKey: ["tbt-ideas"],
    queryFn: async () => {
      const [ideas, slots, talks, gaps] = await Promise.all([
        supabase.from("tbt_ideas").select("*").order("code"),
        supabase.from("tbt_plan_slots").select("*").order("month").order("week", { nullsFirst: false }).order("created_at"),
        supabase.from("tbt_talks").select("id,number,title,status"),
        supabase.from("tbt_gaps").select("*"),
      ]);
      for (const r of [ideas, slots, talks, gaps]) if (r.error) throw r.error;
      return { ideas: ideas.data ?? [], slots: slots.data ?? [], talks: (talks.data ?? []) as TalkLite[], gaps: gaps.data ?? [] };
    },
  });
  const ideas = query.data?.ideas ?? [];
  const slots = query.data?.slots ?? [];
  const talkById = useMemo(() => new Map((query.data?.talks ?? []).map(t => [t.id, t])), [query.data]);
  const ideaById = useMemo(() => new Map(ideas.map(i => [i.id, i])), [ideas]);
  const areas = useMemo(() => [...new Set(ideas.map(i => i.area).filter((a): a is string => !!a))].sort(), [ideas]);
  const written = ideas.filter(i => i.talk_id).length;
  const needle = q.trim().toLowerCase();
  const shown = ideas.filter(i =>
    (!needle || [i.code, i.topic, i.covers, i.why_now].some(v => v?.toLowerCase().includes(needle))) &&
    (!audience || i.audience === audience) && (!format || i.format === format) && (!area || i.area === area) && (!priority || i.priority === priority) &&
    (!status || (status === "not_written" ? !i.talk_id : i.status === status)));
  const refresh = () => { for (const key of ["tbt-ideas", "tbt-dashboard", "tbt-bank"]) queryClient.invalidateQueries({ queryKey: [key] }); };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); refresh(); } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  };

  /** Setting a month puts the idea in that month's card; clearing it takes it out of the plan. */
  const planIdea = (idea: TbtIdea, month: string) => run(async () => {
    const existing = slots.find(s => s.idea_id === idea.id);
    if (!month) {
      if (existing) { const { error } = await supabase.from("tbt_plan_slots").delete().eq("id", existing.id); if (error) throw error; }
    } else if (existing) {
      const { error } = await supabase.from("tbt_plan_slots").update({ month, season: seasonOfKey(month), week: null }).eq("id", existing.id); if (error) throw error;
    } else {
      const { error } = await supabase.from("tbt_plan_slots").insert({ month, season: seasonOfKey(month), item_type: "idea", idea_id: idea.id, kind: "new", note: idea.topic, audience: IDEA_AUDIENCE_LABEL[idea.audience] });
      if (error) throw error;
    }
    const nextStatus = idea.status === "idea" && month ? "planned" : idea.status === "planned" && !month ? "idea" : idea.status;
    const { error } = await supabase.from("tbt_ideas").update({ planned_month: month || null, status: nextStatus }).eq("id", idea.id);
    if (error) throw error;
  });
  const moveSlot = (slot: TbtPlanSlot, month: string) => run(async () => {
    const { error } = await supabase.from("tbt_plan_slots").update({ month, season: seasonOfKey(month), week: null }).eq("id", slot.id);
    if (error) throw error;
    if (slot.idea_id) { const { error: ie } = await supabase.from("tbt_ideas").update({ planned_month: month }).eq("id", slot.idea_id); if (ie) throw ie; }
    toast.success(`Moved to ${monthLabel(month)}`);
  });
  const onDragEnd = (event: DragEndEvent) => {
    const slot = slots.find(s => s.id === event.active.id);
    const month = event.over ? String(event.over.id) : "";
    if (slot && month && month !== slot.month) void moveSlot(slot, month);
  };
  const blankDraft = (idea: TbtIdea) => run(async () => {
    const fmt: TbtFormat = idea.format ?? (idea.audience === "drivers" ? "drivers_only" : idea.audience === "yard" ? "yard_only" : "all_staff");
    const { data: talk, error } = await supabase.from("tbt_talks").insert({ title: idea.topic, audience_format: fmt, audience_groups: FORMAT_GROUPS[fmt], source_idea_id: idea.id, area: idea.area, owner_id: user?.id ?? null }).select("id").single();
    if (error) throw error;
    const { data: version, error: ve } = await supabase.from("tbt_talk_versions").insert({ talk_id: talk.id, version_no: 1 }).select("id").single();
    if (ve) throw ve;
    const { error: te } = await supabase.from("tbt_talks").update({ current_version_id: version.id }).eq("id", talk.id); if (te) throw te;
    const { error: ie } = await supabase.from("tbt_ideas").update({ talk_id: talk.id, status: "drafting" }).eq("id", idea.id); if (ie) throw ie;
    navigate(`/toolbox-talks/studio/${talk.id}`);
  });
  const saveIdea = (values: typeof blankIdea, after?: () => void) => run(async () => {
    const aud = values.audience as keyof typeof IDEA_AUDIENCE_LABEL;
    const { data: codes, error: ce } = await supabase.from("tbt_ideas").select("code"); if (ce) throw ce;
    const { error } = await supabase.from("tbt_ideas").insert({
      code: nextIdeaCode(aud, (codes ?? []).map(c => c.code)), audience: aud, topic: values.topic.trim(), area: values.area.trim() || null,
      covers: values.covers.trim() || null, why_now: values.why_now.trim() || null, priority: values.priority as TbtIdea["priority"], format: values.format as TbtFormat,
      format_reason: "format_reason" in values ? String(values.format_reason) : null,
    });
    if (error) throw error;
    toast.success("Idea added"); after?.();
  });
  const suggest = async () => {
    setBusy(true); setSuggestError("");
    try { setSuggestions((await tbtClaude<{ ideas: Suggestion[] }>("suggest_ideas", { audience: audience || undefined, area: area || undefined, notes: suggestNote.trim() || undefined })).ideas ?? []); }
    catch (e) { setSuggestError(errorText(e)); } finally { setBusy(false); }
  };

  const slotView = (slot: TbtPlanSlot) => {
    const idea = slot.idea_id ? ideaById.get(slot.idea_id) : undefined;
    const talk = slot.talk_id ? talkById.get(slot.talk_id) : idea?.talk_id ? talkById.get(idea.talk_id) : undefined;
    return {
      code: talk ? `TBT-${talk.number}` : idea?.code ?? "—",
      label: slot.note || talk?.title || idea?.topic || slot.theme || "",
      status: talk ? statusLabel(talk.status) : "To write",
      tag: talk ? talkStatusTag(talk.status) : ("warn" as const),
      link: talk ? `/toolbox-talks/studio/${talk.id}` : null,
    };
  };
  const planRows = () => months.flatMap(m => slots.filter(s => s.month === m).map(s => { const v = slotView(s); return [monthLabel(m), s.week ?? "", v.code, v.label, s.kind === "re_run" ? "Re-run" : cap(s.kind), v.status]; }));
  const exportPlan = () => {
    const rows = planRows();
    downloadCsv(`toolbox-talks-plan-${thisMonth}.csv`, [["Month", "Week", "Talk", "What", "Type", "Status"], ...rows]);
    const doc = new jsPDF();
    doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.text(`Toolbox Talks seasonal plan · ${monthLabel(months[0])} to ${monthLabel(months[11])}`, 14, 16);
    let y = 26, last = "";
    for (const r of rows) {
      if (y > 280) { doc.addPage(); y = 16; }
      if (r[0] !== last) { y += 3; doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text(String(r[0]), 14, y); y += 6; last = String(r[0]); }
      doc.setFont("helvetica", "normal"); doc.setFontSize(9);
      const line = doc.splitTextToSize(`${r[2]}  ${r[3]}  ·  ${r[4]}  ·  ${r[5]}`, 180) as string[];
      doc.text(line, 16, y); y += line.length * 4.5;
    }
    doc.save(`toolbox-talks-plan-${thisMonth}.pdf`);
  };

  return (
    <div className="space-y-6">
      <TbtPageTitle title="Ideas bank" note={`${ideas.length} ideas · ${written} written · ${ideas.length - written} still to write. Status runs Idea → Planned → Drafting → In review → Approved.`}>
        {can("write_talks") && <TbtButton variant="secondary" onClick={() => { setForm(blankIdea); setAdding(true); }}><Plus />Add idea</TbtButton>}
        {can("write_talks") && <TbtButton variant="claude" onClick={() => { setSuggestions(null); setSuggestError(""); setSuggesting(true); }}><Sparkles />Suggest new ideas</TbtButton>}
      </TbtPageTitle>
      <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="the ideas bank" />
      {query.data && (
        <>
          <TbtCard className="p-6">
            <h2 className="font-tbt-heading text-[24px] font-semibold">Gaps to close</h2>
            <ul className="mt-4 grid gap-x-8 gap-y-3 md:grid-cols-2">
              {query.data.gaps.length ? query.data.gaps.map((gap, i) => (
                <li key={i}>
                  <Link className="flex flex-wrap items-start gap-2" to={gap.talk_id ? `/toolbox-talks/studio/${gap.talk_id}` : "/toolbox-talks/ideas"}>
                    <TbtTag variant={gap.severity === "bad" ? "bad" : "warn"}>
                      {gap.gap_type === "mandatory_unsigned" ? "Sign-offs needed" : gap.gap_type === "plan_draft_needed" ? "Draft needed" : "High priority"}
                    </TbtTag>
                    <span>{gap.label}</span>
                  </Link>
                </li>
              )) : <li className="text-tbt-mute">No recorded gaps in the programme.</li>}
            </ul>
          </TbtCard>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <TbtInput label="Search" placeholder="e.g. asbestos" value={q} onChange={e => set("q", e.target.value)} wrapperClassName="col-span-2 md:col-span-1" />
            <TbtSelect label="Audience" value={audience} onChange={v => set("audience", v)} options={opts(IDEA_AUDIENCE_LABEL)} />
            <TbtSelect label="Format" value={format} onChange={v => set("format", v)} options={opts(FORMAT_LABEL)} />
            <TbtSelect label="Area" value={area} onChange={v => set("area", v)} options={[{ value: "", label: "All" }, ...areas.map(a => ({ value: a, label: a }))]} />
            <TbtSelect label="Priority" value={priority} onChange={v => set("priority", v)} options={opts({ high: "High", medium: "Medium", low: "Low" })} />
            <TbtSelect label="Status" value={status} onChange={v => set("status", v)} options={[{ value: "", label: "All" }, { value: "not_written", label: "Not written" }, ...Object.entries(IDEA_STATUS_LABEL).map(([value, label]) => ({ value, label }))]} />
          </div>
          <div className="overflow-x-auto rounded-[10px] border border-tbt-line bg-tbt-surface">
            <table className="w-full min-w-[820px] border-collapse text-left text-[15px]">
              <caption className="sr-only">Ideas bank</caption>
              <thead>
                <tr className="bg-tbt-ink text-white">
                  {["ID / format", "Topic and why now", "Area", "Priority", "Planned", "Status", ""].map((h, i) => (
                    <th key={i} scope="col" className="px-4 py-3 font-tbt-heading text-[17px] font-semibold">{h || <span className="sr-only">Action</span>}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr><td colSpan={7} className="p-6 text-tbt-mute">{ideas.length ? "No ideas match these filters." : "No ideas yet. Add one, or bring in the programme list."}</td></tr>
                )}
                {shown.map(idea => {
                  const talk = idea.talk_id ? talkById.get(idea.talk_id) : undefined;
                  const expanded = open === idea.id;
                  return (
                    <Fragment key={idea.id}>
                      <tr className="border-t border-tbt-line align-top">
                        <td className="px-4 py-3">
                          <button type="button" aria-expanded={expanded} aria-label={`${expanded ? "Hide" : "Show"} details for ${idea.code}`} onClick={() => setOpen(expanded ? null : idea.id)}
                            className="flex min-h-11 items-center gap-1 font-tbt-heading text-[19px] font-bold">
                            {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}{idea.code}
                          </button>
                          {idea.format && <TbtTag variant={idea.format === "shared" ? "ok" : "neutral"}>{FORMAT_LABEL[idea.format]}</TbtTag>}
                        </td>
                        <td className="px-4 py-3"><strong className="font-semibold">{idea.topic}</strong><p className="text-[14px] text-tbt-mute">{idea.why_now}</p></td>
                        <td className="px-4 py-3">{idea.area ?? "—"}</td>
                        <td className="px-4 py-3"><TbtTag variant={PRIORITY_TAG[idea.priority]}>{cap(idea.priority)}</TbtTag></td>
                        <td className="px-4 py-3">
                          {can("write_talks") ? (
                            <select aria-label={`Planned month for ${idea.code}`} disabled={busy} value={idea.planned_month ?? ""} onChange={e => planIdea(idea, e.target.value)}
                              className="min-h-11 rounded-lg border border-tbt-line bg-tbt-surface px-2 text-[15px]">
                              <option value="">—</option>
                              {idea.planned_month && !months.includes(idea.planned_month) && <option value={idea.planned_month}>{monthLabel(idea.planned_month, true)}</option>}
                              {months.map(m => <option key={m} value={m}>{monthLabel(m, true)}</option>)}
                            </select>
                          ) : idea.planned_month ? monthLabel(idea.planned_month, true) : "—"}
                        </td>
                        <td className="px-4 py-3"><TbtTag variant={talk ? talkStatusTag(talk.status) : ideaStatusTag(idea.status)}>{talk ? statusLabel(talk.status) : IDEA_STATUS_LABEL[idea.status]}</TbtTag></td>
                        <td className="px-4 py-3 text-right">
                          {talk ? (
                            <TbtButton variant="secondary" asChild><Link to={`/toolbox-talks/studio/${talk.id}`}>{talk.status === "drafting" ? "Open draft" : `Open TBT-${talk.number}`}</Link></TbtButton>
                          ) : can("write_talks") ? (
                            <TbtButton variant="claude" onClick={() => setWrite({ ideaId: idea.id, topic: idea.topic, audience: idea.audience, format: idea.format ?? "shared" })}><Sparkles />Write</TbtButton>
                          ) : null}
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-tbt-panel">
                          <td colSpan={7} className="px-4 py-4">
                            <dl className="grid gap-3 text-[15px] md:grid-cols-3">
                              <div><dt className="font-semibold">Covers</dt><dd className="text-tbt-mute">{idea.covers || "Not recorded"}</dd></div>
                              <div><dt className="font-semibold">Pairs with</dt><dd className="text-tbt-mute">{idea.pairs_with_code || "Nothing"}</dd></div>
                              <div><dt className="font-semibold">Why this format</dt><dd className="text-tbt-mute">{idea.format_reason || "Not recorded"}</dd></div>
                            </dl>
                            {!talk && can("write_talks") && <TbtButton className="mt-3" variant="secondary" disabled={busy} onClick={() => blankDraft(idea)}>Start a blank draft myself</TbtButton>}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            <p className="border-t border-tbt-line px-4 py-3 text-[14px] text-tbt-mute">Showing {shown.length} of {ideas.length} ideas</p>
          </div>

          <TbtPageTitle title={`Seasonal plan · ${monthLabel(months[0], true)} to ${monthLabel(months[11], true)}`} note="One talk a week, alternating drivers and yard. Write a month ahead. Real events replace the planned talk. Drag a talk to another month to move it.">
            <TbtButton variant="secondary" aria-pressed={yearView} onClick={() => set("plan", yearView ? "" : "year")}>{yearView ? "Next 5 months" : "Year view"}</TbtButton>
            <TbtButton variant="secondary" onClick={exportPlan}><Download />Export plan</TbtButton>
          </TbtPageTitle>
          <DndContext sensors={sensors} onDragEnd={onDragEnd}>
            <div className={cn("grid gap-3 sm:grid-cols-2", yearView ? "lg:grid-cols-3 2xl:grid-cols-4" : "lg:grid-cols-3 2xl:grid-cols-5")}>
              {(yearView ? months : months.slice(0, 5)).map(m => (
                <MonthCard key={m} month={m} now={m === thisMonth} theme={slots.find(s => s.month === m && s.theme)?.theme ?? null}>
                  {slots.filter(s => s.month === m).map(s => <PlanItem key={s.id} slot={s} view={slotView(s)} draggable={can("write_talks") && !busy} />)}
                </MonthCard>
              ))}
            </div>
          </DndContext>
        </>
      )}

      <WriteWithClaudeDialog open={!!write} onOpenChange={o => !o && setWrite(null)} prefill={write ?? undefined} />
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="tbt-module max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle className="font-tbt-heading text-2xl">Add idea</DialogTitle><DialogDescription>The idea gets the next free code for its audience.</DialogDescription></DialogHeader>
          <TbtInput label="Topic" value={form.topic} onChange={e => setForm({ ...form, topic: e.target.value })} />
          <div className="grid gap-3 sm:grid-cols-3">
            <TbtSelect label="Audience" value={form.audience} onChange={v => setForm({ ...form, audience: v })} options={Object.entries(IDEA_AUDIENCE_LABEL).map(([value, label]) => ({ value, label }))} />
            <TbtSelect label="Priority" value={form.priority} onChange={v => setForm({ ...form, priority: v })} options={[{ value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }]} />
            <TbtSelect label="Format" value={form.format} onChange={v => setForm({ ...form, format: v })} options={Object.entries(FORMAT_LABEL).map(([value, label]) => ({ value, label }))} />
          </div>
          <TbtInput label="Area" placeholder="e.g. Vehicle, Health, Plant" value={form.area} onChange={e => setForm({ ...form, area: e.target.value })} />
          <TbtTextarea label="What it covers" rows={2} value={form.covers} onChange={e => setForm({ ...form, covers: e.target.value })} />
          <TbtTextarea label="Why now" rows={2} value={form.why_now} onChange={e => setForm({ ...form, why_now: e.target.value })} />
          <TbtButton disabled={busy || form.topic.trim().length < 3} onClick={() => saveIdea(form, () => setAdding(false))}>Save idea</TbtButton>
        </DialogContent>
      </Dialog>
      <Dialog open={suggesting} onOpenChange={o => !busy && setSuggesting(o)}>
        <DialogContent className="tbt-module max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-tbt-heading text-2xl text-tbt-claude"><Sparkles className="size-5" />Suggest new ideas</DialogTitle>
            <DialogDescription>Claude checks the library and this ideas bank first, then suggests up to 10 ideas. Only the ones you add are saved.</DialogDescription>
          </DialogHeader>
          <TbtTextarea label="Anything to focus on (optional)" rows={2} value={suggestNote} onChange={e => setSuggestNote(e.target.value)} placeholder="e.g. more for the yard this spring" />
          {suggestError && <p role="alert" className="rounded-lg bg-tbt-bad-bg p-3 text-[15px] text-tbt-bad">{suggestError}</p>}
          {!suggestions && <TbtButton variant="claude" disabled={busy} onClick={suggest}><Sparkles />{busy ? "Thinking…" : "Suggest ideas"}</TbtButton>}
          <ul className="space-y-3">
            {suggestions?.map(s => (
              <li key={s.topic} className="rounded-[10px] border border-tbt-line p-3 text-[15px]">
                <div className="flex flex-wrap items-center gap-2"><strong>{s.topic}</strong><TbtTag variant={PRIORITY_TAG[s.priority]}>{cap(s.priority)}</TbtTag><TbtTag>{IDEA_AUDIENCE_LABEL[s.audience]}</TbtTag></div>
                <p className="mt-1 text-tbt-mute">{s.covers}</p><p className="text-[14px] text-tbt-mute">Why now: {s.why_now}</p>
                <TbtButton className="mt-2" variant="secondary" disabled={busy} onClick={() => saveIdea({ ...blankIdea, ...s } as typeof blankIdea, () => setSuggestions(prev => prev?.filter(x => x.topic !== s.topic) ?? null))}>Add to ideas</TbtButton>
              </li>
            ))}
            {suggestions?.length === 0 && <li className="text-[15px] text-tbt-mute">No more suggestions to add.</li>}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MonthCard({ month, now, theme, children }: { month: string; now: boolean; theme: string | null; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: month });
  const empty = !children || (Array.isArray(children) && children.length === 0);
  return (
    <TbtCard ref={setNodeRef} className={cn("border-t-[5px] p-4", SEASON_BORDER[seasonOfKey(month)], now && "outline outline-2 outline-tbt-info", isOver && "bg-tbt-panel")}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-tbt-heading text-[20px] font-bold">{monthLabel(month)}</h3>
        {now && <TbtTag variant="dark">Now</TbtTag>}
      </div>
      <p className="text-[14px] text-tbt-mute">{cap(seasonOfKey(month))}{theme ? ` · ${theme}` : ""}</p>
      <ul className="mt-3 space-y-2">{empty ? <li className="text-[14px] text-tbt-mute">Nothing planned</li> : children}</ul>
    </TbtCard>
  );
}

function PlanItem({ slot, view, draggable }: { slot: TbtPlanSlot; view: { code: string; label: string; status: string; tag: "ok" | "warn" | "info" | "neutral" | "bad" | "claude" | "dark"; link: string | null }; draggable: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: slot.id, disabled: !draggable });
  return (
    <li ref={setNodeRef} style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 20, position: "relative" } : undefined}
      className={cn("flex items-start gap-1 rounded-lg bg-tbt-surface", isDragging && "shadow-lg ring-2 ring-tbt-hivis")}>
      {draggable && (
        <button type="button" aria-label={`Move ${view.code} to another month`} className="flex min-h-11 w-7 shrink-0 cursor-grab touch-none items-center justify-center text-tbt-mute" {...attributes} {...listeners}>
          <GripVertical className="size-4" />
        </button>
      )}
      <div className="min-w-0 flex-1 py-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          {view.link ? <Link to={view.link} className="font-semibold underline-offset-2 hover:underline">{view.code}</Link> : <strong className="font-semibold">{view.code}</strong>}
          <TbtTag variant={view.tag}>{view.status}</TbtTag>
        </div>
        <p className="text-[14px] text-tbt-mute">{slot.week ? `Wk ${slot.week} · ` : ""}{view.label}</p>
      </div>
    </li>
  );
}
