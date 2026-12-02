import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, CloudOff, Copy, Plus, UserPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtInput, TbtSelect, TbtTextarea } from "@/components/tbt/TbtField";
import { TbtSignaturePad } from "@/components/tbt/TbtSignaturePad";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { DECLARATIONS, LANGUAGES, errorText, groupsLabel, languageLabel, londonDateTime, presentSlides, talkContent, type TbtLanguage } from "@/lib/tbt/data";
import { enqueue, flushQueue, readQueue, type QueuedSignature, type SendResult } from "@/lib/tbt/offline-queue";
import { inGroups, loadSigners } from "@/lib/tbt/people";
import { sessionPdf } from "@/lib/tbt/session-pdf";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STEPS = ["present", "discuss", "sign", "close"] as const;
type Step = (typeof STEPS)[number];
type Action = { text: string; owner_id: string; due: string };

/** Full-screen "Run a talk" page for a tablet: present, discuss, sign, close. */
export default function TbtRunSessionPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { can, loading: rolesLoading } = useTbtRoles();
  const [params, setParams] = useSearchParams();
  const step = (STEPS as readonly string[]).includes(params.get("step") ?? "") ? (params.get("step") as Step) : "present";
  const setStep = (next: Step) => setParams({ step: next }, { replace: true });
  const valid = !!sessionId && UUID.test(sessionId);
  const [language, setLanguage] = useState<TbtLanguage>("en");
  const [slide, setSlide] = useState(0);
  const [question, setQuestion] = useState(0);
  const [notes, setNotes] = useState("");
  const [actions, setActions] = useState<Action[]>([]);
  const [draftAction, setDraftAction] = useState<Action>({ text: "", owner_id: "", due: "" });
  const [signing, setSigning] = useState<{ userId: string | null; name: string } | null>(null);
  const [guest, setGuest] = useState({ name: "", company: "" });
  const [queued, setQueued] = useState<QueuedSignature[]>(() => readQueue());
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const seeded = useRef(false);

  const query = useQuery({
    queryKey: ["tbt-run", sessionId],
    enabled: valid && can("run_sessions"),
    queryFn: async () => {
      const { data: session, error } = await supabase.from("tbt_sessions").select("*").eq("id", sessionId!).maybeSingle();
      if (error) throw error;
      if (!session) return null;
      const [talk, version, translations, signatures, signers] = await Promise.all([
        supabase.from("tbt_talks").select("*").eq("id", session.talk_id).single(),
        supabase.from("tbt_talk_versions").select("*").eq("id", session.version_id).single(),
        supabase.from("tbt_talk_translations").select("language,content").eq("version_id", session.version_id).eq("status", "approved"),
        supabase.from("tbt_signatures").select("*").eq("session_id", session.id),
        loadSigners(),
      ]);
      for (const r of [talk, version, translations, signatures]) if (r.error) throw r.error;
      return { session, talk: talk.data!, version: version.data!, translations: translations.data ?? [], signatures: signatures.data ?? [], ...signers };
    },
  });
  const data = query.data;
  useEffect(() => {
    if (!data || seeded.current) return;
    seeded.current = true;
    setNotes(data.session.questions_raised ?? "");
    setActions(Array.isArray(data.session.actions) ? (data.session.actions as unknown as Action[]) : []);
  }, [data]);

  const sync = useCallback(async () => {
    const result = await flushQueue(async (item): Promise<SendResult> => {
      const { error } = await supabase.from("tbt_signatures").insert(item);
      if (!error) return { ok: true };
      const network = !error.code && (!navigator.onLine || /fetch|network|load failed/i.test(error.message));
      return { ok: false, code: error.code, message: error.message, network };
    });
    setQueued(readQueue());
    setProblems(result.problems.map(p => p.message));
    if (result.sent.length) queryClient.invalidateQueries({ queryKey: ["tbt-run", sessionId] });
  }, [queryClient, sessionId]);
  useEffect(() => {
    void sync();
    window.addEventListener("online", sync);
    const timer = setInterval(() => { if (readQueue().length) void sync(); }, 20000);
    return () => { window.removeEventListener("online", sync); clearInterval(timer); };
  }, [sync]);

  const mine = queued.filter(q => q.session_id === sessionId);
  const people = useMemo(() => (data ? data.people.filter(p => inGroups(p, data.session.audience_groups)) : []), [data]);
  const signedBy = useMemo(() => {
    const map = new Map<string, { language: string; pending: boolean }>();
    for (const s of data?.signatures ?? []) if (s.user_id) map.set(s.user_id, { language: s.language, pending: false });
    for (const q of mine) if (q.user_id && !map.has(q.user_id)) map.set(q.user_id, { language: q.language, pending: true });
    return map;
  }, [data, mine]);
  const guests = [
    ...(data?.signatures ?? []).filter(s => !s.user_id).map(s => ({ id: s.id, name: s.guest_name ?? "Visitor", pending: false })),
    ...mine.filter(q => !q.user_id && !(data?.signatures ?? []).some(s => s.id === q.id)).map(q => ({ id: q.id, name: q.guest_name ?? "Visitor", pending: true })),
  ];
  const missed = people.filter(p => !signedBy.has(p.id));

  const saveNotes = async (nextActions = actions) => {
    if (!data || data.session.status !== "open") return;
    const { error } = await supabase.from("tbt_sessions").update({ questions_raised: notes.trim() || null, actions: nextActions }).eq("id", data.session.id);
    if (error) toast.error("Notes are kept on this screen but could not be saved yet. They are saved again when you close the session.");
  };
  const confirmSignature = async (svg: string) => {
    if (!data || !signing) return;
    const item: QueuedSignature = {
      id: crypto.randomUUID(), session_id: data.session.id, talk_id: data.talk.id, version_id: data.version.id,
      user_id: signing.userId, guest_name: signing.userId ? null : guest.name.trim(), guest_company: signing.userId ? null : guest.company.trim() || null,
      language, signature_svg: svg, signed_at: new Date().toISOString(), method: "tablet",
    };
    enqueue(item);
    setQueued(readQueue());
    setSigning(null); setGuest({ name: "", company: "" });
    if (!data.session.languages_used.includes(language)) {
      void supabase.from("tbt_sessions").update({ languages_used: [...data.session.languages_used, language] }).eq("id", data.session.id)
        .then(() => queryClient.invalidateQueries({ queryKey: ["tbt-run", sessionId] }));
    }
    await sync();
  };
  const closeSession = async () => {
    if (!data) return;
    setBusy(true);
    try {
      await sync();
      if (readQueue().some(q => q.session_id === data.session.id)) throw new Error("Some signatures are still saved on this tablet only. Connect to the internet and wait for them to sync before closing.");
      const { data: closed, error } = await supabase.from("tbt_sessions")
        .update({ status: "closed", questions_raised: notes.trim() || null, actions }).eq("id", data.session.id).select("*").single();
      if (error) throw error;
      const { data: sigs, error: se } = await supabase.from("tbt_signatures").select("*").eq("session_id", data.session.id);
      if (se) throw se;
      sessionPdf(data.talk, data.version, closed, sigs ?? [], data.names, missed.map(p => p.full_name ?? "Staff member")).save(`TBT-${data.talk.number}-signed-${closed.date_time.slice(0, 10)}.pdf`);
      for (const key of ["tbt-sessions", "tbt-dashboard", "tbt-run"]) queryClient.invalidateQueries({ queryKey: [key] });
      toast.success("Session closed and locked. The PDF with signatures has been downloaded.");
      navigate("/toolbox-talks/sessions");
    } catch (e) { toast.error(errorText(e, "The session could not be closed.")); } finally { setBusy(false); }
  };

  const shell = (body: React.ReactNode, bar?: React.ReactNode) => (
    <div className="tbt-module flex min-h-screen flex-col bg-tbt-canvas text-tbt-ink">
      {bar ?? (
        <div className="flex min-h-14 items-center justify-between gap-4 bg-tbt-ink px-5 text-white">
          <p className="font-tbt-heading text-[22px] font-bold uppercase tracking-wide">Run a talk</p>
          <TbtButton asChild variant="hivis"><Link to="/toolbox-talks/sessions">Leave</Link></TbtButton>
        </div>
      )}
      {body}
    </div>
  );
  const message = (text: string) => shell(<main className="flex flex-1 items-center justify-center p-6"><p className="max-w-xl text-center text-xl" role="status">{text}</p></main>);
  if (rolesLoading) return message("Loading…");
  if (!can("run_sessions")) return message("Only people who deliver Toolbox Talks can run a session.");
  if (!valid) return message("This session could not be found.");
  if (query.isLoading) return message("Loading the talk…");
  if (query.isError) return shell(<main className="flex flex-1 flex-col items-center justify-center gap-4 p-6"><p role="alert" className="text-xl">The session could not be loaded.</p><TbtButton onClick={() => query.refetch()}>Try again</TbtButton></main>);
  if (!data) return message("This session could not be found.");

  const { session, talk, version } = data;
  const closed = session.status === "closed";
  const translation = data.translations.find(t => t.language === language);
  const content = language === "en" || !translation ? talkContent(version) : talkContent(translation.content);
  const english = talkContent(version);
  const slides = presentSlides(content);
  const current = slides[Math.min(slide, slides.length - 1)];
  const questions = content.discussion_questions;
  const pendingCount = mine.length;

  return shell(
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 bg-tbt-hivis px-5 py-2">
        <ol className="flex flex-wrap items-center gap-1 font-tbt-heading text-[19px] font-semibold">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-1">
              {i > 0 && <span aria-hidden className="px-1 text-tbt-ink/50">—</span>}
              <button type="button" aria-current={step === s ? "step" : undefined} onClick={() => { void saveNotes(); setStep(s); }}
                className={cn("min-h-11 rounded px-2", step === s ? "bg-tbt-ink text-white" : "text-tbt-ink")}>
                {i + 1} {s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            </li>
          ))}
        </ol>
        <p className="font-tbt-heading text-[19px] font-bold tabular-nums">{signedBy.size + guests.length} of {people.length + guests.length} signed</p>
      </div>
      {pendingCount > 0 && (
        <p role="status" className="flex items-center gap-2 bg-tbt-warn-bg px-5 py-2 text-[15px] font-semibold text-tbt-warn">
          <CloudOff className="size-4" />{pendingCount} signature{pendingCount === 1 ? "" : "s"} saved on this tablet, syncing…
          <button type="button" className="min-h-11 underline" onClick={() => void sync()}>Try now</button>
        </p>
      )}
      {problems.length > 0 && <p role="alert" className="bg-tbt-bad-bg px-5 py-2 text-[15px] text-tbt-bad">A signature could not be saved: {problems[0]}</p>}
      {closed && <p role="status" className="bg-tbt-ok-bg px-5 py-2 text-[15px] font-semibold text-tbt-ok">This session is closed and locked.</p>}

      <main className="mx-auto w-full max-w-6xl flex-1 p-5 sm:p-8">
        {step === "present" && current && (
          <section aria-live="polite">
            <p className="text-[15px] text-tbt-mute">Section {Math.min(slide, slides.length - 1) + 1} of {slides.length}</p>
            <h2 className="mt-1 font-tbt-heading text-[44px] font-bold leading-[1.05]">{current.title}</h2>
            {current.text && <p className="mt-5 whitespace-pre-wrap text-[26px] leading-9">{current.text}</p>}
            {current.items.length > 0 && (
              current.numbered
                ? <ol className="mt-5 list-decimal space-y-3 pl-9 text-[26px] leading-9">{current.items.map((item, i) => <li key={i}>{item}</li>)}</ol>
                : <ul className="mt-5 list-disc space-y-3 pl-8 text-[26px] leading-9">{current.items.map((item, i) => <li key={i}>{item}</li>)}</ul>
            )}
            <div className="mt-8 flex flex-wrap justify-between gap-3">
              <TbtButton variant="secondary" className="min-h-14 px-6 text-lg" disabled={slide === 0} onClick={() => setSlide(s => Math.max(0, s - 1))}><ArrowLeft />Back</TbtButton>
              {slide < slides.length - 1
                ? <TbtButton className="min-h-14 px-6 text-lg" onClick={() => setSlide(s => s + 1)}>Next<ArrowRight /></TbtButton>
                : <TbtButton variant="hivis" className="min-h-14 px-6 text-lg" onClick={() => setStep("discuss")}>Go to questions<ArrowRight /></TbtButton>}
            </div>
          </section>
        )}
        {step === "present" && !current && <p className="text-xl">This talk has no wording to present.</p>}

        {step === "discuss" && (
          <section className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div>
              <p className="text-[15px] text-tbt-mute">Question {questions.length ? question + 1 : 0} of {questions.length}</p>
              <h2 className="mt-1 text-[32px] font-semibold leading-10">{questions[question] ?? "No discussion questions were written for this talk."}</h2>
              <div className="mt-6 flex flex-wrap gap-3">
                <TbtButton variant="secondary" className="min-h-14 px-6 text-lg" disabled={question === 0} onClick={() => setQuestion(q => q - 1)}><ArrowLeft />Back</TbtButton>
                {question < questions.length - 1
                  ? <TbtButton className="min-h-14 px-6 text-lg" onClick={() => setQuestion(q => q + 1)}>Next question<ArrowRight /></TbtButton>
                  : <TbtButton variant="hivis" className="min-h-14 px-6 text-lg" onClick={() => { void saveNotes(); setStep("sign"); }}>Go to signing<ArrowRight /></TbtButton>}
              </div>
            </div>
            <TbtCard className="space-y-4 p-5">
              <TbtTextarea label="Questions and points raised" rows={5} disabled={closed} value={notes} onChange={e => setNotes(e.target.value)} onBlur={() => void saveNotes()} />
              <div>
                <h3 className="font-tbt-heading text-xl font-bold">Actions</h3>
                <ul className="mt-2 space-y-2 text-[15px]">
                  {actions.length === 0 && <li className="text-tbt-mute">No actions yet.</li>}
                  {actions.map((a, i) => (
                    <li key={i} className="flex items-start justify-between gap-2 rounded-lg bg-tbt-panel p-2">
                      <span>{a.text}<span className="block text-[14px] text-tbt-mute">{a.owner_id ? data.names[a.owner_id] : "No owner"}{a.due ? ` · due ${a.due}` : ""}</span></span>
                      {!closed && <button type="button" className="min-h-11 px-2 text-[14px] underline" onClick={() => { const next = actions.filter((_, j) => j !== i); setActions(next); void saveNotes(next); }}>Remove</button>}
                    </li>
                  ))}
                </ul>
              </div>
              {!closed && (
                <div className="space-y-2 border-t border-tbt-line pt-3">
                  <TbtInput label="New action" value={draftAction.text} onChange={e => setDraftAction({ ...draftAction, text: e.target.value })} />
                  <div className="grid grid-cols-2 gap-2">
                    <TbtSelect label="Owner" value={draftAction.owner_id} onChange={v => setDraftAction({ ...draftAction, owner_id: v })} options={[{ value: "", label: "Choose" }, ...data.people.map(p => ({ value: p.id, label: p.full_name ?? "" }))]} />
                    <TbtInput label="Due" type="date" value={draftAction.due} onChange={e => setDraftAction({ ...draftAction, due: e.target.value })} />
                  </div>
                  <TbtButton variant="secondary" disabled={draftAction.text.trim().length < 3} onClick={() => { const next = [...actions, { ...draftAction, text: draftAction.text.trim() }]; setActions(next); setDraftAction({ text: "", owner_id: "", due: "" }); void saveNotes(next); }}><Plus />Add action</TbtButton>
                </div>
              )}
            </TbtCard>
          </section>
        )}

        {step === "sign" && (
          <section className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-tbt-heading text-[32px] font-bold">Tap your name to sign</h2>
                <TbtTag variant="info">{groupsLabel(session.audience_groups)} · {people.length}</TbtTag>
              </div>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {people.map(p => {
                  const done = signedBy.get(p.id);
                  const active = signing?.userId === p.id;
                  return (
                    <li key={p.id}>
                      <button type="button" disabled={!!done || closed} onClick={() => setSigning({ userId: p.id, name: p.full_name ?? "Staff member" })}
                        className={cn("min-h-[68px] w-full rounded-[10px] border-2 px-4 py-2 text-left", done ? "border-tbt-ok bg-tbt-ok-bg" : active ? "border-tbt-ink bg-tbt-hivis" : "border-tbt-line bg-tbt-surface")}>
                        <strong className="block text-[18px]">{p.full_name}</strong>
                        <span className={cn("text-[14px]", done ? "text-tbt-ok" : "text-tbt-mute")}>
                          {done ? <><Check className="mr-1 inline size-3.5" />{done.pending ? "Saved on this tablet" : "Signed"} · {languageLabel(done.language)}</> : active ? `Signing now… ${languageLabel(language)}` : "Tap to sign"}
                        </span>
                      </button>
                    </li>
                  );
                })}
                {guests.map(g => (
                  <li key={g.id} className="min-h-[68px] rounded-[10px] border-2 border-tbt-ok bg-tbt-ok-bg px-4 py-2">
                    <strong className="block text-[18px]">{g.name}</strong>
                    <span className="text-[14px] text-tbt-ok"><Check className="mr-1 inline size-3.5" />{g.pending ? "Saved on this tablet" : "Signed"} · Visitor</span>
                  </li>
                ))}
              </ul>
              {people.length === 0 && <p className="mt-4 text-[15px] text-tbt-mute">Nobody is listed in these teams. Add people as visitors, or check their team in Users.</p>}
              {!closed && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <TbtButton variant="secondary" onClick={() => setSigning({ userId: null, name: "" })}><UserPlus />Add visitor or agency worker</TbtButton>
                  <TbtButton variant="hivis" onClick={() => setStep("close")}>Finish signing<ArrowRight /></TbtButton>
                </div>
              )}
              <p className="mt-4 max-w-xl text-[14px] text-tbt-mute">Signatures belong to named people only. No group accounts. Each signature records the talk version and the language it was read in.</p>
            </div>
            {signing && (
              <TbtCard className="space-y-3 border-2 border-tbt-ink p-5">
                {signing.userId ? <h3 className="font-tbt-heading text-[26px] font-bold">{signing.name}</h3> : (
                  <div className="space-y-2">
                    <h3 className="font-tbt-heading text-[26px] font-bold">Visitor or agency worker</h3>
                    <TbtInput label="Full name" value={guest.name} onChange={e => setGuest({ ...guest, name: e.target.value })} />
                    <TbtInput label="Company" value={guest.company} onChange={e => setGuest({ ...guest, company: e.target.value })} />
                  </div>
                )}
                <TbtTag>{LANGUAGES.find(l => l.code === language)?.name}{language !== "en" ? ` · approved translation v${version.version_no}` : ` · version ${version.version_no}`}</TbtTag>
                <p className="text-[20px] font-semibold leading-7">{DECLARATIONS[language]}</p>
                {language !== "en" && <p className="text-[14px] text-tbt-mute">{DECLARATIONS.en}</p>}
                {!signing.userId && guest.name.trim().length < 3
                  ? <p className="text-[15px] text-tbt-mute">Enter the person's full name to sign.</p>
                  : <TbtSignaturePad key={signing.userId ?? "guest"} onConfirm={confirmSignature} onCancel={() => setSigning(null)} />}
              </TbtCard>
            )}
          </section>
        )}

        {step === "close" && (
          <section className="mx-auto max-w-3xl space-y-5">
            <h2 className="font-tbt-heading text-[32px] font-bold">Close the session</h2>
            <TbtCard className="space-y-3 p-5 text-[16px]">
              <p><strong>{signedBy.size + guests.length} signed</strong>{guests.length ? ` (including ${guests.length} visitor${guests.length === 1 ? "" : "s"})` : ""} · <strong>{missed.length} not signed</strong></p>
              {missed.length > 0 && <p className="text-tbt-mute">Not signed: {missed.map(p => p.full_name).join(", ")}</p>}
              {notes.trim() && <p><strong>Questions raised:</strong> {notes}</p>}
              {actions.length > 0 && <p><strong>Actions:</strong> {actions.map(a => a.text).join("; ")}</p>}
            </TbtCard>
            {missed.length > 0 && !closed && (
              <TbtCard className="space-y-2 p-5">
                <h3 className="font-tbt-heading text-xl font-bold">View & Sign link for the {missed.length} missed</h3>
                <p className="text-[15px] text-tbt-mute">Send this link to anyone who missed the talk. They sign in, read the talk in their language and sign; it is recorded against this session. The link only works while the session is open, so close the session once they have signed.</p>
                <TbtButton variant="secondary" onClick={async () => {
                  const link = `${window.location.origin}/toolbox-talks/sign/${session.id}`;
                  try { await navigator.clipboard.writeText(link); toast.success("Link copied"); } catch { window.prompt("Copy this link", link); }
                }}><Copy />Copy View & Sign link</TbtButton>
              </TbtCard>
            )}
            {!closed && (
              <div className="flex flex-wrap gap-3">
                <TbtButton variant="secondary" className="min-h-14 px-6 text-lg" onClick={() => setStep("sign")}><ArrowLeft />Back to signing</TbtButton>
                <TbtButton className="min-h-14 px-6 text-lg" disabled={busy} onClick={closeSession}>{busy ? "Closing…" : "Close session and download PDF"}</TbtButton>
              </div>
            )}
            {!closed && <p className="text-[14px] text-tbt-mute">Closing locks the session: no more signatures or changes. You can leave it open and come back to it from Sessions.</p>}
          </section>
        )}
      </main>
    </>,
    <div className="flex flex-wrap items-center justify-between gap-3 bg-tbt-ink px-5 py-3 text-white">
      <div className="min-w-0">
        <h1 className="font-tbt-heading text-[24px] font-bold leading-7">TBT-{talk.number} <span className="font-semibold">{content.title || talk.title}</span></h1>
        <p className="text-[14px] text-white/80">Session · {londonDateTime(session.date_time)}{session.group_label ? ` · ${session.group_label}` : ""}{session.site ? ` · ${session.site}` : ""} · Delivered by {session.delivered_by ? data.names[session.delivered_by] ?? "—" : "—"}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Language" className="flex rounded-lg bg-white/10 p-1">
          {LANGUAGES.map(l => {
            const available = l.code === "en" || data.translations.some(t => t.language === l.code);
            return (
              <button key={l.code} type="button" disabled={!available} aria-pressed={language === l.code} title={available ? l.name : `${l.name}: no approved translation yet`}
                onClick={() => setLanguage(l.code)}
                className={cn("min-h-11 min-w-11 rounded-md px-3 text-[15px] font-semibold", language === l.code ? "bg-tbt-hivis text-tbt-ink" : available ? "text-white" : "text-white/35")}>
                {l.label}
              </button>
            );
          })}
        </div>
        <TbtButton variant="secondary" onClick={() => { void saveNotes(); if (closed) navigate("/toolbox-talks/sessions"); else setStep("close"); }}>{closed ? "Leave" : "End session"}</TbtButton>
      </div>
    </div>,
  );
}
