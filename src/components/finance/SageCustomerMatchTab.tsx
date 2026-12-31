import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CircleAlert, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { fetchAllCustomers, fetchAllRows } from "@/lib/fetch-all";
import { useSageAccounts } from "@/lib/sage-data";
import { fmtDate } from "@/lib/finance";
import {
  linkActivity, sharedSageRefs, suggestSageAccount, SUGGESTION_LABEL, validateSageRef,
  type ActivityRow, type MatchCustomer, type SageAccount,
} from "@/lib/sage-matching";
import { CustomerFinanceDetails } from "./CustomerFinanceDetails";

const sb = supabase as any;
const SOURCE_LABEL: Record<string, string> = { skiptrak: "Skiptrak", midweigh: "Midweigh", routeone: "RouteOne", weighone: "WeighOne" };
type Show = "unmatched" | "matched" | "all";

function ChooseDialog({ customer, accounts, onPick, onClose }: { customer: MatchCustomer; accounts: SageAccount[]; onPick: (ref: string) => void; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const s = search.trim().toLowerCase();
  const active = useMemo(() => accounts.filter((a) => a.is_active), [accounts]);
  const hits = useMemo(() => (s ? active.filter((a) => a.account_ref.toLowerCase().includes(s) || a.name.toLowerCase().includes(s)) : active).slice(0, 50), [active, s]);
  const typed = validateSageRef(search, accounts);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Choose a Sage account for {customer.customer_name}</DialogTitle>
          <DialogDescription>Search the active Sage accounts by reference or name. The reference is saved only when you press Confirm.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input autoFocus className="pl-8" placeholder="Reference or name…" aria-label="Search Sage accounts" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {s && !typed.ok && hits.length === 0 && <p className="text-sm text-destructive">{typed.error}</p>}
        <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto rounded-md border border-border">
          {hits.length === 0 && <li className="p-3 text-muted-foreground">No active Sage account matches.</li>}
          {hits.map((a) => (
            <li key={a.account_ref} className="flex items-center justify-between gap-3 p-3">
              <span><span className="font-medium">{a.account_ref}</span> <span className="text-muted-foreground">{a.name}</span></span>
              <Button size="sm" onClick={() => onPick(a.account_ref)}>Confirm {a.account_ref}</Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Finance > Match customers to Sage. A person confirms every match; nothing is copied in automatically. */
export function SageCustomerMatchTab() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const show = (params.get("show") as Show) || "unmatched";
  const older = params.get("older") === "1";
  const focus = params.get("customer");
  const detailsOpen = params.get("details") === "1" && !!focus;
  const setParam = (k: string, v: string | null) => setParams((prev) => { const n = new URLSearchParams(prev); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const accounts = useSageAccounts();
  const customers = useQuery({ queryKey: ["sage", "match", "customers"], queryFn: () => fetchAllCustomers<MatchCustomer>("id, customer_name, customer_code, data_hub_customer, is_active") });
  const finance = useQuery({ queryKey: ["sage", "match", "finance"], queryFn: () => fetchAllRows<{ customer_id: string; accounting_customer_ref: string | null }>("customer_finance_details", "customer_id, accounting_customer_ref", "customer_id") });
  const activity = useQuery({
    queryKey: ["sage", "match", "activity"],
    staleTime: 5 * 60_000,
    queryFn: async () => { const { data, error } = await sb.rpc("sage_customer_activity", { p_months: 12 }); if (error) throw error; return (data ?? []) as ActivityRow[]; },
  });

  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [choosing, setChoosing] = useState<MatchCustomer | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [shown, setShown] = useState(50);

  const accountList = useMemo<SageAccount[]>(() => (accounts.data ?? []).map((a) => ({ account_ref: a.account_ref, name: a.name, is_active: a.is_active })), [accounts.data]);
  const linked = useMemo(() => linkActivity(activity.data ?? [], customers.data ?? []), [activity.data, customers.data]);
  const refBy = useMemo(() => new Map((finance.data ?? []).map((f) => [f.customer_id, String(f.accounting_customer_ref ?? "").trim().toUpperCase()])), [finance.data]);
  const shared = useMemo(() => sharedSageRefs(finance.data ?? []), [finance.data]);
  const nameBy = useMemo(() => new Map((customers.data ?? []).map((c) => [c.id, c.customer_name])), [customers.data]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (customers.data ?? [])
      .map((c) => ({ c, act: linked.byCustomer.get(c.id) ?? null, ref: refBy.get(c.id) ?? "" }))
      .filter(({ c, act, ref }) => {
        if (c.id === focus) return true;
        if (skipped.has(c.id)) return false;
        if (!older && !act) return false;
        if (show === "unmatched" && ref && validateSageRef(ref, accountList).ok) return false;
        if (show === "matched" && !ref) return false;
        return !s || c.customer_name.toLowerCase().includes(s) || String(c.customer_code ?? "").toLowerCase().includes(s) || ref.toLowerCase().includes(s);
      })
      .sort((a, b) => Number(b.c.id === focus) - Number(a.c.id === focus)
        || Number(!!b.act) - Number(!!a.act)
        || String(b.act?.lastDate ?? "").localeCompare(String(a.act?.lastDate ?? ""))
        || a.c.customer_name.localeCompare(b.c.customer_name));
  }, [customers.data, linked, refBy, q, show, older, focus, skipped, accountList]);

  const visible = rows.slice(0, shown);
  const suggestions = useMemo(() => new Map(visible.map(({ c }) => [c.id, suggestSageAccount(c, accountList)])), [visible, accountList]);
  const recentCount = linked.byCustomer.size;
  const recentMatched = [...linked.byCustomer.keys()].filter((id) => validateSageRef(refBy.get(id), accountList).ok).length;

  const save = async (customer: MatchCustomer, ref: string) => {
    const check = validateSageRef(ref, accountList);
    if (!check.ok) return toast.error(check.error ?? "That reference cannot be used");
    setSaving(customer.id);
    const { data, error } = await sb.rpc("sage_set_customer_ref", { p_customer_id: customer.id, p_ref: check.ref });
    setSaving(null);
    if (error) return toast.error("Could not save the match", { description: error.message });
    const others = ((data as any)?.shared_with ?? []) as string[];
    if (others.length) toast.warning(`${check.ref} is also used by ${others.join(", ")}`, { description: "Two customers sharing one Sage account is unusual. Check both are right." });
    else toast.success(`${customer.customer_name} matched to ${check.ref}`);
    setChoosing(null);
    await qc.invalidateQueries({ queryKey: ["sage", "match", "finance"] });
  };

  const loading = accounts.isLoading || customers.isLoading || finance.isLoading || activity.isLoading;
  const failed = accounts.isError || customers.isError || finance.isError || activity.isError;
  const focusCustomer = focus ? (customers.data ?? []).find((c) => c.id === focus) ?? null : null;

  return (
    <div className="space-y-4">
      {!loading && !failed && accountList.length === 0 && (
        <Alert>
          <CircleAlert className="h-4 w-4" />
          <AlertTitle>Upload the Sage account list first</AlertTitle>
          <AlertDescription>
            Matches are checked against the Sage account list, which is empty.{" "}
            <Link to="/finance?tab=settings&section=sage" className="font-medium text-primary underline underline-offset-2">Open Sage mapping</Link>
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Match customers to Sage</CardTitle>
          <CardDescription>
            Customers with jobs or invoices in the last 12 months are listed first. Suggestions are never saved on their own: press Confirm for each one.
            {!loading && !failed && ` ${recentMatched} of ${recentCount} recent customers are matched.`}
          </CardDescription>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="w-64 pl-8" placeholder="Customer, code or Sage reference…" aria-label="Search customers" value={q} onChange={(e) => { setParam("q", e.target.value || null); setShown(50); }} />
            </div>
            <Select value={show} onValueChange={(v) => { setParam("show", v === "unmatched" ? null : v); setShown(50); }}>
              <SelectTrigger className="w-48" aria-label="Which customers to show"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="unmatched">Needs a match</SelectItem>
                <SelectItem value="matched">Has a reference</SelectItem>
                <SelectItem value="all">All</SelectItem>
              </SelectContent>
            </Select>
            <Button variant={older ? "default" : "outline"} size="sm" onClick={() => setParam("older", older ? null : "1")}>
              {older ? "Including customers with no recent activity" : "Include customers with no recent activity"}
            </Button>
            {skipped.size > 0 && <Button variant="ghost" size="sm" onClick={() => setSkipped(new Set())}>Show {skipped.size} skipped</Button>}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <p className="flex items-center gap-2 p-6 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading customers…</p>
          ) : failed ? (
            <p className="p-6 text-destructive">The customer list could not be loaded. Refresh the page to try again.</p>
          ) : rows.length === 0 ? (
            <p className="p-6 text-muted-foreground">No customers to show for these filters.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Last 12 months</TableHead>
                  <TableHead>Sage reference</TableHead>
                  <TableHead>Suggestion</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map(({ c, act, ref }) => {
                  const check = ref ? validateSageRef(ref, accountList) : null;
                  const sug = suggestions.get(c.id) ?? null;
                  const sharers = ref ? (shared.get(ref) ?? []).filter((id) => id !== c.id) : [];
                  const busy = saving === c.id;
                  return (
                    <TableRow key={c.id} data-testid="sage-match-row" className={c.id === focus ? "bg-accent/40" : undefined}>
                      <TableCell className="min-w-[220px]">
                        <span className="font-medium">{c.customer_name}</span>
                        <span className="block text-sm text-muted-foreground">Portal code {c.customer_code || "—"}{c.is_active === false ? " · archived" : ""}</span>
                      </TableCell>
                      <TableCell className="text-sm">
                        {act ? <>{act.jobs} {act.jobs === 1 ? "job" : "jobs"}, {act.invoices} {act.invoices === 1 ? "invoice" : "invoices"}<span className="block text-muted-foreground">last {fmtDate(act.lastDate)}</span></> : <span className="text-muted-foreground">None</span>}
                      </TableCell>
                      <TableCell>
                        {ref ? (
                          <>
                            <Badge variant="outline" className={check?.ok ? "border-primary/30 bg-primary/15 text-primary" : "border-destructive/30 bg-destructive/15 text-destructive"}>{ref}</Badge>
                            {!check?.ok && <span className="mt-1 block text-sm text-destructive">{check?.error}</span>}
                            {sharers.length > 0 && <span className="mt-1 block text-sm text-destructive">Also used by {sharers.map((id) => nameBy.get(id) ?? "another customer").join(", ")}</span>}
                          </>
                        ) : <span className="text-muted-foreground">Not matched</span>}
                      </TableCell>
                      <TableCell className="text-sm">
                        {sug && sug.account.account_ref !== ref ? (
                          <><span className="font-medium">{sug.account.account_ref}</span> {sug.account.name}<span className="block text-muted-foreground">{SUGGESTION_LABEL[sug.reason]}{sug.reason === "similar" ? ` (${Math.round(sug.score * 100)}%)` : ""}</span></>
                        ) : <span className="text-muted-foreground">{sug ? "Matches the saved reference" : "No suggestion"}</span>}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap justify-end gap-2">
                          {sug && sug.account.account_ref !== ref && (
                            <Button size="sm" disabled={busy} onClick={() => save(c, sug.account.account_ref)}>
                              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirm {sug.account.account_ref}
                            </Button>
                          )}
                          <Button size="sm" variant="outline" disabled={busy || accountList.length === 0} onClick={() => setChoosing(c)}>Choose another</Button>
                          <Button size="sm" variant="ghost" onClick={() => setSkipped((s) => new Set(s).add(c.id))}>Skip</Button>
                          <Button size="sm" variant="ghost" onClick={() => setParams((prev) => { const n = new URLSearchParams(prev); n.set("customer", c.id); n.set("details", "1"); return n; })}>Finance details</Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {rows.length > shown && (
            <div className="border-t border-border p-2 text-center">
              <Button variant="ghost" size="sm" onClick={() => setShown((n) => n + 50)}>Show more ({rows.length - shown} hidden)</Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Job customer names with no billing customer</CardTitle>
          <CardDescription>
            Names on jobs in the last 12 months that do not link to a customer in Customer setup, so they cannot be invoiced yet.
            For information only: no links are changed here.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <p className="p-6 text-muted-foreground">Loading…</p>
          ) : linked.unlinked.length === 0 ? (
            <p className="p-6 text-muted-foreground">Every recent job customer name links to a billing customer.</p>
          ) : (
            <UnlinkedTable rows={linked.unlinked} />
          )}
        </CardContent>
      </Card>

      {choosing && <ChooseDialog customer={choosing} accounts={accountList} onPick={(ref) => save(choosing, ref)} onClose={() => setChoosing(null)} />}
      <Dialog open={detailsOpen && !!focusCustomer} onOpenChange={(v) => { if (!v) { setParam("details", null); qc.invalidateQueries({ queryKey: ["sage", "match", "finance"] }); } }}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Finance details: {focusCustomer?.customer_name}</DialogTitle>
            <DialogDescription>Finance contact and billing address used on invoices.</DialogDescription>
          </DialogHeader>
          {focusCustomer && <CustomerFinanceDetails customerId={focusCustomer.id} customerName={focusCustomer.customer_name} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function UnlinkedTable({ rows }: { rows: ReturnType<typeof linkActivity>["unlinked"] }) {
  const [shown, setShown] = useState(25);
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name on jobs</TableHead>
            <TableHead>Where</TableHead>
            <TableHead className="text-right">Jobs</TableHead>
            <TableHead>Last job</TableHead>
            <TableHead>Nearest billing customer</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(0, shown).map((u) => (
            <TableRow key={u.name} data-testid="sage-unlinked-row">
              <TableCell className="font-medium">{u.name}</TableCell>
              <TableCell className="text-sm">{u.sources.map((s) => SOURCE_LABEL[s] ?? s).join(", ")}</TableCell>
              <TableCell className="text-right tabular-nums">{u.jobs}</TableCell>
              <TableCell>{fmtDate(u.lastDate)}</TableCell>
              <TableCell className="text-sm">
                {u.nearest ? <>{u.nearest.customer.customer_name} <span className="text-muted-foreground">({Math.round(u.nearest.score * 100)}% alike)</span></> : <span className="text-muted-foreground">None close</span>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length > shown && (
        <div className="border-t border-border p-2 text-center">
          <Button variant="ghost" size="sm" onClick={() => setShown((n) => n + 100)}>Show more ({rows.length - shown} hidden)</Button>
        </div>
      )}
    </>
  );
}

export default SageCustomerMatchTab;
