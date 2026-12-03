import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtInput, TbtSelect, TbtTextarea } from "@/components/tbt/TbtField";
import { tbtClaude } from "@/lib/tbt/claude";
import { FORMAT_LABEL, IDEA_AUDIENCE_LABEL } from "@/lib/tbt/data";

export interface WritePrefill { ideaId?: string; topic?: string; audience?: string; format?: string; notes?: string }

/** Ask Claude for a first draft. The result is always a draft in the Talk creator for a person to check. */
export function WriteWithClaudeDialog({ open, onOpenChange, prefill }: { open: boolean; onOpenChange: (open: boolean) => void; prefill?: WritePrefill }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [topic, setTopic] = useState("");
  const [audience, setAudience] = useState("drivers");
  const [format, setFormat] = useState("shared");
  const [notes, setNotes] = useState("");
  const [event, setEvent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    setTopic(prefill?.topic ?? ""); setAudience(prefill?.audience ?? "drivers"); setFormat(prefill?.format ?? "shared");
    setNotes(prefill?.notes ?? ""); setEvent(""); setError("");
  }, [open, prefill]);

  const write = async () => {
    setBusy(true); setError("");
    try {
      const result = event.trim().length >= 20
        ? await tbtClaude<{ talk_id: string }>("write_from_event", { event_text: event.trim(), audience })
        : await tbtClaude<{ talk_id: string }>("write_from_idea", { idea_id: prefill?.ideaId, topic: prefill?.ideaId ? undefined : topic.trim(), audience, format, notes: notes.trim() || undefined });
      for (const key of ["tbt-dashboard", "tbt-ideas", "tbt-studio-list"]) queryClient.invalidateQueries({ queryKey: [key] });
      onOpenChange(false);
      navigate(`/toolbox-talks/studio/${result.talk_id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Claude could not write the talk.");
    } finally {
      setBusy(false);
    }
  };
  const canWrite = !!prefill?.ideaId || topic.trim().length >= 3 || event.trim().length >= 20;
  return (
    <Dialog open={open} onOpenChange={next => !busy && onOpenChange(next)}>
      <DialogContent className="tbt-module max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-tbt-heading text-2xl text-tbt-claude"><Sparkles className="size-5" />Write a talk with Claude</DialogTitle>
          <DialogDescription>Claude writes a first draft in the house sections. It opens in the Talk creator as a draft; nothing is published until a named person approves it.</DialogDescription>
        </DialogHeader>
        <TbtInput label="Topic" value={topic} disabled={!!prefill?.ideaId} placeholder="e.g. Reversing near pedestrians" onChange={e => setTopic(e.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TbtSelect label="Who it is for" value={audience} onChange={setAudience} options={Object.entries(IDEA_AUDIENCE_LABEL).map(([value, label]) => ({ value, label }))} />
          <TbtSelect label="Format" value={format} onChange={setFormat} options={Object.entries(FORMAT_LABEL).map(([value, label]) => ({ value, label }))} />
        </div>
        <TbtTextarea label="Anything Claude should cover (optional)" rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
        {!prefill?.ideaId && (
          <TbtTextarea
            label="Or base it on something that happened (optional)" rows={3} value={event} onChange={e => setEvent(e.target.value)}
            placeholder="Describe the incident or near miss. Names, phone numbers, emails and registrations are removed before it is sent."
          />
        )}
        {error && <p role="alert" className="rounded-lg bg-tbt-bad-bg p-3 text-[15px] text-tbt-bad">{error}</p>}
        <TbtButton variant="claude" disabled={busy || !canWrite} onClick={write}>
          <Sparkles />{busy ? "Writing… this can take up to two minutes" : "Write draft"}
        </TbtButton>
      </DialogContent>
    </Dialog>
  );
}
