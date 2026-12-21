import { useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Download, MoreHorizontal, Search } from "lucide-react";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { ChoicePill, PortalError, PortalLoading } from "@/components/customer-portal/PortalStates";
import { RAMSBuilder } from "@/components/RAMSBuilder";
import { RamsStatusChip, SignedBar } from "@/components/rams/RamsUi";
import { useHsAccess } from "@/hooks/useHsAccess";
import { ramsKeys, useRamsList, useRamsPeople, useRamsSignatures, type RamsRow } from "@/hooks/useRamsData";
import { supabase } from "@/integrations/supabase/client";
import { londonToday } from "@/lib/coshh";
import { manageHref, readManageView } from "@/lib/hs-manage-view";
import {
  GROUP_LABEL, RAMS_GROUPS, RAMS_STATUS_LABEL, cleanRef, coverage, csvCell, filterRams, formatDay, groupsLabel, ramsStatus, sortByRef, type RamsFilter,
} from "@/lib/rams";

const FILTERS: RamsFilter[] = ["all", "attention", ...RAMS_GROUPS];
const isFilter = (v: string | null): v is RamsFilter => !!v && ([...FILTERS, "archived"] as string[]).includes(v);

const RAMSPage = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const { user, loading: accessLoading, isAdmin, canManage } = useHsAccess();
  const list = useRamsList();
  const sigs = useRamsSignatures(canManage ? "all" : `own:${user?.id}`, !!user && !accessLoading);
  const people = useRamsPeople(canManage);
  const today = londonToday();

  const { manage: editing, editId, startNew } = readManageView(params, canManage);
  const filter: RamsFilter = isFilter(params.get("filter")) ? (params.get("filter") as RamsFilter) : "all";
  const search = params.get("q") ?? "";
  const setParam = (key: string, value: string | null) => setParams(prev => { const n = new URLSearchParams(prev); if (value) n.set(key, value); else n.delete(key); return n; }, { replace: true });

  const rows = useMemo(() => sortByRef(list.data ?? []), [list.data]);
  const live = rows.filter(r => !r.archived_at);
  const statuses = new Map(rows.map(r => [r.id, ramsStatus(r, today)]));
  const counts = { overdue: 0, due: 0, in_date: 0, draft: 0, archived: 0 } as Record<string, number>;
  rows.forEach(r => { counts[statuses.get(r.id)!] += 1; });
  const attention = counts.overdue + counts.due + counts.draft;
  const visible = filterRams(rows, filter, search, today);
  const cov = (r: RamsRow) => coverage(r, people.data ?? [], sigs.data ?? []);
  const published = live.filter(r => r.status !== "draft");
  const overall = canManage && people.data ? published.reduce((a, r) => { const c = cov(r); return { s: a.s + c.signed, t: a.t + c.total }; }, { s: 0, t: 0 }) : null;
  const mySig = (r: RamsRow) => (sigs.data ?? []).find(s => s.rams_id === r.id && s.user_id === user?.id && s.version === r.version);

  const archive = async (r: RamsRow, archived: boolean) => {
    const { error } = await supabase.rpc("rams_set_archived", { p_id: r.id, p_archived: archived });
    if (error) { toast({ title: "That didn't work", description: error.message, variant: "destructive" }); return; }
    await qc.invalidateQueries({ queryKey: ramsKeys.list });
    if (archived) toast({ title: `${cleanRef(r.reference_code)} archived`, description: "It's kept with its signatures for the audit trail.", action: <ToastAction altText="Undo archive" onClick={() => void archive(r, false)}>Undo</ToastAction> });
    else toast({ title: `${cleanRef(r.reference_code)} restored` });
  };

  const exportView = () => {
    const header = ["Ref", "Title", "Applies to", "Review by", "Status", ...(canManage ? ["Signed", "In scope"] : [])];
    const lines = visible.map(r => {
      const c = cov(r);
      return [cleanRef(r.reference_code), r.title, groupsLabel(r), formatDay(r.review_date), RAMS_STATUS_LABEL[statuses.get(r.id)!], ...(canManage ? [c.signed, c.total] : [])].map(csvCell).join(",");
    });
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `RAMS-${filter}-${today}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (editing) {
    return (
      <div className="brand-v2 min-h-screen">
        <main className="container mx-auto max-w-screen-2xl px-4 pb-24 pt-6">
          <nav className="mb-4 text-sm text-muted-foreground"><Link to="/rams" className="hover:underline">RAMS</Link> › {startNew ? "New RAMS" : "Edit"}</nav>
          <RAMSBuilder editorOnly initialEditId={editId} startNew={startNew}
            onDone={id => { void qc.invalidateQueries({ queryKey: ["rams"] }); navigate(id ? `/rams/${id}` : "/rams"); }} />
        </main>
      </div>
    );
  }

  const subline = list.data ? `Risk assessments and method statements · ${live.length} in use · ${counts.overdue + counts.due} need review` : "Risk assessments and method statements";

  return (
    <div className="brand-v2 min-h-screen">
      <main className="container mx-auto max-w-screen-2xl px-4 pb-24 pt-6">
        <PageHeading title="RAMS" description={subline} actions={<>
          {canManage && <Button asChild variant="outline"><Link to="/mass-sign-off?type=rams">Start sign-off</Link></Button>}
          {isAdmin && <Button asChild><Link to={manageHref("/rams", { startNew: true })}>New RAMS</Link></Button>}
        </>} />

        {list.isLoading || accessLoading ? <PortalLoading rows={6} label="Loading RAMS" /> : list.error ? <PortalError message={(list.error as Error).message} onRetry={() => void list.refetch()} /> : <>
          {canManage && counts.overdue >= 5 && (
            <section className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-destructive/20 bg-destructive-subtle p-4" aria-label="Overdue reviews">
              <div>
                <p className="font-semibold text-destructive">{counts.overdue === live.length ? `All ${counts.overdue} RAMS are past their review date` : `${counts.overdue} RAMS are past their review date`}</p>
                <p className="mt-1 text-sm text-muted-foreground">Staff can't sign them until a manager reviews them. Most need no changes: review them together and confirm each one.</p>
              </div>
              <Button asChild><Link to="/rams/review">Review in bulk</Link></Button>
            </section>
          )}

          {canManage && (
            <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile figure={counts.overdue} label="Review overdue" note={counts.overdue ? "Can't be signed until reviewed" : "Nothing overdue"} tone={counts.overdue ? "danger" : undefined} onClick={() => setParam("filter", "attention")} />
              <Tile figure={counts.due} label="Review due in 30 days" note={counts.due ? "Still open for signing" : "Nothing coming up"} />
              <Tile figure={counts.in_date} label="In date" note="Each review lasts 12 months" />
              <Tile figure={overall && overall.t ? `${Math.round((overall.s / overall.t) * 100)}%` : "—"} label="Signed by the people they apply to" note={overall ? `${overall.s} of ${overall.t} sign-offs across published RAMS` : "Loading"} />
            </div>
          )}

          <div className="mb-3 flex flex-wrap items-center gap-2">
            {FILTERS.map(f => (
              <ChoicePill key={f} selected={filter === f} onClick={() => setParam("filter", f === "all" ? null : f)} className="min-h-9 py-1.5">
                {f === "all" ? `All ${live.length}` : f === "attention" ? `Needs attention ${attention}` : GROUP_LABEL[f]}
              </ChoicePill>
            ))}
            {canManage && counts.archived > 0 && <ChoicePill selected={filter === "archived"} onClick={() => setParam("filter", "archived")}>Archived {counts.archived}</ChoicePill>}
            <div className="ml-auto flex w-full min-w-0 items-center gap-2 sm:w-auto">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Search RAMS" placeholder="Search RAMS" className="w-full pl-9 sm:w-56" value={search} onChange={e => setParam("q", e.target.value || null)} />
              </div>
              <Button variant="outline" onClick={exportView}><Download className="h-4 w-4" />Export</Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-[10px] border border-border bg-card">
            <table className="hidden w-full text-left lg:table">
              <thead className="portal-table-head text-sm">
                <tr><th className="px-4 py-3 font-semibold">Ref</th><th className="px-4 py-3 font-semibold">Title</th><th className="px-4 py-3 font-semibold">Applies to</th><th className="px-4 py-3 font-semibold">Review by</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3 font-semibold">{canManage ? "Signed" : "You"}</th><th className="w-12 px-2 py-3"><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {visible.map(r => {
                  const s = statuses.get(r.id)!;
                  const c = canManage ? cov(r) : null;
                  const mine = mySig(r);
                  return (
                    <tr key={r.id} className="cursor-pointer border-t border-border hover:bg-muted/40" onClick={() => navigate(`/rams/${r.id}`)}>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums"><Link to={`/rams/${r.id}`} onClick={e => e.stopPropagation()} className="hover:underline">{cleanRef(r.reference_code)}</Link></td>
                      <td className="px-4 py-3">{r.title.trim()}{r.content_review_note && <p className="mt-1 text-sm text-destructive">Content needs correction</p>}</td>
                      <td className="px-4 py-3 text-muted-foreground">{groupsLabel(r)}{r.is_mandatory && <span className="block text-sm">Required</span>}</td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">{r.status === "draft" ? "—" : formatDay(r.review_date)}</td>
                      <td className="px-4 py-3"><RamsStatusChip status={s} /></td>
                      <td className="px-4 py-3">{c ? (people.data ? <SignedBar signed={c.signed} total={c.total} /> : "…") : <span className="text-sm text-muted-foreground">{mine ? `Signed ${formatDay(mine.signed_at)}` : "To sign"}</span>}</td>
                      <td className="px-2 py-3" onClick={e => e.stopPropagation()}><RowMenu r={r} isAdmin={canManage} canManage={canManage} onArchive={archive} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <ul className="divide-y divide-border lg:hidden">
              {visible.map(r => {
                const c = canManage ? cov(r) : null;
                const mine = mySig(r);
                return (
                  <li key={r.id} className="flex items-start gap-3 p-4">
                    <Link to={`/rams/${r.id}`} className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><span className="font-semibold tabular-nums">{cleanRef(r.reference_code)}</span><RamsStatusChip status={statuses.get(r.id)!} /></div>
                      <p className="mt-1">{r.title.trim()}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{groupsLabel(r)} · Review by {formatDay(r.review_date)}</p>
                      <div className="mt-2">{c ? (people.data && <SignedBar signed={c.signed} total={c.total} />) : <span className="text-sm text-muted-foreground">{mine ? `Signed ${formatDay(mine.signed_at)}` : "To sign"}</span>}</div>
                    </Link>
                    <RowMenu r={r} isAdmin={canManage} canManage={canManage} onArchive={archive} />
                  </li>
                );
              })}
            </ul>
            {visible.length === 0 && <p className="p-6 text-center text-muted-foreground">{search ? `No RAMS match "${search}".` : "No RAMS in this view."}</p>}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">Showing {visible.length} of {filter === "archived" ? counts.archived : live.length}. What RAMS are and how to use them is in Help.</p>
        </>}
      </main>
    </div>
  );
};

function Tile({ figure, label, note, tone, onClick }: { figure: number | string; label: string; note: string; tone?: "danger"; onClick?: () => void }) {
  const body = (<>
    <p className={`text-[28px] font-semibold leading-9 tabular-nums ${tone === "danger" ? "text-destructive" : ""}`}>{figure}</p>
    <p className="mt-1 font-semibold">{label}</p>
    <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>
  </>);
  return onClick
    ? <button type="button" onClick={onClick} className="rounded-[10px] border border-border bg-card p-4 text-left hover:bg-muted/40">{body}</button>
    : <div className="rounded-[10px] border border-border bg-card p-4">{body}</div>;
}

function RowMenu({ r, isAdmin, canManage, onArchive }: { r: RamsRow; isAdmin: boolean; canManage: boolean; onArchive: (r: RamsRow, archived: boolean) => void }) {
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${cleanRef(r.reference_code)}`}><MoreHorizontal className="h-4 w-4" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => navigate(`/rams/${r.id}`)}>Open</DropdownMenuItem>
        {isAdmin && !r.archived_at && <DropdownMenuItem onSelect={() => navigate(`/rams/${r.id}?edit=1`)}>Edit</DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => navigate(`/rams/${r.id}?download=1`)}>Download PDF</DropdownMenuItem>
        {canManage && <>
          <DropdownMenuSeparator />
          {r.archived_at
            ? <DropdownMenuItem onSelect={() => onArchive(r, false)}>Restore</DropdownMenuItem>
            : <DropdownMenuItem onSelect={() => onArchive(r, true)}>Archive</DropdownMenuItem>}
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default RAMSPage;
