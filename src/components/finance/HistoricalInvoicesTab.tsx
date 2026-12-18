import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CheckCircle2, ChevronLeft, ChevronRight, FileText, Loader2, Printer, Search } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { fmtDate, money } from "@/lib/finance";
import { fetchCompanyBranding, fetchFinanceSettings } from "@/lib/invoice-service";
import { buildHistoricalInvoicePdf } from "@/lib/historical-invoice-pdf";
import { portalInvoiceJob } from "@/lib/portal-invoices";
import { fetchLinkedWeighbridgeTickets } from "@/lib/invoice-weighbridge-tickets";
import { fetchInvoicePayments, markInvoiceNotPaid, markInvoicePaid } from "@/lib/historical-invoice-payments";
import { useFinanceAccess } from "@/hooks/useFinanceAccess";
import { londonToday } from "@/lib/insights-period";
import {
  historicalInvoiceChargeBreakdown,
  historicalInvoiceTotals,
  historicalJobDescription,
  historicalJobTonnes,
  historicalJobWeighbridgeTickets,
  sourceLabel,
  type HistoricalInvoiceJob,
} from "@/lib/historical-invoices";

const PAGE_SIZE = 50;

interface HistoricalInvoiceRow {
  invoice_number: string;
  invoice_refs: string[] | null;
  first_date: string | null;
  last_date: string | null;
  customers: string[] | null;
  sources: string[] | null;
  job_count: number;
  net_total: number | null;
  total_count: number;
}

const SOURCE_OPTIONS = [
  { value: "all", label: "Skiptrak and Midweigh" },
  { value: "skiptrak", label: "Includes Skiptrak jobs" },
  { value: "midweigh", label: "Includes Midweigh tickets" },
  { value: "both", label: "Raised across both" },
];

function PaidBadge({ paidOn }: { paidOn: string }) {
  return (
    <Badge className="gap-1 whitespace-nowrap border-transparent bg-success text-sm text-success-foreground hover:bg-success">
      <CheckCircle2 className="h-3.5 w-3.5" /> Paid {fmtDate(paidOn)}
    </Badge>
  );
}

function SourceBadges({ sources }: { sources: string[] | null }) {
  return (
    <div className="flex flex-wrap gap-1">
      {(sources ?? []).map((s) => (
        <Badge key={s} variant="outline">{sourceLabel(s)}</Badge>
      ))}
    </div>
  );
}

async function fetchInvoiceJobs(invoiceNumber: string): Promise<HistoricalInvoiceJob[]> {
  const [result, rawResult] = await Promise.all([
    (supabase as any).rpc("get_historical_invoice_jobs", { _invoice_number: invoiceNumber }),
    supabase.from("data_hub_jobs").select("id, raw").eq("invoice_number", invoiceNumber),
  ]);
  if (result.error) throw result.error;
  if (rawResult.error) throw rawResult.error;
  const rawById = new Map((rawResult.data ?? []).map((r) => [r.id, r.raw]));
  const rows = ((result.data ?? []) as any[]).map((j) => ({ ...j, raw: rawById.get(j.id) }));
  const linkedTickets = await fetchLinkedWeighbridgeTickets(
    rows.filter((j) => j.source === "skiptrak" && historicalJobWeighbridgeTickets(j, j.raw).length === 0).map((j) => j.job_number),
  );
  return rows.map((j) => portalInvoiceJob(j, linkedTickets.get(j.job_number) ?? []));
}

export async function reprintHistoricalInvoice(invoiceNumber: string, jobs?: HistoricalInvoiceJob[]) {
  const [rows, company, settings] = await Promise.all([
    jobs ? Promise.resolve(jobs) : fetchInvoiceJobs(invoiceNumber),
    fetchCompanyBranding(),
    fetchFinanceSettings(),
  ]);
  if (!rows.length) throw new Error("No jobs found for this invoice.");
  const doc = buildHistoricalInvoicePdf(invoiceNumber, rows, company, settings);
  doc.save(`Invoice_${invoiceNumber.replace(/[^A-Za-z0-9_-]+/g, "_")}_copy.pdf`);
}

export function HistoricalInvoicesTab() {
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const source = params.get("source") ?? "all";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const open = params.get("invoice");
  const [draft, setDraft] = useState(q);
  const [printing, setPrinting] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const { canAccess: canRecordPayments } = useFinanceAccess();
  const [paidDate, setPaidDate] = useState(londonToday());
  const [savingPayment, setSavingPayment] = useState(false);

  useEffect(() => setDraft(q), [q]);

  const update = (changes: Record<string, string | null>, resetPage = true) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(changes)) {
        if (v == null || v === "" || (k === "source" && v === "all")) next.delete(k);
        else next.set(k, v);
      }
      if (resetPage) next.delete("page");
      return next;
    });

  const list = useQuery({
    queryKey: ["historical-invoices", q, source, from, to, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("search_historical_invoices", {
        _q: q || null,
        _from: from || null,
        _to: to || null,
        _source: source,
        _limit: PAGE_SIZE,
        _offset: (page - 1) * PAGE_SIZE,
      });
      if (error) throw error;
      return (data ?? []) as HistoricalInvoiceRow[];
    },
  });

  const detail = useQuery({
    queryKey: ["historical-invoice-jobs", open],
    enabled: !!open,
    queryFn: () => fetchInvoiceJobs(open as string),
  });

  const rows = list.data ?? [];
  const pageInvoiceNumbers = rows.map((r) => r.invoice_number);
  const paymentNumbers = Array.from(new Set([...pageInvoiceNumbers, ...(open ? [open] : [])])).sort();
  const payments = useQuery({
    queryKey: ["historical-invoice-payments", paymentNumbers],
    enabled: paymentNumbers.length > 0,
    placeholderData: keepPreviousData,
    queryFn: () => fetchInvoicePayments(paymentNumbers),
  });
  const openPayment = open ? payments.data?.get(open) ?? null : null;

  const savePayment = async (paid: boolean) => {
    if (!open) return;
    setSavingPayment(true);
    try {
      if (paid) await markInvoicePaid(open, paidDate || londonToday());
      else await markInvoiceNotPaid(open);
      await queryClient.invalidateQueries({ queryKey: ["historical-invoice-payments"] });
      toast({ title: paid ? `Invoice ${open} marked as paid` : `Invoice ${open} marked as not paid` });
    } catch (e: any) {
      toast({ title: "Could not save the payment", description: e?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setSavingPayment(false);
    }
  };
  const total = Number(rows[0]?.total_count ?? 0);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const jobs = detail.data ?? [];
  const totals = historicalInvoiceTotals(jobs);
  const chargeBreakdown = historicalInvoiceChargeBreakdown(jobs);
  const detailSources = Array.from(new Set(jobs.map((j) => j.source)));
  const detailCustomers = Array.from(new Set(jobs.map((j) => j.customer).filter(Boolean))) as string[];
  const detailRefs = Array.from(new Set(jobs.map((j) => j.invoice_ref).filter(Boolean))) as string[];

  const reprint = async (invoiceNumber: string, known?: HistoricalInvoiceJob[]) => {
    setPrinting(invoiceNumber);
    try {
      await reprintHistoricalInvoice(invoiceNumber, known);
    } catch (e: any) {
      toast({ title: "Could not reprint the invoice", description: e?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setPrinting(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="space-y-3 pb-3">
          <div>
            <CardTitle className="text-base">Historical invoices</CardTitle>
            <CardDescription>
              Invoices raised in Sage against Skiptrak jobs and Midweigh tickets. One invoice can cover jobs from both.
            </CardDescription>
          </div>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              update({ q: draft.trim() });
            }}
          >
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label="Search historical invoices"
                className="w-72 pl-8"
                placeholder="Invoice, customer, site, job or PO…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            </div>
            <label className="grid gap-1 text-sm text-muted-foreground">
              Jobs from
              <Input type="date" className="w-40" value={from} onChange={(e) => update({ from: e.target.value })} />
            </label>
            <label className="grid gap-1 text-sm text-muted-foreground">
              Jobs to
              <Input type="date" className="w-40" value={to} onChange={(e) => update({ to: e.target.value })} />
            </label>
            <Select value={source} onValueChange={(v) => update({ source: v })}>
              <SelectTrigger className="w-56" aria-label="Source">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SOURCE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="submit">Search</Button>
            {(q || from || to || source !== "all") && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setDraft("");
                  update({ q: null, from: null, to: null, source: null });
                }}
              >
                Clear
              </Button>
            )}
          </form>
        </CardHeader>
        <CardContent className="p-0">
          {list.isLoading ? (
            <div className="flex items-center gap-2 p-6 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading invoices…
            </div>
          ) : list.isError ? (
            <div className="p-6 text-sm text-destructive">
              Historical invoices could not be loaded.{" "}
              <Button variant="link" className="h-auto p-0" onClick={() => list.refetch()}>Try again</Button>
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-10 text-muted-foreground">
              <FileText className="h-6 w-6" />
              <p className="text-sm">No historical invoices match this search.</p>
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Jobs dated</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead className="text-right">Jobs</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                    <TableHead className="text-right">Reprint</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const customers = r.customers ?? [];
                    const payment = payments.data?.get(r.invoice_number);
                    return (
                      <TableRow
                        key={r.invoice_number}
                        className={`cursor-pointer ${payment ? "bg-success/10 hover:bg-success/15" : ""}`}
                        onClick={() => update({ invoice: r.invoice_number }, false)}
                      >
                        <TableCell className="font-medium tabular-nums">{r.invoice_number}</TableCell>
                        <TableCell>
                          {customers[0] ?? "—"}
                          {customers.length > 1 && (
                            <span className="ml-1 text-sm text-muted-foreground">+{customers.length - 1} more</span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {r.first_date === r.last_date
                            ? fmtDate(r.first_date)
                            : `${fmtDate(r.first_date)} – ${fmtDate(r.last_date)}`}
                        </TableCell>
                        <TableCell><SourceBadges sources={r.sources} /></TableCell>
                        <TableCell>{payment ? <PaidBadge paidOn={payment.paid_on} /> : null}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.job_count}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.net_total == null ? "—" : money(r.net_total)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Reprint invoice ${r.invoice_number}`}
                            disabled={printing === r.invoice_number}
                            onClick={(e) => {
                              e.stopPropagation();
                              void reprint(r.invoice_number);
                            }}
                          >
                            {printing === r.invoice_number ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Printer className="h-4 w-4" />
                            )}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="flex items-center justify-between gap-3 border-t p-3 text-sm text-muted-foreground">
                <span>
                  {total.toLocaleString()} invoice{total === 1 ? "" : "s"} · page {page} of {pages}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => update({ page: String(page - 1) }, false)}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" /> Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= pages}
                    onClick={() => update({ page: String(page + 1) }, false)}
                  >
                    Next <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!open} onOpenChange={(v) => !v && update({ invoice: null }, false)}>
        <DialogContent className="max-h-[90vh] w-[96vw] max-w-7xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Invoice {open}</DialogTitle>
            <DialogDescription>
              {detailCustomers.join(", ") || "Historical invoice"}
              {detailRefs.some((r) => r.toUpperCase() !== String(open).toUpperCase()) &&
                ` · recorded as ${detailRefs.join(", ")}`}
            </DialogDescription>
          </DialogHeader>
          {detail.isLoading ? (
            <div className="flex items-center gap-2 p-6 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading jobs…
            </div>
          ) : detail.isError ? (
            <p className="text-sm text-destructive">The jobs on this invoice could not be loaded.</p>
          ) : jobs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No jobs carry this invoice number.</p>
          ) : (
            <div className="space-y-4">
              <div className={`flex flex-wrap items-end justify-between gap-3 rounded-md border p-3 ${openPayment ? "border-success/40 bg-success/10" : ""}`}>
                <div className="space-y-1">
                  {openPayment ? <PaidBadge paidOn={openPayment.paid_on} /> : <p className="text-sm font-semibold">No payment recorded</p>}
                  {openPayment?.note && <p className="text-sm text-muted-foreground">{openPayment.note}</p>}
                </div>
                {canRecordPayments && (
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="grid gap-1 text-sm text-muted-foreground">
                      Date paid
                      <Input type="date" className="w-40" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
                    </label>
                    <Button disabled={savingPayment || !paidDate} onClick={() => void savePayment(true)}>
                      {openPayment ? "Change date paid" : "Mark as paid"}
                    </Button>
                    {openPayment && (
                      <Button variant="outline" disabled={savingPayment} onClick={() => void savePayment(false)}>
                        Mark as not paid
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SourceBadges sources={detailSources} />
                <Button onClick={() => void reprint(open as string, jobs)} disabled={printing === open}>
                  {printing === open ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Printer className="mr-2 h-4 w-4" />
                  )}
                  Reprint invoice
                </Button>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Job</TableHead>
                    <TableHead>WB</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>PO</TableHead>
                    <TableHead className="text-right">Tonnes</TableHead>
                    <TableHead className="text-right">Haulage</TableHead>
                    <TableHead className="text-right">Cost of waste</TableHead>
                    <TableHead className="text-right">Added items</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.map((j) => {
                    const tonnes = historicalJobTonnes(j);
                    return (
                      <TableRow key={j.id}>
                        <TableCell className="whitespace-nowrap">{fmtDate(j.job_date)}</TableCell>
                        <TableCell>{sourceLabel(j.source)}</TableCell>
                        <TableCell className="tabular-nums">JOB {j.job_number}</TableCell>
                        <TableCell className="tabular-nums">{j.weighbridge_tickets.map((ticket) => `WB ${ticket}`).join(", ") || "—"}</TableCell>
                        <TableCell>{historicalJobDescription(j) || "—"}</TableCell>
                        <TableCell>{j.order_no ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{tonnes == null ? "—" : tonnes.toFixed(3)}</TableCell>
                        <TableCell className="text-right tabular-nums">{j.haulage == null ? "—" : money(j.haulage)}</TableCell>
                        <TableCell className="text-right tabular-nums">{j.waste == null ? "—" : money(j.waste)}</TableCell>
                        <TableCell className="text-right tabular-nums">{j.added == null ? "—" : money(j.added)}</TableCell>
                        <TableCell className="text-right tabular-nums">{j.net == null ? "—" : money(j.net)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <dl className="ml-auto grid w-72 grid-cols-2 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Haulage</dt>
                <dd className="text-right tabular-nums">{money(chargeBreakdown.haulage)}</dd>
                <dt className="text-muted-foreground">Cost of waste</dt>
                <dd className="text-right tabular-nums">{money(chargeBreakdown.waste)}</dd>
                <dt className="text-muted-foreground">Added items</dt>
                <dd className="text-right tabular-nums">{money(chargeBreakdown.added)}</dd>
                {Math.abs(chargeBreakdown.unsplit) >= 0.01 && (
                  <>
                    <dt className="text-muted-foreground">Charges without split</dt>
                    <dd className="text-right tabular-nums">{money(chargeBreakdown.unsplit)}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Net</dt>
                <dd className="text-right tabular-nums">{money(totals.net)}</dd>
                <dt className="text-muted-foreground">VAT at {totals.vatRate}%</dt>
                <dd className="text-right tabular-nums">{money(totals.vat)}</dd>
                <dt className="font-semibold">Total</dt>
                <dd className="text-right font-semibold tabular-nums">{money(totals.gross)}</dd>
              </dl>
              <p className="text-sm text-muted-foreground">
                Net is the charge recorded on each job; VAT is worked out at {totals.vatRate}%.
                {totals.unpriced > 0 &&
                  ` ${totals.unpriced} job${totals.unpriced === 1 ? " has" : "s have"} no recorded charge.`}
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default HistoricalInvoicesTab;
