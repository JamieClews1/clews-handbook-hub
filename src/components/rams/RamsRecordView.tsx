import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { ChoicePill, StatusChip } from "@/components/customer-portal/PortalStates";
import { RamsStatusChip, RefChip, RiskChip, RiskKey } from "@/components/rams/RamsUi";
import { ramsKeys, useRamsPeople, useRamsSignatures } from "@/hooks/useRamsData";
import { supabase } from "@/integrations/supabase/client";
import { londonToday } from "@/lib/coshh";
import { manageHref } from "@/lib/hs-manage-view";
import { sanitizeHtml } from "@/lib/sanitize-html";
import {
  GROUP_LABEL, blockedReason, canSign, cleanRef, formatDay, formatDayTime, groupsLabel, nextReviewFrom, peopleInScope, primaryGroup, ramsGroups, ramsStatus,
} from "@/lib/rams";

export interface RecordRams {
  id: string; reference_code: string; title: string; applicable_to: string[]; user_types: string[]; assigned_users?: string[] | null;
  notice_to_drivers: string | null; created_date: string; review_date: string; is_mandatory: boolean;
  content_review_note?: string | null;
  status: string; version: number; archived_at: string | null; review_period_months: number; last_reviewed_at: string | null;
}
export interface RecordHazard {
  id: string; activity: string; potentialHazard: string; whoAtRisk: string; controlMeasures: string; notes: string;
  initial_likelihood: number; initial_severity: number; residual_likelihood: number; residual_severity: number;
}

interface Props {
  rams: RecordRams;
  title: string;
  notice: string;
  hazards: RecordHazard[];
  language: string;
  languages: { code: string; label: string }[];
  onLanguage: (code: string) => void;
  onDownload: () => void;
  downloading: boolean;
  selfSignBlocked?: string | null;
  mySignedAt: string | null;
  onSign: () => void;
  isAdmin: boolean;
  canManage: boolean;
  onChanged: () => void;
}

type Tab = "assessment" | "signoff" | "history";

export function RamsRecordView(p: Props) {
  const { rams } = p;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const tab: Tab = (["signoff", "history"].includes(params.get("tab") ?? "") ? params.get("tab") : "assessment") as Tab;
  const setTab = (t: Tab) => setParams(prev => { const n = new URLSearchParams(prev); if (t === "assessment") n.delete("tab"); else n.set("tab", t); return n; }, { replace: true });
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmEdit, setConfirmEdit] = useState(false);
  const today = londonToday();
  const status = ramsStatus(rams, today);
  const blocked = blockedReason(rams, status);
  const ref = cleanRef(rams.reference_code);

  const sigs = useRamsSignatures(p.canManage ? "all" : "own", p.canManage);
  const people = useRamsPeople(p.canManage);
  const history = useQuery({
    queryKey: ramsKeys.history(rams.id),
    queryFn: async () => {
      const { data, error } = await supabase.from("rams_history").select("id, event, version, note, actor_name, created_at").eq("rams_id", rams.id).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const scope = useMemo(() => peopleInScope(rams, people.data ?? []), [rams, people.data]);
  const sigFor = (uid: string) => (sigs.data ?? []).filter(s => s.rams_id === rams.id && s.user_id === uid).sort((a, b) => b.version - a.version);
  const signedNow = scope.filter(x => sigFor(x.id).some(s => s.version === rams.version));
  const grouped = useMemo(() => {
    const g = new Map<string, typeof scope>();
    scope.forEach(x => { const k = primaryGroup(rams, x); g.set(k, [...(g.get(k) ?? []), x]); });
    return [...g.entries()];
  }, [scope, rams]);

  const refreshAll = async () => { await qc.invalidateQueries({ queryKey: ["rams"] }); p.onChanged(); };
  const run = async (key: string, fn: () => PromiseLike<{ error: { message: string } | null }>, done: string) => {
    setBusy(key);
    const { error } = await fn();
    setBusy(null);
    if (error) { toast({ title: "That didn't work", description: error.message, variant: "destructive" }); return false; }
    toast({ title: done });
    await refreshAll();
    return true;
  };
  const markReviewed = () => run("review", () => supabase.rpc("rams_mark_reviewed", { p_ids: [rams.id] }), `${ref} marked as reviewed`);
  const startNewVersion = async () => {
    const ok = await run("edit", () => supabase.rpc("rams_start_new_version", { p_id: rams.id }), `Version ${rams.version + 1} started as a draft`);
    if (ok) navigate(manageHref("/rams", { editId: rams.id }));
  };
  useEffect(() => {
    if (params.get("edit") === "1" && p.isAdmin) {
      if (rams.status === "draft") navigate(manageHref("/rams", { editId: rams.id }));
      else setConfirmEdit(true);
    }
  }, [params, p.isAdmin, rams.status, rams.id]);
  const openEditor = () => (rams.status === "draft" ? navigate(manageHref("/rams", { editId: rams.id })) : setConfirmEdit(true));
  const publish = () => run("publish", () => supabase.rpc("rams_publish", { p_id: rams.id }), `${ref} published`);
  const archive = async (archived: boolean) => {
    const { error } = await supabase.rpc("rams_set_archived", { p_id: rams.id, p_archived: archived });
    if (error) { toast({ title: "That didn't work", description: error.message, variant: "destructive" }); return; }
    await refreshAll();
    if (archived) toast({ title: `${ref} archived`, description: "It's kept with its signatures for the audit trail.", action: <ToastAction altText="Undo archive" onClick={() => void archive(false)}>Undo</ToastAction> });
  };

  const meta = [`Applies to ${groupsLabel(rams)}`, `Version ${rams.version}`, `Created ${formatDay(rams.created_date)}`, rams.status === "draft" ? "Not published" : `Review ${status === "overdue" ? "was due" : "due"} ${formatDay(rams.review_date)}`];

  return (
    <main className="container mx-auto max-w-screen-2xl px-4 pb-24 pt-6">
      <nav className="text-sm text-muted-foreground" aria-label="Breadcrumb"><Link to="/rams" className="hover:underline">RAMS</Link> › {ref}</nav>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><RefChip code={rams.reference_code} /><RamsStatusChip status={status} /></div>
          <h1 className="mt-2 text-[28px] font-bold leading-9">{p.title.trim()}</h1>
          <p className="mt-1 text-muted-foreground">{meta.join(" · ")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {p.languages.length > 1 && (
            <Select value={p.language} onValueChange={p.onLanguage}>
              <SelectTrigger className="w-36" aria-label="Language"><SelectValue /></SelectTrigger>
              <SelectContent>{p.languages.map(l => <SelectItem key={l.code} value={l.code}>{l.label}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <Button variant="outline" onClick={p.onDownload} disabled={p.downloading}>{p.downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Download PDF</Button>
          {(p.isAdmin || p.canManage) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="More actions"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {p.isAdmin && !rams.archived_at && <DropdownMenuItem onSelect={openEditor}>Edit</DropdownMenuItem>}
                {p.canManage && <DropdownMenuItem onSelect={() => void archive(!rams.archived_at)}>{rams.archived_at ? "Restore" : "Archive"}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {rams.content_review_note && <div role="alert" className="mt-4 rounded-[10px] border border-destructive/20 bg-destructive-subtle p-4"><p className="font-semibold text-destructive">Content needs correction</p><p className="mt-1 text-sm">{rams.content_review_note}</p></div>}
      {p.selfSignBlocked && <p className="mt-3 text-sm text-muted-foreground">{p.selfSignBlocked}</p>}
      {/* One primary action per role */}
      {status === "overdue" ? (
        <section className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-destructive/20 bg-destructive-subtle p-4">
          <div>
            <p className="font-semibold text-destructive">Review overdue since {formatDay(rams.review_date)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{p.canManage
              ? `Staff can't sign this RAMS until it is reviewed. If nothing has changed, mark it as reviewed; it then stays in date until ${formatDay(nextReviewFrom(today, rams.review_period_months))}.`
              : blocked}</p>
          </div>
          {p.canManage && <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void markReviewed()} disabled={!!busy || !!rams.content_review_note}>{busy === "review" && <Loader2 className="h-4 w-4 animate-spin" />}Mark as reviewed</Button>
            {p.isAdmin && <Button onClick={() => setConfirmEdit(true)} disabled={!!busy}>Review and edit</Button>}
          </div>}
        </section>
      ) : status === "draft" ? (
        <section className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-border bg-muted p-4">
          <div>
            <p className="font-semibold">Draft · version {rams.version}</p>
            <p className="mt-1 text-sm text-muted-foreground">{p.canManage ? "Nobody can sign until it's published. Publishing asks everyone it applies to to sign this version." : blocked}</p>
          </div>
          {p.canManage && <div className="flex flex-wrap gap-2">
            {p.isAdmin && <Button variant="outline" onClick={openEditor}>Edit draft</Button>}
            <Button onClick={() => void publish()} disabled={!!busy || !!rams.content_review_note}>{busy === "publish" && <Loader2 className="h-4 w-4 animate-spin" />}Publish</Button>
          </div>}
        </section>
      ) : status === "archived" ? (
        <section className="mt-5 rounded-[10px] border border-border bg-muted p-4"><p className="font-semibold">Archived</p><p className="mt-1 text-sm text-muted-foreground">{blocked} Its signatures are kept for the audit trail.</p></section>
      ) : (
        <section className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-border bg-card p-4">
          <div>
            {status === "due" && <p className="font-semibold text-warning-text">Review due by {formatDay(rams.review_date)}</p>}
            <p className={status === "due" ? "mt-1 text-sm text-muted-foreground" : "text-muted-foreground"}>
              {p.mySignedAt ? `You signed version ${rams.version} on ${formatDay(p.mySignedAt)}.` : "Read the assessment below, then sign to confirm you understand the controls."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {p.canManage && status === "due" && <Button variant="outline" onClick={() => void markReviewed()} disabled={!!busy}>Mark as reviewed</Button>}
            {p.canManage
              ? <>{!p.mySignedAt && <Button variant="outline" onClick={p.onSign} disabled={!!p.selfSignBlocked}>Sign</Button>}<Button asChild><Link to={`/mass-sign-off?type=rams&id=${rams.id}`}>Start sign-off</Link></Button></>
              : !p.mySignedAt && <Button onClick={p.onSign} disabled={!canSign(status) || !!p.selfSignBlocked}>Sign {ref}</Button>}
          </div>
        </section>
      )}

      <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="RAMS sections">
        <ChoicePill role="tab" selected={tab === "assessment"} onClick={() => setTab("assessment")} className="min-h-9 py-1.5">Assessment · {p.hazards.length} hazards</ChoicePill>
        {p.canManage && <ChoicePill role="tab" selected={tab === "signoff"} onClick={() => setTab("signoff")} className="min-h-9 py-1.5">Sign-off · {people.data ? `${signedNow.length} of ${scope.length}` : "…"}</ChoicePill>}
        <ChoicePill role="tab" selected={tab === "history"} onClick={() => setTab("history")} className="min-h-9 py-1.5">History</ChoicePill>
      </div>

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {tab === "assessment" && <>
            <section className="rounded-[10px] border border-border bg-card p-4">
              <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Who it applies to</p>
              <p className="mt-1">{rams.applicable_to.filter(Boolean).join(" · ") || groupsLabel(rams)}</p>
              {rams.is_mandatory && <p className="mt-1 text-sm text-muted-foreground">Required for {ramsGroups(rams).map(g => GROUP_LABEL[g]).join(", ") || "everyone it applies to"}</p>}
              {p.notice && <><p className="mt-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Notice to drivers</p><p className="mt-1 whitespace-pre-line">{p.notice}</p></>}
            </section>
            {p.hazards.map((h, i) => (
              <article key={h.id} className="rounded-[10px] border border-border bg-card p-4">
                <h2 className="text-lg font-semibold"><span className="mr-2 tabular-nums text-muted-foreground">{i + 1}</span>{h.activity}</h2>
                <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
                  <div><p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Hazard</p><p className="mt-1">{h.potentialHazard}</p></div>
                  <div><p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Who is at risk</p><p className="mt-1">{h.whoAtRisk}</p></div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Before controls</span><RiskChip likelihood={h.initial_likelihood} severity={h.initial_severity} />
                  <span aria-hidden className="text-muted-foreground">→</span>
                  <span className="text-muted-foreground">After</span><RiskChip likelihood={h.residual_likelihood} severity={h.residual_severity} />
                </div>
                <p className="mt-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Controls</p>
                <div className="rich-content mt-1" dangerouslySetInnerHTML={{ __html: sanitizeHtml(h.controlMeasures) }} />
                {h.notes && <><p className="mt-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Further notes</p><div className="rich-content mt-1 text-muted-foreground" dangerouslySetInnerHTML={{ __html: sanitizeHtml(h.notes) }} /></>}
              </article>
            ))}
            {p.hazards.length === 0 && <p className="rounded-[10px] border border-border bg-card p-6 text-muted-foreground">No hazards have been added yet.</p>}
          </>}

          {tab === "signoff" && p.canManage && (
            <section className="rounded-[10px] border border-border bg-card">
              {!people.data || !sigs.data ? <p className="p-4 text-muted-foreground">Loading sign-off…</p> : scope.length === 0 ? <p className="p-4 text-muted-foreground">Nobody is in scope for this RAMS.</p> : grouped.map(([g, list]) => (
                <div key={g} className="border-b border-border last:border-0">
                  <p className="bg-muted/50 px-4 py-2 text-sm font-semibold text-muted-foreground">{g === "assigned" ? "Named people" : GROUP_LABEL[g as keyof typeof GROUP_LABEL]} · {list.filter(x => sigFor(x.id).some(s => s.version === rams.version)).length} of {list.length} signed</p>
                  <ul className="divide-y divide-border">
                    {list.map(x => {
                      const all = sigFor(x.id);
                      const current = all.find(s => s.version === rams.version);
                      const older = !current ? all[0] : undefined;
                      return (
                        <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                          <span>{x.full_name ?? "Unnamed"}</span>
                          {current ? <StatusChip className="py-0.5 text-sm">Signed {formatDay(current.signed_at)} · v{current.version}</StatusChip>
                            : older ? <StatusChip tone="warning" className="py-0.5 text-sm">Signed v{older.version} only · to sign v{rams.version}</StatusChip>
                            : <StatusChip tone="neutral" className="py-0.5 text-sm">To sign</StatusChip>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </section>
          )}

          {tab === "history" && (
            <section className="rounded-[10px] border border-border bg-card">
              {history.isLoading ? <p className="p-4 text-muted-foreground">Loading history…</p> : (history.data ?? []).length === 0
                ? <p className="p-4 text-muted-foreground">Nothing recorded yet. Reviews, new versions, publishing and archiving appear here from now on.</p>
                : <ul className="divide-y divide-border">{history.data!.map(h => (
                  <li key={h.id} className="px-4 py-3">
                    <p className="font-semibold">{({ created: "Created", reviewed: "Reviewed", new_version: "New version started", published: "Published", archived: "Archived", restored: "Restored" } as Record<string, string>)[h.event] ?? h.event} · v{h.version}</p>
                    <p className="text-sm text-muted-foreground">{h.note}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{h.actor_name ?? "System"} · {formatDayTime(h.created_at)}</p>
                  </li>
                ))}</ul>}
            </section>
          )}
        </div>

        <aside className="space-y-4">
          <section className="rounded-[10px] border border-border bg-card p-4">
            <div className="flex items-baseline justify-between"><h2 className="font-semibold">Sign-off</h2>{p.canManage && people.data && <span className="tabular-nums text-muted-foreground">{signedNow.length} of {scope.length}</span>}</div>
            {p.canManage ? (
              people.data && sigs.data ? <>
                <ul className="mt-3 space-y-2">
                  {scope.slice(0, 6).map(x => { const s = sigFor(x.id).find(v => v.version === rams.version); return (
                    <li key={x.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{x.full_name}</span>{s ? <StatusChip className="py-0 text-sm">Signed</StatusChip> : <StatusChip tone="neutral" className="py-0 text-sm">To sign</StatusChip>}</li>
                  ); })}
                </ul>
                {scope.length > 6 && <Button variant="link" className="mt-1 h-auto px-0" onClick={() => setTab("signoff")}>Show all {scope.length}</Button>}
                <p className="mt-3 text-sm text-muted-foreground">{canSign(status) ? "Each person signs this version once." : "Signing opens again once this RAMS is reviewed or published."} Signatures on older versions stay in History.</p>
              </> : <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{p.mySignedAt ? `You signed version ${rams.version} on ${formatDay(p.mySignedAt)}.` : canSign(status) ? "You haven't signed this version yet." : blocked}</p>
            )}
          </section>
          <section className="rounded-[10px] border border-border bg-card p-4"><h2 className="font-semibold">Risk key</h2><div className="mt-2"><RiskKey /></div></section>
        </aside>
      </div>

      <AlertDialog open={confirmEdit} onOpenChange={setConfirmEdit}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start version {rams.version + 1} of {ref}?</AlertDialogTitle>
            <AlertDialogDescription>Your changes go into a new draft. Nobody can sign until you publish it, and then everyone it applies to is asked to sign again. Signatures on version {rams.version} are kept.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void startNewVersion()}>Start new version</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
