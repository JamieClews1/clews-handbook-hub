import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCardTitle } from "@/components/tbt/TbtCard";
import { DeepLTranslateButton } from "@/components/tbt/DeepLTranslateButton";
import { TbtTag } from "@/components/tbt/TbtTag";
import { Textarea } from "@/components/ui/textarea";
import { tbtClaude } from "@/lib/tbt/claude";
import { changedSections, sourceList, type ClaudeChanges, type TalkSource } from "@/lib/tbt/suggestions";

export interface RewriteRequest { section: string; style: string; instruction?: string; nonce: number }
interface StandardCheck { section: string; rule: string; pass: boolean; issue: string; fix: string }
interface Props {
  enabled: boolean;
  /** DeepL remains available for an approved live version even while Claude editing is locked. */
  canTranslate: boolean;
  versionId: string | null;
  /** Why Claude is unavailable, shown instead of the controls. */
  disabledReason?: string;
  standardVersion: number | string;
  hasIdea: boolean;
  liveChecks: { key: string; label: string; pass: boolean }[];
  current: Record<string, unknown>;
  sources: unknown;
  closest: { id: string; number: number; title: string | null }[];
  /** Saves the draft first and returns the saved version id, so Claude always reads what is on screen. */
  saveFirst: () => Promise<string | null>;
  onApply: (changes: ClaudeChanges) => void;
  onSources: (sources: TalkSource[]) => void;
  onTranslated: () => void;
  rewrite: RewriteRequest | null;
}

/** Claude tools for one talk. Every result is a suggestion: nothing changes until the person presses Accept. */
export function StudioClaudePanel(p: Props) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<{ checks: StandardCheck[]; summary: string } | null>(null);
  const [suggestion, setSuggestion] = useState<{ explanation: string; changes: ClaudeChanges; model?: string } | null>(null);
  const [ask, setAsk] = useState("");
  const handled = useRef(0);

  const run = async <T,>(label: string, action: string, payload: Record<string, unknown>, done: (result: T) => void) => {
    if (busy) return;
    setBusy(label); setError("");
    try {
      const versionId = await p.saveFirst();
      if (!versionId) throw new Error("Save the talk first, then try again.");
      done(await tbtClaude<T>(action, { version_id: versionId, ...payload }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Claude could not complete this request.");
    } finally {
      setBusy("");
    }
  };
  type Edit = { explanation: string; changes: ClaudeChanges; model?: string };
  const suggest = (r: Edit) => {
    if (Object.keys(r.changes ?? {}).length === 0) toast.info(r.explanation || "Claude suggested no changes.");
    else setSuggestion(r);
  };

  useEffect(() => {
    if (!p.rewrite || p.rewrite.nonce === handled.current) return;
    handled.current = p.rewrite.nonce;
    void run<Edit>("Rewriting", "rewrite_section", { section: p.rewrite.section, style: p.rewrite.style, instruction: p.rewrite.instruction }, suggest);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.rewrite]);

  const sources = sourceList(p.sources);
  const unverified = sources.filter(s => !s.verified).length;
  const diff = suggestion ? changedSections(p.current, suggestion.changes) : [];
  const block = "rounded-lg bg-tbt-panel p-4";

  return (
    <aside className="space-y-4 rounded-[10px] border border-tbt-claude bg-tbt-surface p-5 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:py-3 [&_button]:leading-5">
      <div className="flex items-center justify-between">
        <TbtCardTitle className="flex items-center gap-2 text-tbt-claude"><Sparkles className="size-5" />Claude</TbtCardTitle>
        {busy && <TbtTag variant="claude" role="status">{busy}…</TbtTag>}
      </div>
      <div>
        <p className="text-sm text-tbt-mute">Sent with each request</p>
        <div className="mt-1 flex flex-wrap gap-2">
          <TbtTag>Writing standard v{p.standardVersion}</TbtTag>
          <TbtTag>Company profile</TbtTag>
          <TbtTag>Library titles</TbtTag>
          {p.hasIdea && <TbtTag>Source idea</TbtTag>}
        </div>
      </div>
      {!p.enabled && p.disabledReason && <p className="rounded-lg bg-tbt-panel p-3 text-sm text-tbt-mute">{p.disabledReason}</p>}
      {error && <p role="alert" className="rounded-lg bg-tbt-bad-bg p-3 text-sm text-tbt-bad">{error}</p>}

      {suggestion && (
        <div className="space-y-3 rounded-lg border border-tbt-claude bg-tbt-claude-bg p-4">
          <h3 className="font-tbt-heading text-xl font-bold">Claude's suggestion</h3>
          {suggestion.explanation && <p className="text-sm">{suggestion.explanation}</p>}
          {diff.map(d => (
            <div key={d.key} className="space-y-2 text-sm">
              <p className="font-semibold">{d.label}</p>
              <div className="rounded bg-tbt-surface p-2"><span className="font-semibold text-tbt-mute">Before</span><p className="whitespace-pre-wrap">{d.before || "Empty"}</p></div>
              <div className="rounded bg-tbt-surface p-2"><span className="font-semibold text-tbt-ok">After</span><p className="whitespace-pre-wrap">{d.after || "Empty"}</p></div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <TbtButton onClick={() => { p.onApply(suggestion.changes); setSuggestion(null); toast.success("Suggestion accepted. Check it, then save."); }}>Accept</TbtButton>
            <TbtButton variant="secondary" onClick={() => setSuggestion(null)}>Discard</TbtButton>
          </div>
        </div>
      )}

      <div className="rounded-lg bg-tbt-warn-bg p-4">
        <h3 className="font-tbt-heading text-xl font-bold">Standard check</h3>
        <ul className="mt-2 space-y-2 text-sm">
          {p.liveChecks.map(c => (
            <li key={c.key} className="flex justify-between gap-2"><span>{c.label}</span><span className={c.pass ? "text-tbt-ok" : "text-tbt-warn"}>{c.pass ? "Pass" : "Review"}</span></li>
          ))}
        </ul>
        {checks && (
          <div className="mt-3 space-y-2 border-t border-tbt-line pt-3 text-sm">
            {checks.summary && <p>{checks.summary}</p>}
            {checks.checks.filter(c => !c.pass).map((c, i) => (
              <div key={i} className="rounded bg-tbt-surface p-2">
                <p className="font-semibold">{c.rule}</p>
                <p>{c.issue}</p>
                {c.fix && <p className="text-tbt-mute">Fix: {c.fix}</p>}
              </div>
            ))}
            {checks.checks.every(c => c.pass) && <p className="text-tbt-ok">Every rule passes.</p>}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <TbtButton variant="claude" disabled={!p.enabled || !!busy}
            onClick={() => run<{ checks: StandardCheck[]; summary: string }>("Checking", "check_standard", {}, r => setChecks({ checks: r.checks ?? [], summary: r.summary ?? "" }))}>Show me</TbtButton>
          <TbtButton variant="secondary" disabled={!p.enabled || !!busy}
            onClick={() => run<Edit>("Fixing", "ask", { text: "Fix every place where this talk breaks the writing standard. Change only what is needed and keep the facts." }, suggest)}>Fix</TbtButton>
        </div>
      </div>

      <div className={block}>
        <h3 className="font-tbt-heading text-xl font-bold">Facts to verify</h3>
        {sources.length === 0 ? <p className="mt-1 text-sm text-tbt-mute">Not checked yet. Facts must be checked before approval.</p> : (
          <ul className="mt-2 space-y-2 text-sm">
            {sources.map((s, i) => (
              <li key={i} className="rounded bg-tbt-surface p-2">
                <p>{s.claim}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2">
                  <TbtTag variant={s.verified ? "ok" : "warn"}>{s.verified ? "Source given" : "Unverified"}</TbtTag>
                  {s.url ? <a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.label || "Source"}</a> : <span className="text-tbt-mute">{s.label}</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
        {unverified > 0 && <p className="mt-2 text-sm text-tbt-warn">{unverified} unverified. The approver must accept these with a note.</p>}
        <TbtButton className="mt-2" variant="claude" disabled={!p.enabled || !!busy}
          onClick={() => run<{ sources: TalkSource[] }>("Checking facts", "check_facts", {}, r => { p.onSources(r.sources ?? []); toast.success("Facts listed. Save to keep them."); })}>Check facts</TbtButton>
      </div>

      <div className={block}>
        <h3 className="font-tbt-heading text-xl font-bold">No repeats</h3>
        {p.closest.length === 0 ? <p className="mt-1 text-sm text-tbt-mute">No existing talk has a similar title.</p> : (
          <ul className="mt-2 space-y-1 text-sm">
            {p.closest.map(t => <li key={t.id}><Link className="underline" to={`/toolbox-talks/studio/${t.id}`}>TBT-{t.number} · {t.title}</Link></li>)}
          </ul>
        )}
      </div>

      <div className={block}>
        <h3 className="font-tbt-heading text-xl font-bold">Translate · DeepL</h3>
        <p className="mt-1 text-sm text-tbt-mute">Polish, Ukrainian and Romanian. Translations can be read and signed as soon as they are saved. The English version stays unchanged.</p>
        <DeepLTranslateButton
          className="mt-2"
          variant="primary"
          versionId={p.versionId}
          beforeTranslate={p.enabled ? p.saveFirst : undefined}
          disabled={!p.canTranslate || !!busy}
          onTranslated={p.onTranslated}
        />
      </div>

      <div className="space-y-2">
        <Textarea aria-label="Ask Claude" disabled={!p.enabled || !!busy} placeholder="Ask Claude to change something…" value={ask} onChange={e => setAsk(e.target.value)} />
        <TbtButton variant="claude" disabled={!p.enabled || !!busy || ask.trim().length < 3}
          onClick={() => run<Edit>("Thinking", "ask", { text: ask.trim() }, r => { suggest(r); setAsk(""); })}>Ask</TbtButton>
      </div>
      <p className="text-sm text-tbt-mute">Claude drafts and suggests. Nothing is published until a named person approves it.</p>
    </aside>
  );
}
