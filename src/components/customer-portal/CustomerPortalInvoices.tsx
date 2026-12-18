import { Fragment, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { format, subMonths } from "date-fns";
import { CheckCircle2, Download, Eye, FileText, Loader2, Printer, Receipt, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { OrderFileViewer, type OrderFileToView } from "@/components/orders/OrderFileViewer";
import { printFile } from "@/lib/print-file";
import { portalInvoicePdf } from "@/lib/portal-invoice-document";
import type { PortalInvoice } from "@/lib/portal-invoices";
import { historicalInvoiceChargeBreakdown } from "@/lib/historical-invoices";
import { friendlyJobSite, portalDate, portalDateRange, portalMoney, portalService, portalTicketTonnes, portalWaste, type PortalJob, type PortalSite } from "@/lib/customer-portal";
import { printMidweighTicket } from "@/lib/imported-ticket-print";
import { PortalError, PortalLoading, PortalPageTitle } from "./PortalStates";

const PERIODS = [
  { value: "3", label: "Last 3 months" },
  { value: "6", label: "Last 6 months" },
  { value: "12", label: "Last 12 months" },
  { value: "all", label: "All invoices" },
];
const PAGE_SIZE = 10;

type Paperwork = { pods: Set<string>; wtns: Set<string> };

interface Props {
  customerName: string;
  invoices: PortalInvoice[];
  jobs: PortalJob[];
  sites: PortalSite[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  onAskAbout: (reference: string) => void;
}

export function PortalPaidBadge({ paidOn }: { paidOn: string }) {
  return (
    <Badge className="gap-1 whitespace-nowrap border-transparent bg-success text-sm text-success-foreground hover:bg-success" title={`Paid ${portalDate(paidOn)}`}>
      <CheckCircle2 className="h-3.5 w-3.5" /> Paid
    </Badge>
  );
}

function csvCell(value: unknown) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

export function CustomerPortalInvoices({ customerName, invoices, jobs, sites, isLoading, error, onRetry, onAskAbout }: Props) {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get("invoiceSearch") ?? "";
  const period = searchParams.get("invoicePeriod") ?? "12";
  const page = Math.max(1, Number(searchParams.get("invoicePage") ?? "1") || 1);
  const selectedNumber = searchParams.get("invoice");
  const [viewing, setViewing] = useState<OrderFileToView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const updateParams = (changes: Record<string, string | null>) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) value == null || value === "" ? next.delete(key) : next.set(key, value);
      return next;
    });
  };

  const filtered = useMemo(() => {
    const since = period === "all" ? null : format(subMonths(new Date(), Number(period)), "yyyy-MM-dd");
    const term = search.trim().toLowerCase();
    return invoices.filter((invoice) => {
      if (since && (!invoice.to || invoice.to < since)) return false;
      if (!term) return true;
      return [invoice.invoice, ...invoice.orderNos, ...invoice.sites, ...invoice.customers, ...invoice.jobs.map((job) => job.job_number)].some((value) => value.toLowerCase().includes(term));
    });
  }, [invoices, period, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const selected = invoices.find((invoice) => invoice.invoice === selectedNumber) ?? null;
  const charges = selected ? historicalInvoiceChargeBreakdown(selected.jobs) : null;

  useEffect(() => {
    if (page > pageCount) updateParams({ invoicePage: String(pageCount) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageCount]);

  const paperworkQuery = useQuery({
    queryKey: ["portal-invoice-paperwork-v2", selected?.invoice ?? "none"],
    enabled: !!selected,
    queryFn: async (): Promise<Paperwork> => {
      const jobNumbers = Array.from(new Set(selected?.jobs.map((job) => job.job_number) ?? []));
      const [pods, wtns] = await Promise.all(["pod-lookup", "wtn-lookup"].map(async (fn) => {
        const { data, error: lookupError } = await supabase.functions.invoke(fn, { body: { job_numbers: jobNumbers } });
        if (lookupError) throw lookupError;
        return new Set<string>((data?.available ?? []).map(String));
      }));
      return { pods, wtns };
    },
  });

  const invoiceFile = (invoice: PortalInvoice): OrderFileToView => ({
    name: `Invoice ${invoice.invoice}.pdf`,
    load: async () => (await portalInvoicePdf(invoice.invoice, invoice.jobs, "customer", customerName)).output("blob"),
  });

  const paperFile = (kind: "POD" | "WTN", jobNumber: string): OrderFileToView => ({
    name: `${kind} ${jobNumber}.pdf`,
    load: async () => {
      const { data, error: functionError } = await supabase.functions.invoke(kind === "POD" ? "pod-lookup" : "wtn-lookup", { body: { job_number: jobNumber } });
      if (functionError) throw functionError;
      if (!data?.url) throw new Error("No document on file");
      const response = await fetch(data.url);
      if (!response.ok) throw new Error("Could not load the document");
      return await response.blob();
    },
  });

  const print = async (key: string, file: OrderFileToView) => {
    setBusy(key);
    try {
      await printFile(await file.load(), file.name);
    } catch {
      toast({ title: "Could not print", description: "Please try again.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const downloadCsv = () => {
    const rows = [
      ["Invoice", "From", "To", "Sites", "Jobs", "Order numbers", "Net", "VAT", "Total", "Paid on"],
      ...filtered.map((invoice) => [invoice.invoice, invoice.from, invoice.to, invoice.sites.join(" | "), invoice.jobs.length, invoice.orderNos.join(" | "), invoice.totals.net.toFixed(2), invoice.totals.vat.toFixed(2), invoice.totals.gross.toFixed(2), invoice.paidOn ?? ""]),
    ];
    const blob = new Blob([`\ufeff${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `invoices-${format(new Date(), "yyyy-MM-dd")}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  const wbTicket = (jobNumber: string, tickets: string[]) => {
    const linked = jobs.find((job) => job.source === "midweigh" && (job.linked_skip_job === jobNumber || tickets.includes(job.job_number)));
    return linked ?? null;
  };

  if (isLoading) return <><PortalPageTitle title="Invoices" description="Your invoices and their paperwork" /><PortalLoading rows={7} label="Loading your invoices" /></>;
  if (error) return <><PortalPageTitle title="Invoices" /><PortalError message="Your invoices could not be loaded. Please try again." onRetry={onRetry} /></>;

  return (
    <div>
      <PortalPageTitle
        title="Invoices"
        description={`${filtered.length} invoice${filtered.length === 1 ? "" : "s"}${filtered[0] ? ` · ${portalMoney(filtered[0].totals.gross)} latest` : ""}`}
        action={<Button variant="outline" onClick={downloadCsv} disabled={!filtered.length}><Download className="h-4 w-4" /> Download all (CSV)</Button>}
      />
      <div>
        <div className="min-w-0 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-2"><Label htmlFor="portal-invoice-search">Search</Label><Input id="portal-invoice-search" placeholder="Invoice, order, job number or site" value={search} onChange={(event) => updateParams({ invoiceSearch: event.target.value, invoicePage: null })} /></div>
            <div className="space-y-2"><Label htmlFor="portal-invoice-period">Period</Label><Select value={period} onValueChange={(value) => updateParams({ invoicePeriod: value, invoicePage: null })}><SelectTrigger id="portal-invoice-period" className="sm:w-48"><SelectValue /></SelectTrigger><SelectContent>{PERIODS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <div className="overflow-x-auto rounded-[10px] border bg-card">
            <Table>
              <TableHeader><TableRow className="portal-table-head"><TableHead>Invoice</TableHead><TableHead>Dates</TableHead><TableHead>Site</TableHead><TableHead>Jobs</TableHead><TableHead>Order no.</TableHead><TableHead>Payment</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
              <TableBody>
                {visible.map((invoice) => (
                  <Fragment key={invoice.invoice}>
                  <TableRow
                    data-testid={`invoice-row-${invoice.invoice}`}
                    className={`cursor-pointer ${selectedNumber === invoice.invoice ? "bg-primary-subtle" : ""}`}
                    tabIndex={0}
                    onClick={() => updateParams({ invoice: invoice.invoice })}
                    onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") updateParams({ invoice: invoice.invoice }); }}
                  >
                    <TableCell className="font-semibold"><Button variant="link" className="h-auto p-0" onClick={(event) => { event.stopPropagation(); updateParams({ invoice: invoice.invoice }); }}>{invoice.invoice}</Button></TableCell>
                    <TableCell className="whitespace-nowrap">{portalDateRange(invoice.from, invoice.to)}</TableCell>
                    <TableCell>{invoice.sites.length ? friendlyJobSite({ site: invoice.sites[0] }, sites) : "Your sites"}{invoice.sites.length > 1 ? ` +${invoice.sites.length - 1}` : ""}</TableCell>
                    <TableCell>{invoice.jobs.length}</TableCell>
                    <TableCell>{invoice.orderNos.length ? `${invoice.orderNos[0]}${invoice.orderNos.length > 1 ? ` +${invoice.orderNos.length - 1}` : ""}` : "Not given"}</TableCell>
                    <TableCell>{invoice.paidOn ? <PortalPaidBadge paidOn={invoice.paidOn} /> : null}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{portalMoney(invoice.totals.gross)}</TableCell>
                  </TableRow>
        {selected?.invoice === invoice.invoice && charges && (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={7} className="bg-muted/20 p-4">
          <Card className="w-full">
            <CardHeader className="border-b">
              <div className="flex items-start justify-between gap-3"><div><CardTitle>Invoice {selected.invoice}</CardTitle><p className="mt-2 text-sm text-muted-foreground">{portalDateRange(selected.from, selected.to)} · {selected.jobs.length} job{selected.jobs.length === 1 ? "" : "s"}</p>{selected.paidOn && <div className="mt-2 flex items-center gap-2 text-sm font-semibold text-success"><PortalPaidBadge paidOn={selected.paidOn} /> Paid on {portalDate(selected.paidOn)}</div>}</div><Button size="icon" variant="ghost" aria-label="Close invoice" onClick={() => updateParams({ invoice: null })}><X className="h-5 w-5" /></Button></div>
              <div className="flex flex-wrap gap-2 pt-3"><Button size="sm" onClick={() => setViewing(invoiceFile(selected))}><Eye className="h-4 w-4" /> Open PDF</Button><Button size="sm" variant="outline" disabled={busy === "invoice"} onClick={() => print("invoice", invoiceFile(selected))}>{busy === "invoice" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />} Print</Button><Button size="sm" variant="outline" onClick={() => onAskAbout(`invoice ${selected.invoice}`)}>Ask about this</Button></div>
            </CardHeader>
            <CardContent className="p-0">
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 p-5 text-sm tabular-nums">
                {Math.abs(charges.haulage) >= 0.01 && <><dt className="text-muted-foreground">Haulage</dt><dd className="text-right">{portalMoney(charges.haulage)}</dd></>}
                {Math.abs(charges.waste) >= 0.01 && <><dt className="text-muted-foreground">Cost of waste</dt><dd className="text-right">{portalMoney(charges.waste)}</dd></>}
                {Math.abs(charges.added) >= 0.01 && <><dt className="text-muted-foreground">Added items</dt><dd className="text-right">{portalMoney(charges.added)}</dd></>}
                {Math.abs(charges.unsplit) >= 0.01 && <><dt className="text-muted-foreground">Charges without split</dt><dd className="text-right">{portalMoney(charges.unsplit)}</dd></>}
                <dt className="text-muted-foreground">Net</dt><dd className="text-right">{portalMoney(selected.totals.net)}</dd>
                <dt className="text-muted-foreground">VAT {selected.totals.vatRate}%</dt><dd className="text-right">{portalMoney(selected.totals.vat)}</dd>
                <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{portalMoney(selected.totals.gross)}</dd>
              </dl>
              <div className="border-t">
                <h3 className="p-5 pb-2 font-semibold">Jobs and paperwork</h3>
                {paperworkQuery.isLoading && <div className="px-5 pb-4"><PortalLoading rows={2} label="Finding paperwork" /></div>}
                {paperworkQuery.error && <p className="px-5 pb-4 text-sm text-muted-foreground">Paperwork availability could not be checked. <Button variant="link" className="h-auto p-0" onClick={() => paperworkQuery.refetch()}>Try again</Button></p>}
                <ul className="divide-y">
                  {selected.jobs.map((job) => {
                    const available = paperworkQuery.data;
                    const wb = wbTicket(job.job_number, job.weighbridge_tickets);
                    return (
                      <li key={job.id} className="space-y-3 p-5">
                        <div><p className="font-semibold">JOB {job.job_number} <span className="font-normal text-muted-foreground">{job.order_no ? `PO ${job.order_no}` : "PO not given"}</span></p><p className="mt-1 text-sm text-muted-foreground">{portalService(job)} · {portalWaste(job).label}</p><p className="mt-1 text-sm font-semibold">{portalTicketTonnes(job)}</p></div>
                        <div className="flex flex-wrap gap-2">
                          {available?.pods.has(job.job_number) && <Button size="sm" variant="outline" onClick={() => setViewing(paperFile("POD", job.job_number))}><FileText className="h-4 w-4" /> POD</Button>}
                          {available?.wtns.has(job.job_number) && <Button size="sm" variant="outline" onClick={() => setViewing(paperFile("WTN", job.job_number))}><FileText className="h-4 w-4" /> Waste transfer note</Button>}
                          {wb && <Button size="sm" variant="outline" disabled={busy === `wb-${job.id}`} onClick={async () => { setBusy(`wb-${job.id}`); try { await printMidweighTicket(wb.id); } catch { toast({ title: "Could not open the weighbridge ticket", variant: "destructive" }); } finally { setBusy(null); } }}><Receipt className="h-4 w-4" /> {job.weighbridge_tickets.length ? `WB ${job.weighbridge_tickets.join(", ")}` : "Weighbridge ticket"}</Button>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </CardContent>
          </Card>
            </TableCell>
          </TableRow>
        )}
                  </Fragment>
                ))}
                {!visible.length && <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">No invoices match these filters.</TableCell></TableRow>}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between border-t px-4 py-3 text-sm"><span className="text-muted-foreground">Showing {filtered.length ? (page - 1) * PAGE_SIZE + 1 : 0}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => updateParams({ invoicePage: String(page - 1) })}>Previous</Button><Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => updateParams({ invoicePage: String(page + 1) })}>Next 10</Button></div></div>
          </div>
          <p className="text-sm text-muted-foreground">The invoice PDF you were sent stays the definitive record.</p>
        </div>


      </div>
      <OrderFileViewer file={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

export default CustomerPortalInvoices;
