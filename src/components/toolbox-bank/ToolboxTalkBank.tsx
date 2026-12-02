import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Info, Library, Plus, Search, Sparkles } from "lucide-react";
import {
  BANK_AUDIENCES, BANK_CATEGORIES, BANK_SEASONS, filterBank, seasonFor, sortBank, suggestedTalks, usageLabel,
  type BankSort, type BankTalk,
} from "@/lib/toolbox-talk-bank";
import { AUDIENCE_LABELS } from "@/lib/toolbox-talk-list";
import { londonCalendarKey } from "@/lib/ui-calendar";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { BANK_KEY, useBankStaff, useBankTalks, useBankUses } from "@/hooks/useToolboxTalkBank";
import { BankTalkCard } from "./BankTalkCard";
import { BankTalkFormDialog } from "./BankTalkFormDialog";
import { ImportBankTalksDialog } from "./ImportBankTalksDialog";
import { UseBankTalkDialog } from "./UseBankTalkDialog";
import { AudienceChips, TALK_PROSE } from "./bank-ui";
import { useWebMCP } from "use-webmcp-tool";
import { runWebMCPTool } from "@/lib/webmcp-telemetry";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ANY = "any";

interface FilterSelectProps { label: string; value: string; onChange: (v: string) => void; any: string; options: { value: string; label: string }[]; width?: string }
const FilterSelect = ({ label, value, onChange, any, options, width = "w-[170px]" }: FilterSelectProps) => (
  <Select value={value || ANY} onValueChange={(v) => onChange(v === ANY ? "" : v)}>
    <SelectTrigger className={width} aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent>
      <SelectItem value={ANY}>{any}</SelectItem>
      {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
    </SelectContent>
  </Select>
);

/** The bank: pre-written talks, visible to managers only. Nothing here is live. */
export const ToolboxTalkBank = ({ onPublished }: { onPublished: () => void }) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { data: talks = [], isLoading, error } = useBankTalks(true);
  const { data: uses = [] } = useBankUses(true);
  const { data: staff = [] } = useBankStaff(true);
  const [preview, setPreview] = useState<BankTalk | null>(null);
  const [using, setUsing] = useState<BankTalk | null>(null);
  const [editing, setEditing] = useState<BankTalk | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);

  const today = londonCalendarKey();
  const get = (k: string) => params.get(k) ?? "";
  const setParam = (k: string, v: string) =>
    setParams((prev) => { const p = new URLSearchParams(prev); if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });

  const filters = {
    q: get("q"), category: get("cat"), audience: get("aud"), season: get("season"),
    duration: get("dur"), usage: get("usage"), showArchived: get("archived") === "1",
  };
  const sort = (get("sort") || "recent") as BankSort;
  const filtering = !!(filters.q || filters.category || filters.audience || filters.season || filters.duration || filters.usage);
  const visible = sortBank(filterBank(talks, filters, today), sort);
  const suggested = filtering ? [] : suggestedTalks(talks, today);

  // Browser assistants can read and search the bank shown here; adding and publishing stay with the buttons.
  useWebMCP({
    name: "list_banked_talks",
    description: "List the banked Toolbox Talks currently shown on the Bank tab, respecting the active search and filters.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: () => runWebMCPTool("list_banked_talks", () => {
      if (error) throw new Error("The bank couldn't be loaded.");
      if (isLoading) return "The bank is still loading.";
      return visible.length === 0
        ? "No banked talks shown."
        : visible.map((t) => `${t.id}: ${t.title} [${t.status}] · ${t.category} · ${usageLabel(t)}`).join("\n");
    }),
  });
  useWebMCP({
    name: "search_banked_talks",
    description: "Set the search box on the Bank tab to show banked talks matching the given words; an empty string clears the search.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Words to search for; empty clears the search." } },
      required: ["query"],
      additionalProperties: false,
    },
    execute: ({ query }: { query: string }) => runWebMCPTool("search_banked_talks", () => {
      if (typeof query !== "string") throw new Error("query must be text.");
      setParam("q", query);
      return query ? "Search updated." : "Search cleared.";
    }),
  });

  const setArchived = async (talk: BankTalk, archived: boolean) => {
    const { error: err } = await supabase.from("toolbox_talk_templates").update({ status: archived ? "archived" : "ready" }).eq("id", talk.id);
    if (err) return toast({ title: "Couldn't update the talk", description: err.message, variant: "destructive" });
    await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    toast({ title: archived ? "Talk archived" : "Talk restored", description: archived ? "Turn on Show archived to see it again." : undefined });
  };

  const card = (talk: BankTalk) => (
    <BankTalkCard
      key={talk.id} talk={talk} uses={uses}
      onPreview={() => setPreview(talk)} onUse={() => setUsing(talk)} onEdit={() => setEditing(talk)}
      onArchive={(a) => setArchived(talk, a)}
    />
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Toolbox Talk Bank</h2>
          <p className="text-sm text-muted-foreground">Pre-written talks ready to deliver. Nothing here is live until you publish it.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setImporting(true)}><Sparkles className="mr-2 h-4 w-4" />Import from Claude</Button>
          <Button onClick={() => setAdding(true)}><Plus className="mr-2 h-4 w-4" />Add to bank</Button>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p>Banked talks aren't live. Nobody is asked to sign and they don't count towards signing progress until you choose <strong>Use this talk</strong> and publish.</p>
      </div>

      {error ? (
        <Card><CardContent className="py-10 text-center text-destructive">The bank couldn't be loaded. Please refresh the page.</CardContent></Card>
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading the bank">
          {Array.from({ length: 6 }, (_, i) => (
            <Card key={i} className="space-y-3 p-4">
              <Skeleton className="h-5 w-32" /><Skeleton className="h-6 w-3/4" /><Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" /><Skeleton className="h-9 w-full" />
            </Card>
          ))}
        </div>
      ) : talks.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Library className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">No talks in the bank yet. Import talks you've written in Claude to get started.</p>
            <Button className="mt-4" onClick={() => setImporting(true)}><Sparkles className="mr-2 h-4 w-4" />Import from Claude</Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {suggested.length > 0 && (
            <section aria-labelledby="bank-suggested">
              <h3 id="bank-suggested" className="mb-1 text-lg font-semibold">Suggested for {MONTHS[Number(today.slice(5, 7)) - 1]}</h3>
              <p className="mb-3 text-sm text-muted-foreground">{seasonFor(today)} talks not delivered in the last 12 months.</p>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{suggested.map(card)}</div>
            </section>
          )}

          <section aria-label="All banked talks" className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Search the bank" placeholder="Search the bank" className="pl-9" value={filters.q} maxLength={100} onChange={(e) => setParam("q", e.target.value)} />
              </div>
              <FilterSelect label="Category" any="All categories" value={filters.category} onChange={(v) => setParam("cat", v)} options={BANK_CATEGORIES.map((c) => ({ value: c, label: c }))} width="w-[190px]" />
              <FilterSelect label="Audience" any="All audiences" value={filters.audience} onChange={(v) => setParam("aud", v)} options={BANK_AUDIENCES.map((a) => ({ value: a, label: AUDIENCE_LABELS[a] }))} />
              <FilterSelect label="Season" any="All seasons" value={filters.season} onChange={(v) => setParam("season", v)} options={BANK_SEASONS.map((s) => ({ value: s, label: s }))} />
              <FilterSelect label="Duration" any="Any length" value={filters.duration} onChange={(v) => setParam("dur", v)} options={[
                { value: "short", label: "Up to 10 min" }, { value: "medium", label: "11–20 min" }, { value: "long", label: "Over 20 min" },
              ]} />
              <FilterSelect label="Usage" any="Any usage" value={filters.usage} onChange={(v) => setParam("usage", v)} width="w-[210px]" options={[
                { value: "never", label: "Never used" }, { value: "used", label: "Used before" }, { value: "recent", label: "Used in last 12 months" },
              ]} />
              <Select value={sort} onValueChange={(v) => setParam("sort", v === "recent" ? "" : v)}>
                <SelectTrigger className="w-[200px]" aria-label="Sort the bank"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="recent">Recently added</SelectItem>
                  <SelectItem value="title">Title A–Z</SelectItem>
                  <SelectItem value="least-used">Least recently used</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center gap-2 pl-1">
                <Switch id="bank-archived" checked={filters.showArchived} onCheckedChange={(v) => setParam("archived", v ? "1" : "")} />
                <Label htmlFor="bank-archived" className="font-normal">Show archived</Label>
              </div>
            </div>

            {visible.length === 0 ? (
              <Card><CardContent className="py-10 text-center text-muted-foreground">No banked talks match these filters.</CardContent></Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{visible.map(card)}</div>
            )}
          </section>
        </>
      )}

      <Sheet open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
          {preview && (
            <>
              <SheetHeader className="border-b p-5 text-left">
                <SheetTitle>{preview.title}</SheetTitle>
                <SheetDescription>{preview.summary || "Banked talk – not live"}</SheetDescription>
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  <Badge variant="secondary">{preview.category}</Badge>
                  {preview.default_mandatory && <Badge variant="destructive">Mandatory by default</Badge>}
                  <AudienceChips types={preview.suggested_audience} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {[preview.duration_minutes != null ? `${preview.duration_minutes} min` : null, preview.season, usageLabel(preview), preview.source_ref ? `Ref: ${preview.source_ref}` : null].filter(Boolean).join(" · ")}
                </p>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto p-5">
                <div className={TALK_PROSE} dangerouslySetInnerHTML={{ __html: sanitizeHtml(preview.body) }} />
              </div>
              <SheetFooter className="border-t p-4">
                <Button variant="outline" onClick={() => setPreview(null)}>Close</Button>
                <Button disabled={preview.status !== "ready"} onClick={() => { setUsing(preview); setPreview(null); }}>Use this talk</Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

      <UseBankTalkDialog talk={using} uses={uses} staff={staff} onOpenChange={(o) => !o && setUsing(null)} onPublished={onPublished} />
      <BankTalkFormDialog open={adding || !!editing} talk={editing} onOpenChange={(o) => { if (!o) { setAdding(false); setEditing(null); } }} />
      <ImportBankTalksDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
};
