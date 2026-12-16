import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, subMonths } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronDown, ChevronUp, Eye, FolderOpen, Loader2, Printer } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { fmtDate, money } from "@/lib/finance";
import { OrderFileViewer, type OrderFileToView } from "@/components/orders/OrderFileViewer";
import { printFile } from "@/lib/print-file";
import { portalInvoicePdf } from "@/lib/portal-invoice-document";
import { groupPortalInvoices, PORTAL_INVOICE_JOB_COLUMNS, portalInvoiceJob, type PortalInvoice } from "@/lib/portal-invoices";
import { historicalInvoiceChargeBreakdown, historicalJobDescription, historicalJobWeighbridgeTickets, jobBelongsToPortalSites, type PortalSiteMapping } from "@/lib/historical-invoices";
import { fetchLinkedWeighbridgeTickets } from "@/lib/invoice-weighbridge-tickets";

interface Props {
  customerId: string;
  /** Account name as the portal shows it; printed on the invoice. */
  customerName?: string | null;
  /** Sites this portal user may see; undefined means every site of the customer (staff view). */
  accessibleSiteIds?: string[];
}

const PERIODS = [
  { value: "3", label: "Last 3 months" },
  { value: "6", label: "Last 6 months" },
  { value: "12", label: "Last 12 months" },
  { value: "all", label: "All invoices" },
];
const PAGE = 1000;
const MAX_ROWS = 20000;
const CARDS_PER_PAGE = 25;

type Paperwork = { pods: Set<string>; wtns: Set<string> };

async function fetchInvoicedJobs(sites: PortalSiteMapping[], since: string | null) {
  const siteNames = Array.from(
    new Set(sites.flatMap((s) => [s.data_hub_site, s.data_hub_site_2, s.data_hub_site_3, s.data_hub_site_4, s.data_hub_site_5]).filter(Boolean) as string[]),
  );
  // Sites with no mapped site name are matched on the customer alone, for jobs that carry no site.
  const customersOnly = Array.from(
    new Set(sites.filter((s) => s.data_hub_customer).map((s) => s.data_hub_customer as string)),
  );
  const rows: any[] = [];
  let truncated = false;
  const read = async (apply: (q: any) => any) => {
    for (let from = 0; ; from += PAGE) {
      let q: any = (supabase as any)
        .from("data_hub_jobs")
        .select(PORTAL_INVOICE_JOB_COLUMNS)
        .not("invoice_number", "is", null)
        .order("job_date", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (since) q = q.gte("job_date", since);
      const { data, error } = await apply(q);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) return;
      if (rows.length >= MAX_ROWS) {
        truncated = true;
        return;
      }
    }
  };
  if (siteNames.length > 0) await read((q) => q.in("site", siteNames));
  if (customersOnly.length > 0) await read((q) => q.in("customer", customersOnly).is("site", null));
  const seen = new Set<string>();
  const mine = rows.filter((j) => !seen.has(j.id) && seen.add(j.id) && jobBelongsToPortalSites(j, sites));
  const linkedTickets = await fetchLinkedWeighbridgeTickets(
    mine.filter((j) => j.source === "skiptrak" && historicalJobWeighbridgeTickets(j, j.raw).length === 0).map((j) => j.job_number),
  );
  return {
    invoices: groupPortalInvoices(mine.map((j) => ({
      invoice_number: j.invoice_number as string,
      job: portalInvoiceJob(j, linkedTickets.get(j.job_number) ?? []),
    }))),
    truncated,
  };
}

/** Every invoice the customer has received for their sites, one card each, with the invoice and its paperwork. */
export function CustomerPortalInvoices({ customerId, customerName, accessibleSiteIds }: Props) {
  const { toast } = useToast();
  const [period, setPeriod] = useState("12");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(CARDS_PER_PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [paperwork, setPaperwork] = useState<Record<string, Paperwork | "loading" | "error">>({});
  const [viewing, setViewing] = useState<OrderFileToView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const siteKey = accessibleSiteIds ? [...accessibleSiteIds].sort().join(",") : "all";
  const since = period === "all" ? null : format(subMonths(new Date(), Number(period)), "yyyy-MM-dd");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["portal-invoices", customerId, siteKey, since],
    queryFn: async () => {
      if (accessibleSiteIds && accessibleSiteIds.length === 0) return { invoices: [] as PortalInvoice[], truncated: false };
      let q: any = supabase
        .from("customer_sites")
        .select("id, data_hub_customer, data_hub_site, data_hub_site_2, data_hub_site_3, data_hub_site_4, data_hub_site_5");
      q = accessibleSiteIds ? q.in("id", accessibleSiteIds) : q.eq("customer_id", customerId);
      const { data: sites, error: siteError } = await q;
      if (siteError) throw siteError;
      return fetchInvoicedJobs((sites ?? []) as PortalSiteMapping[], since);
    },
  });

  useEffect(() => setShown(CARDS_PER_PAGE), [search, period, customerId, siteKey]);

  const invoices = useMemo(() => {
    const all = data?.invoices ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return all;
    return all.filter(
      (inv) =>
        inv.invoice.toLowerCase().includes(term) ||
        inv.orderNos.some((p) => p.toLowerCase().includes(term)) ||
        inv.sites.some((s) => s.toLowerCase().includes(term)) ||
        inv.customers.some((c) => c.toLowerCase().includes(term)) ||
        inv.jobs.some((j) => j.job_number.toLowerCase().includes(term)),
    );
  }, [data, search]);

  const invoiceFile = (inv: PortalInvoice): OrderFileToView => ({
    name: `Invoice ${inv.invoice}.pdf`,
    load: async () => (await portalInvoicePdf(inv.invoice, inv.jobs, "customer", customerName)).output("blob"),
  });

  const paperFile = (kind: "POD" | "WTN", jobNumber: string): OrderFileToView => ({
    name: `${kind} ${jobNumber}`,
    load: async () => {
      const { data: res, error: fnError } = await supabase.functions.invoke(kind === "POD" ? "pod-lookup" : "wtn-lookup", {
        body: { job_number: jobNumber },
      });
      if (fnError) throw fnError;
      if (!res?.url) throw new Error("No document on file");
      const response = await fetch(res.url);
      if (!response.ok) throw new Error("Could not load the document");
      const blob = await response.blob();
      const pdf = /\.pdf$/i.test(res.file_name ?? "") || blob.type === "application/pdf";
      return pdf ? new Blob([blob], { type: "application/pdf" }) : blob;
    },
  });

  const print = async (key: string, file: OrderFileToView) => {
    setBusy(key);
    try {
      const blob = await file.load();
      await printFile(blob, file.name);
    } catch (e: any) {
      toast({ title: "Could not print", description: e?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const togglePaperwork = async (inv: PortalInvoice) => {
    if (open === inv.invoice) return setOpen(null);
    setOpen(inv.invoice);
    const current = paperwork[inv.invoice];
    if (current && current !== "error") return;
    setPaperwork((p) => ({ ...p, [inv.invoice]: "loading" }));
    try {
      const jobNumbers = Array.from(new Set(inv.jobs.map((j) => j.job_number)));
      const [pods, wtns] = await Promise.all(
        ["pod-lookup", "wtn-lookup"].map(async (fn) => {
          const { data: res, error: fnError } = await supabase.functions.invoke(fn, { body: { job_numbers: jobNumbers } });
          if (fnError) throw fnError;
          return new Set<string>((res?.available ?? []).map(String));
        }),
      );
      setPaperwork((p) => ({ ...p, [inv.invoice]: { pods, wtns } }));
    } catch {
      setPaperwork((p) => ({ ...p, [inv.invoice]: "error" }));
    }
  };

  const docButtons = (kind: "POD" | "WTN", jobNumber: string, label: string) => {
    const file = paperFile(kind, jobNumber);
    const key = `${kind}-${jobNumber}`;
    return (
      <div className="flex items-center gap-1">
        <span className="w-10 text-sm font-medium">{kind}</span>
        <Button size="sm" variant="outline" onClick={() => setViewing(file)} aria-label={`View ${label} for job ${jobNumber}`}>
          <Eye className="mr-1.5 h-4 w-4" /> View
        </Button>
        <Button size="sm" variant="ghost" disabled={busy === key} onClick={() => print(key, file)} aria-label={`Print ${label} for job ${jobNumber}`}>
          {busy === key ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Printer className="mr-1.5 h-4 w-4" />} Print
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="portal-invoices-search">Search invoices</Label>
          <Input
            id="portal-invoices-search"
            className="w-72"
            placeholder="Invoice, order, job number or site"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="portal-invoices-period">Period</Label>
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger id="portal-invoices-period" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIODS.map((p) => (
                <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {!isLoading && !error && (
          <p className="pb-2 text-sm text-muted-foreground" role="status">
            {invoices.length} invoice{invoices.length === 1 ? "" : "s"}
          </p>
        )}
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your invoices…
        </div>
      )}
      {error && (
        <div className="rounded-md border border-destructive/40 p-4 text-sm">
          <p className="text-destructive">Your invoices could not be loaded.</p>
          <Button className="mt-2" size="sm" variant="outline" onClick={() => refetch()}>Try again</Button>
        </div>
      )}
      {data?.truncated && (
        <p className="text-sm text-muted-foreground">Showing the most recent jobs only — choose a shorter period to be sure every invoice is complete.</p>
      )}
      {!isLoading && !error && invoices.length === 0 && (
        <p className="py-8 text-sm text-muted-foreground">
          {search.trim() ? "No invoices match your search." : "No invoices were found for your sites in this period."}
        </p>
      )}

      <ul className="space-y-3">
        {invoices.slice(0, shown).map((inv) => {
          const papers = paperwork[inv.invoice];
          const isOpen = open === inv.invoice;
          const printKey = `invoice-${inv.invoice}`;
          const charges = historicalInvoiceChargeBreakdown(inv.jobs);
          return (
            <li key={inv.invoice} className="rounded-lg border bg-card" data-testid={`invoice-card-${inv.invoice}`}>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
                <div className="min-w-[12rem] flex-1">
                  <p className="text-lg font-semibold">Invoice {inv.invoice}</p>
                  <p className="text-sm text-muted-foreground">
                    {inv.from === inv.to ? fmtDate(inv.from) : `${fmtDate(inv.from)} – ${fmtDate(inv.to)}`} · {inv.jobs.length} job
                    {inv.jobs.length === 1 ? "" : "s"}
                  </p>
                  <p className="text-sm">
                    <span className="text-muted-foreground">Customer </span>
                    <span className="font-medium">{[customerName, ...inv.customers.filter((c) => c.toLowerCase() !== (customerName ?? "").trim().toLowerCase())].filter(Boolean).join(" · ") || "-"}</span>
                  </p>
                  <p className="text-sm">
                    <span className="text-muted-foreground">Customer order no. </span>
                    <span className="font-medium">
                      {inv.orderNos.length ? `${inv.orderNos.slice(0, 3).join(", ")}${inv.orderNos.length > 3 ? ` +${inv.orderNos.length - 3} more` : ""}` : "None recorded"}
                    </span>
                  </p>
                  <p className="text-sm text-muted-foreground">{inv.sites.slice(0, 3).join(", ")}{inv.sites.length > 3 ? ` +${inv.sites.length - 3} more` : ""}</p>
                </div>
                <dl className="grid grid-cols-[auto_auto] gap-x-4 text-sm tabular-nums">
                  <dt className="text-muted-foreground">Haulage</dt>
                  <dd className="text-right">{money(charges.haulage)}</dd>
                  <dt className="text-muted-foreground">Cost of waste</dt>
                  <dd className="text-right">{money(charges.waste)}</dd>
                  <dt className="text-muted-foreground">Added items</dt>
                  <dd className="text-right">{money(charges.added)}</dd>
                  {Math.abs(charges.unsplit) >= 0.01 && (
                    <>
                      <dt className="text-muted-foreground">Charges without split</dt>
                      <dd className="text-right">{money(charges.unsplit)}</dd>
                    </>
                  )}
                  <dt className="text-muted-foreground">Net</dt>
                  <dd className="text-right">{money(inv.totals.net)}</dd>
                  <dt className="text-muted-foreground">VAT {inv.totals.vatRate}%</dt>
                  <dd className="text-right">{money(inv.totals.vat)}</dd>
                  <dt className="font-semibold">Total</dt>
                  <dd className="text-right font-semibold">{money(inv.totals.gross)}</dd>
                </dl>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setViewing(invoiceFile(inv))}>
                    <Eye className="mr-2 h-4 w-4" /> View invoice
                  </Button>
                  <Button variant="outline" disabled={busy === printKey} onClick={() => print(printKey, invoiceFile(inv))}>
                    {busy === printKey ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
                    Print invoice
                  </Button>
                  <Button variant="ghost" aria-expanded={isOpen} onClick={() => togglePaperwork(inv)}>
                    <FolderOpen className="mr-2 h-4 w-4" /> Paperwork
                    {isOpen ? <ChevronUp className="ml-1 h-4 w-4" /> : <ChevronDown className="ml-1 h-4 w-4" />}
                  </Button>
                </div>
              </div>

              {isOpen && (
                <div className="border-t bg-muted/30 p-4">
                  {papers === "loading" || !papers ? (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" /> Finding paperwork…
                    </p>
                  ) : papers === "error" ? (
                    <p className="text-sm text-destructive">The paperwork could not be checked. Close and reopen to try again.</p>
                  ) : (
                    <ul className="divide-y">
                      {inv.jobs.map((j) => {
                        const hasPod = papers.pods.has(j.job_number);
                        const hasWtn = papers.wtns.has(j.job_number);
                        return (
                          <li key={j.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-2">
                            <div className="min-w-[14rem] flex-1 text-sm">
                              <span className="font-mono">{j.job_number}</span> · {fmtDate(j.job_date)}
                              <Badge variant="outline" className="ml-2">{j.source === "midweigh" ? "Weighbridge" : "Skip"}</Badge>
                              <p className="text-muted-foreground">{historicalJobDescription(j) || "-"}</p>
                            </div>
                            {hasPod && docButtons("POD", j.job_number, "proof of delivery")}
                            {hasWtn && docButtons("WTN", j.job_number, "waste transfer note")}
                            {!hasPod && !hasWtn && <span className="text-sm text-muted-foreground">No paperwork on file</span>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {invoices.length > shown && (
        <Button variant="outline" onClick={() => setShown((n) => n + CARDS_PER_PAGE)}>
          Show more invoices ({invoices.length - shown} remaining)
        </Button>
      )}

      <p className="text-sm text-muted-foreground">
        Each invoice lists the jobs for your sites. VAT is worked out at 20%; the invoice you were sent remains the definitive record.
      </p>

      <OrderFileViewer file={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

export default CustomerPortalInvoices;
