import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RichTextEditor } from "@/components/RichTextEditor";
import { BANK_CATEGORIES, BANK_SEASONS, type BankTalk } from "@/lib/toolbox-talk-bank";
import { BANK_KEY } from "@/hooks/useToolboxTalkBank";
import { AudiencePicker } from "./bank-ui";

export type BankTalkDraft = Partial<Pick<BankTalk,
  "title" | "summary" | "body" | "category" | "suggested_audience" | "duration_minutes" | "season" |
  "default_mandatory" | "source" | "source_ref" | "status" | "times_used" | "last_used_at">>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Banked talk being edited; leave out to add a new one. */
  talk?: BankTalk | null;
  /** Starting values for a new banked talk (e.g. copied from a live talk). */
  initial?: BankTalkDraft | null;
}

export const BankTalkFormDialog = ({ open, onOpenChange, talk, initial }: Props) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<string>("Other");
  const [season, setSeason] = useState<string>("All year");
  const [audience, setAudience] = useState<string[]>([]);
  const [duration, setDuration] = useState("");
  const [mandatory, setMandatory] = useState(false);
  const [ready, setReady] = useState(true);
  const [sourceRef, setSourceRef] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const src: BankTalkDraft = talk ?? initial ?? {};
    setTitle(src.title ?? "");
    setSummary(src.summary ?? "");
    setBody(src.body ?? "");
    setCategory(src.category ?? "Other");
    setSeason(src.season ?? "All year");
    setAudience(src.suggested_audience ?? []);
    setDuration(src.duration_minutes != null ? String(src.duration_minutes) : "");
    setMandatory(src.default_mandatory ?? false);
    setReady((src.status ?? "ready") !== "draft");
    setSourceRef(src.source_ref ?? "");
  }, [open, talk, initial]);

  const save = async () => {
    if (!title.trim()) return toast({ title: "Add a title", variant: "destructive" });
    if (audience.length === 0) return toast({ title: "Choose who the talk is for", variant: "destructive" });
    if (!body.replace(/<[^>]+>/g, "").trim()) return toast({ title: "Add the talk wording", variant: "destructive" });
    const minutes = parseInt(duration, 10);
    const values = {
      title: title.trim().slice(0, 200),
      summary: summary.trim().slice(0, 400),
      body,
      category,
      season,
      suggested_audience: audience,
      duration_minutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, 240) : null,
      default_mandatory: mandatory,
      source_ref: sourceRef.trim().slice(0, 300) || null,
      // An archived talk stays archived when edited; restore it from its card.
      status: talk?.status === "archived" ? "archived" : ready ? "ready" : "draft",
    };
    setSaving(true);
    const { error } = talk
      ? await supabase.from("toolbox_talk_templates").update(values).eq("id", talk.id)
      : await supabase.from("toolbox_talk_templates").insert({
          ...values,
          source: initial?.source ?? "Written in the portal",
          times_used: initial?.times_used ?? 0,
          last_used_at: initial?.last_used_at ?? null,
          created_by: user?.id ?? null,
        });
    setSaving(false);
    if (error) return toast({ title: "Couldn't save to the bank", description: error.message, variant: "destructive" });
    await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    toast({ title: talk ? "Banked talk updated" : "Saved to the bank", description: "It is not live until you publish it." });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col gap-0 p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-3xl">
        <DialogHeader className="border-b p-5">
          <DialogTitle>{talk ? "Edit banked talk" : "Add to bank"}</DialogTitle>
          <DialogDescription>Changes here never alter a talk that is already live.</DialogDescription>
        </DialogHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div>
            <Label htmlFor="bank-title">Title</Label>
            <Input id="bank-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="bank-summary">Summary (one or two lines)</Label>
            <Textarea id="bank-summary" rows={2} maxLength={400} value={summary} onChange={(e) => setSummary(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label>Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger aria-label="Category"><SelectValue /></SelectTrigger>
                <SelectContent>{BANK_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Season</Label>
              <Select value={season} onValueChange={setSeason}>
                <SelectTrigger aria-label="Season"><SelectValue /></SelectTrigger>
                <SelectContent>{BANK_SEASONS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="bank-duration">Duration (minutes)</Label>
              <Input id="bank-duration" type="number" min={1} max={240} value={duration} onChange={(e) => setDuration(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Suggested audience</Label>
            <div className="mt-2"><AudiencePicker value={audience} onChange={setAudience} /></div>
          </div>
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <div className="flex items-center gap-2">
              <Switch id="bank-mandatory" checked={mandatory} onCheckedChange={setMandatory} />
              <Label htmlFor="bank-mandatory">Mandatory by default</Label>
            </div>
            {talk?.status !== "archived" && (
              <div className="flex items-center gap-2">
                <Switch id="bank-ready" checked={ready} onCheckedChange={setReady} />
                <Label htmlFor="bank-ready">Ready to use</Label>
              </div>
            )}
          </div>
          <div>
            <Label htmlFor="bank-source-ref">Reference (optional, e.g. an incident this talk follows)</Label>
            <Input id="bank-source-ref" value={sourceRef} maxLength={300} onChange={(e) => setSourceRef(e.target.value)} />
          </div>
          <div>
            <Label>Talk wording</Label>
            <RichTextEditor content={body} onChange={setBody} />
          </div>
        </div>
        <DialogFooter className="border-t p-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? "Saving…" : talk ? "Save changes" : "Save to bank"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
