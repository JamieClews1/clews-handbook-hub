import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { PortalError, PortalLoading, StatusChip } from "@/components/customer-portal/PortalStates";
import { useHsAccess } from "@/hooks/useHsAccess";
import { useRamsList } from "@/hooks/useRamsData";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { londonToday } from "@/lib/coshh";
import { cleanRef, formatDay, groupsLabel, nextReviewFrom, ramsStatus, sortByRef } from "@/lib/rams";

type Check = "unchanged" | "changes";
export default function RAMSReviewPage() {
  const access = useHsAccess();
  const list = useRamsList();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [checks, setChecks] = useState<Record<string, Check>>({});
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = londonToday();
  const rows = sortByRef(list.data ?? []).filter(r => !r.archived_at && ["overdue", "due"].includes(ramsStatus(r, today)));
  const selected = rows.filter(r => checks[r.id] === "unchanged");
  const checked = rows.filter(r => checks[r.id]).length;
  const clear = (id: string) => setChecks(prev => { const n = { ...prev }; delete n[id]; return n; });
  const needsChanges = async (id: string) => {
    setBusy(true);
    const { error } = await supabase.rpc("rams_start_new_version", { p_id: id });
    setBusy(false);
    if (error) { toast({ title: "That didn't work", description: error.message, variant: "destructive" }); return; }
    setChecks(prev => ({ ...prev, [id]: "changes" }));
    await qc.invalidateQueries({ queryKey: ["rams"] });
    toast({ title: "New draft version started", description: "Signatures stay with the old version. Edit the draft from its record." });
  };
  const confirm = async () => {
    if (!declared || !selected.length) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("rams_mark_reviewed", { p_ids: selected.map(r => r.id) });
    setBusy(false);
    if (error) { toast({ title: "That didn't work", description: error.message, variant: "destructive" }); return; }
    setChecks({}); setDeclared(false);
    await qc.invalidateQueries({ queryKey: ["rams"] });
    toast({ title: `${data} RAMS marked as reviewed`, description: "Each review is recorded in its History. Staff can now sign." });
  };
  return <div className="brand-v2 min-h-screen"><main className="container mx-auto max-w-screen-2xl px-4 pb-24 pt-6">
    <nav className="mb-5 text-sm text-muted-foreground"><Link to="/rams" className="hover:underline">‹ RAMS</Link></nav>
    <h1 className="text-[28px] font-bold leading-9">Review in bulk</h1>
    <p className="mt-2 max-w-3xl text-muted-foreground">Open each RAMS and check it still matches the work being done. Confirm the ones with no changes below. Anything that needs changes starts a new draft version.</p>
    {access.loading || list.isLoading ? <PortalLoading label="Loading reviews" /> : !access.canManage ? <p className="mt-6">Only managers can review RAMS.</p> : list.error ? <PortalError message={(list.error as Error).message} onRetry={() => void list.refetch()} /> : <>
      <div className="my-5"><p className="text-sm tabular-nums">{checked} of {rows.length} checked</p><progress className="mt-2 h-2 w-full accent-primary" value={checked} max={rows.length || 1} aria-label="Reviews checked" /></div>
      <div className="overflow-hidden rounded-[10px] border border-border bg-card">
        {rows.length ? <ul className="divide-y divide-border">{rows.map(r => <li key={r.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="min-w-0"><p><span className="mr-3 font-semibold">{cleanRef(r.reference_code)}</span>{r.title.trim()}</p><p className="mt-1 text-sm text-muted-foreground">{groupsLabel(r)} · Last changed {formatDay(r.updated_at)} · Review due {formatDay(r.review_date)}</p>{r.content_review_note && <p className="mt-1 text-sm text-destructive">{r.content_review_note}</p>}</div>
          <div className="flex flex-wrap items-center gap-2"><Button variant="link" asChild><Link to={`/rams/${r.id}`} target="_blank">Open</Link></Button>
            {checks[r.id] === "unchanged" ? <><StatusChip>No changes needed</StatusChip><Button variant="link" onClick={() => clear(r.id)}>Undo</Button></> : <>
              <Button variant="outline" disabled={!!r.content_review_note} onClick={() => setChecks(prev => ({ ...prev, [r.id]: "unchanged" }))}>No changes</Button>
              <Button variant="outline" disabled={busy} onClick={() => void needsChanges(r.id)}>Needs changes</Button>
            </>}
          </div>
        </li>)}</ul> : <p className="p-6 text-muted-foreground">No RAMS are due for review. Drafts can be opened from the RAMS list.</p>}
      </div>
      <section className="mt-5 rounded-[10px] border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Confirm review</h2>
        <label className="mt-3 flex items-start gap-3"><Checkbox checked={declared} onCheckedChange={v => setDeclared(v === true)} /><span>I have read each RAMS marked “No changes needed” and it still reflects how the work is done.</span></label>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">Reviewed by {access.fullName ?? "you"} · {formatDay(today)} · {selected.length && selected.every(r => r.review_period_months === selected[0].review_period_months) ? `Next review ${formatDay(nextReviewFrom(today, selected[0].review_period_months))}` : "Each RAMS keeps its own review period"}</p>
          <Button disabled={!declared || !selected.length || busy} onClick={() => void confirm()}>{busy ? "Confirming…" : `Confirm ${selected.length} reviewed`}</Button>
        </div>
      </section>
    </>}
  </main></div>;
}
