import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertTriangle, CheckCircle, Upload } from "lucide-react";
import {
  BANK_CATEGORIES, BANK_SEASONS, EXPECTED_SECTIONS, audienceText, parseBankJson, parseTalkMarkdown, type ParsedBankTalk,
} from "@/lib/toolbox-talk-bank";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { BANK_KEY } from "@/hooks/useToolboxTalkBank";
import { AudiencePicker, TALK_PROSE } from "./bank-ui";

const PLACEHOLDER = `---
title: Early Morning Starts in the Dark – Drivers
category: Weather & Seasonal
audience: Drivers
duration: 15
season: Winter
mandatory: true
summary: One or two lines
---
## Why we are talking about this
...
## Key points
...
## Discussion questions
...
## Actions / what we expect
...`;

const MAX_FILE_BYTES = 1_000_000;
const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z]/g, "") === b.toLowerCase().replace(/[^a-z]/g, "");

const draftErrors = (t: ParsedBankTalk): string[] => [
  ...(t.title.trim() ? [] : ["Title is missing"]),
  ...(t.suggested_audience.length ? [] : ["Audience is missing"]),
  ...(t.body.replace(/<[^>]+>/g, "").trim() ? [] : ["The talk has no wording"]),
];

interface UploadRow { file: string; talk: ParsedBankTalk; problem?: string }

export const ImportBankTalksDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("paste");
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<ParsedBankTalk | null>(null);
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [saving, setSaving] = useState(false);

  const parsed = useMemo(() => (text.trim() ? parseTalkMarkdown(text) : null), [text]);
  // A fresh paste replaces the picked-up details; fixes made on the right are kept until then.
  useEffect(() => { setDraft(parsed); }, [parsed]);
  useEffect(() => { if (!open) { setText(""); setRows([]); setTab("paste"); } }, [open]);

  const errors = draft ? draftErrors(draft) : [];
  const set = (patch: Partial<ParsedBankTalk>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const insert = async (talks: ParsedBankTalk[]) => {
    setSaving(true);
    const { error } = await supabase.from("toolbox_talk_templates").insert(talks.map((t) => ({
      title: t.title.trim().slice(0, 200),
      summary: t.summary.trim().slice(0, 400),
      body: sanitizeHtml(t.body),
      category: t.category,
      suggested_audience: t.suggested_audience,
      duration_minutes: t.duration_minutes,
      season: t.season,
      default_mandatory: t.default_mandatory,
      source: "Claude",
      source_ref: t.source_ref.slice(0, 300) || null,
      status: "ready",
      created_by: user?.id ?? null,
    })));
    setSaving(false);
    if (error) { toast({ title: "Couldn't save to the bank", description: error.message, variant: "destructive" }); return false; }
    await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    toast({
      title: talks.length === 1 ? "Saved to the bank" : `${talks.length} talks saved to the bank`,
      description: "Stored as Ready. Nothing is live until you publish it.",
    });
    return true;
  };

  const readFiles = async (files: FileList | null) => {
    const next: UploadRow[] = [];
    for (const file of Array.from(files ?? [])) {
      const blank = parseTalkMarkdown("");
      if (file.size > MAX_FILE_BYTES) { next.push({ file: file.name, talk: blank, problem: "File is too large (over 1 MB)" }); continue; }
      const content = await file.text();
      if (/\.json$/i.test(file.name)) {
        try {
          parseBankJson(content).forEach((talk, i) => next.push({ file: `${file.name} #${i + 1}`, talk }));
        } catch (e) {
          next.push({ file: file.name, talk: blank, problem: e instanceof Error ? e.message : "Couldn't read this file" });
        }
      } else {
        next.push({ file: file.name, talk: parseTalkMarkdown(content) });
      }
    }
    setRows(next);
  };

  const rowErrors = (r: UploadRow) => (r.problem ? [r.problem] : r.talk.errors);
  const validRows = rows.filter((r) => rowErrors(r).length === 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col gap-0 p-0 sm:h-auto sm:max-h-[92vh] sm:max-w-6xl">
        <DialogHeader className="border-b p-5">
          <DialogTitle>Import from Claude</DialogTitle>
          <DialogDescription>Paste a talk Claude has written, or upload files. Talks are saved to the bank as Ready, not live.</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
          <div className="px-5 pt-4">
            <TabsList>
              <TabsTrigger value="paste">Paste</TabsTrigger>
              <TabsTrigger value="upload">Upload files</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="paste" className="mt-0 min-h-0 flex-1 overflow-y-auto p-5">
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <Label htmlFor="bank-paste">Talk from Claude</Label>
                <Textarea
                  id="bank-paste" value={text} onChange={(e) => setText(e.target.value)} placeholder={PLACEHOLDER}
                  maxLength={60000} className="mt-1 min-h-[420px] font-mono text-sm"
                />
              </div>
              <div className="rounded-lg border bg-muted/30 p-4">
                <h3 className="font-semibold">What the portal picked up</h3>
                {!draft ? (
                  <p className="mt-2 text-sm text-muted-foreground">Paste a talk on the left to see its details here. You can correct anything before saving.</p>
                ) : (
                  <div className="mt-3 space-y-3">
                    <div>
                      <Label htmlFor="imp-title">Title</Label>
                      <Input id="imp-title" value={draft.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} />
                    </div>
                    <div>
                      <Label htmlFor="imp-summary">Summary</Label>
                      <Textarea id="imp-summary" rows={2} maxLength={400} value={draft.summary} onChange={(e) => set({ summary: e.target.value })} />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <Label>Category</Label>
                        <Select value={draft.category} onValueChange={(v) => set({ category: v })}>
                          <SelectTrigger aria-label="Category"><SelectValue /></SelectTrigger>
                          <SelectContent>{BANK_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>Season</Label>
                        <Select value={draft.season} onValueChange={(v) => set({ season: v })}>
                          <SelectTrigger aria-label="Season"><SelectValue /></SelectTrigger>
                          <SelectContent>{BANK_SEASONS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor="imp-duration">Minutes</Label>
                        <Input
                          id="imp-duration" type="number" min={1} max={240} value={draft.duration_minutes ?? ""}
                          onChange={(e) => { const n = parseInt(e.target.value, 10); set({ duration_minutes: Number.isFinite(n) && n > 0 ? Math.min(n, 240) : null }); }}
                        />
                      </div>
                    </div>
                    <div>
                      <Label>Audience</Label>
                      <div className="mt-1"><AudiencePicker value={draft.suggested_audience} onChange={(v) => set({ suggested_audience: v })} /></div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch id="imp-mandatory" checked={draft.default_mandatory} onCheckedChange={(v) => set({ default_mandatory: v })} />
                      <Label htmlFor="imp-mandatory">Mandatory by default</Label>
                    </div>
                    <div>
                      <p className="text-sm font-medium">Sections found</p>
                      <ul className="mt-1 space-y-1 text-sm">
                        {EXPECTED_SECTIONS.map((s) => {
                          const found = draft.sections.some((f) => same(f, s));
                          return (
                            <li key={s} className={`flex items-center gap-2 ${found ? "" : "text-muted-foreground"}`}>
                              {found ? <CheckCircle className="h-4 w-4 text-success" /> : <AlertTriangle className="h-4 w-4 text-warning-text" />}
                              {s}{found ? "" : " – not found"}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                    {[...errors.map((e) => ({ e, bad: true })), ...draft.warnings.filter((w) => !w.startsWith("Usual sections")).map((e) => ({ e, bad: false }))].map(({ e, bad }) => (
                      <p key={e} className={`flex items-start gap-2 text-sm ${bad ? "text-destructive" : "text-muted-foreground"}`}>
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{e}
                      </p>
                    ))}
                    <details className="rounded-md border bg-background p-3">
                      <summary className="cursor-pointer text-sm font-medium">Preview the talk</summary>
                      <div className={`mt-2 ${TALK_PROSE}`} dangerouslySetInnerHTML={{ __html: sanitizeHtml(draft.body) }} />
                    </details>
                  </div>
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="upload" className="mt-0 min-h-0 flex-1 overflow-y-auto p-5">
            <Label htmlFor="bank-files" className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center hover:bg-muted/40">
              <Upload className="h-6 w-6 text-muted-foreground" />
              <span className="font-medium">Choose .md files, or one .json list of talks</span>
              <span className="text-sm text-muted-foreground">Each file uses the same layout as the Paste tab.</span>
            </Label>
            <input id="bank-files" type="file" multiple accept=".md,.markdown,.txt,.json" className="sr-only" onChange={(e) => { void readFiles(e.target.files); e.target.value = ""; }} />
            {rows.length > 0 && (
              <div className="mt-4 overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>File</TableHead><TableHead>Title</TableHead><TableHead>Audience</TableHead>
                      <TableHead>Category</TableHead><TableHead>Season</TableHead><TableHead>Check</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r, i) => {
                      const errs = rowErrors(r);
                      return (
                        <TableRow key={`${r.file}-${i}`}>
                          <TableCell className="text-sm text-muted-foreground">{r.file}</TableCell>
                          <TableCell className="font-medium">{r.talk.title || "—"}</TableCell>
                          <TableCell>{audienceText(r.talk.suggested_audience) || "—"}</TableCell>
                          <TableCell>{r.problem ? "—" : r.talk.category}</TableCell>
                          <TableCell>{r.problem ? "—" : r.talk.season}</TableCell>
                          <TableCell>
                            {errs.length === 0
                              ? <Badge variant="outline" className="border-success/30 bg-success/10 text-success">Ready to import</Badge>
                              : <span className="text-sm text-destructive">{errs.join("; ")}</span>}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>
        </Tabs>
        <DialogFooter className="border-t p-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          {tab === "paste" ? (
            <Button disabled={saving || !draft || errors.length > 0} onClick={async () => { if (draft && await insert([draft])) onOpenChange(false); }}>
              {saving ? "Saving…" : "Save to bank"}
            </Button>
          ) : (
            <Button disabled={saving || validRows.length === 0} onClick={async () => { if (await insert(validRows.map((r) => r.talk))) onOpenChange(false); }}>
              {saving ? "Importing…" : `Import ${validRows.length} talk${validRows.length === 1 ? "" : "s"}`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
