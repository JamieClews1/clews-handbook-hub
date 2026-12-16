import { useEffect, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FileDown, FileSpreadsheet, Loader2, Search, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { fmtDate, money } from "@/lib/finance";
import { PORTAL_INVOICE_JOB_COLUMNS, portalInvoiceJob } from "@/lib/portal-invoices";
import { portalInvoicePdf } from "@/lib/portal-invoice-document";
import { fetchLinkedWeighbridgeTickets } from "@/lib/invoice-weighbridge-tickets";
import {
  historicalInvoiceChargeBreakdown,
  historicalInvoiceTotals,
  historicalJobDescription,
  historicalJobTonnes,
  historicalJobWeighbridgeTickets,
  jobBelongsToPortalSites,
  parseInvoiceRef,
  type HistoricalInvoiceJob,
  type PortalSiteMapping,
} from "@/lib/historical-invoices";

interface Props {
  /** Sites this portal user can see (already limited by the portal). */
  sites: PortalSiteMapping[];
  customerName: string;
  /** Set by the site report when an invoice number in the table is clicked. */
  lookup?: { number: string; at: number } | null;
}

const fileSafe = (v: string) => v.replace(/[^A-Za-z0-9_-]+/g, "_");

/** Search an invoice number and download a report of its jobs for the customer's own sites. */
export function CustomerPortalInvoiceSearch({ sites, customerName, lookup }: Props) {
  const { toast } = useToast();
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ invoice: string; jobs: HistoricalInvoiceJob[] } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const search = async (input: string) => {
    const invoice = parseInvoiceRef(input)?.invoice_number ?? input.trim().toUpperCase();
    if (!invoice) return;
    setLoading(true);
    try {
      const { data, error } = await (supabase as any)
        .from("data_hub_jobs")
        .select(PORTAL_INVOICE_JOB_COLUMNS)
        .eq("invoice_number", invoice)
        .order("job_date", { ascending: true })
        .order("job_number", { ascending: true })
        .limit(1000);
      if (error) throw error;
      const visible = ((data ?? []) as any[]).filter((j) => jobBelongsToPortalSites(j, sites));
      const linkedTickets = await fetchLinkedWeighbridgeTickets(
        visible.filter((j) => j.source === "skiptrak" && historicalJobWeighbridgeTickets(j, j.raw).length === 0).map((j) => j.job_number),
      );
      const jobs: HistoricalInvoiceJob[] = visible.map((j) => portalInvoiceJob(j, linkedTickets.get(j.job_number) ?? []));
      setResult({ invoice, jobs });
    } catch (e: any) {
      toast({ title: "Invoice search failed", description: e?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!lookup?.number) return;
    setValue(lookup.number);
    void search(lookup.number);
    cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookup?.at]);

  const jobs = result?.jobs ?? [];
  const totals = historicalInvoiceTotals(jobs);
  const chargeBreakdown = historicalInvoiceChargeBreakdown(jobs);

  const downloadPdf = async () => {
    if (!result) return;
    setDownloading(true);
    try {
      (await portalInvoicePdf(result.invoice, jobs, "report", customerName)).save(
        `Invoice_Report_${fileSafe(result.invoice)}.pdf`,
      );
    } catch (e: any) {
      toast({ title: "Download failed", description: e?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  const downloadExcel = () => {
    if (!result) return;
    const rows = [
      ["Invoice report"],
      ["Customer", customerName],
      ["Invoice No.", result.invoice],
      [],
      ["Date", "Job", "WB", "Type", "Site", "Description", "Order No.", "EWC", "Weight (t)", "Haulage (£)", "Cost of waste (£)", "Added items (£)", "Net (£)"],
      ...jobs.map((j) => [
        fmtDate(j.job_date),
        `JOB ${j.job_number}`,
        j.weighbridge_tickets.map((ticket) => `WB ${ticket}`).join(", "),
        j.source === "midweigh" ? "Weighbridge" : "Skip",
        j.site ?? "",
        historicalJobDescription({ ...j, site: null }),
        j.order_no ?? "",
        j.ewc ?? "",
        historicalJobTonnes(j) ?? "",
        j.haulage ?? "",
        j.waste ?? "",
        j.added ?? "",
        j.net ?? "",
      ]),
      [],
      ["Haulage", chargeBreakdown.haulage],
      ["Cost of waste", chargeBreakdown.waste],
      ["Added items", chargeBreakdown.added],
      ...(Math.abs(chargeBreakdown.unsplit) >= 0.01 ? [["Charges without split", chargeBreakdown.unsplit]] : []),
      ["Net", totals.net],
      [`VAT at ${totals.vatRate}%`, totals.vat],
      ["Total", totals.gross],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = [{ wch: 12 }, { wch: 12 }, { wch: 20 }, { wch: 13 }, { wch: 28 }, { wch: 40 }, { wch: 16 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 12 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Invoice report");
    XLSX.writeFile(wb, `Invoice_Report_${fileSafe(result.invoice)}.xlsx`);
  };

  return (
    <div ref={cardRef} className="space-y-4 rounded-lg border bg-card p-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search(value);
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="portal-invoice-search">Search by invoice number</Label>
          <Input
            id="portal-invoice-search"
            className="w-64"
            placeholder="e.g. 1540841"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={!value.trim() || loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
          Find invoice
        </Button>
        {result && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setResult(null);
              setValue("");
            }}
          >
            <X className="mr-2 h-4 w-4" /> Clear
          </Button>
        )}
      </form>

      {result && jobs.length === 0 && (
        <p className="text-sm text-muted-foreground" role="status">
          No jobs on invoice {result.invoice} were found for your sites.
        </p>
      )}

      {result && jobs.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              Invoice {result.invoice} · {jobs.length} job{jobs.length === 1 ? "" : "s"}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={downloadPdf} disabled={downloading}>
                {downloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
                Download invoice report
              </Button>
              <Button variant="outline" onClick={downloadExcel}>
                <FileSpreadsheet className="mr-2 h-4 w-4" /> Export to Excel
              </Button>
            </div>
          </div>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Job</TableHead>
                  <TableHead>WB</TableHead>
                  <TableHead>Site</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Order No.</TableHead>
                  <TableHead className="text-right">Weight (t)</TableHead>
                  <TableHead className="text-right">Haulage (£)</TableHead>
                  <TableHead className="text-right">Cost of waste (£)</TableHead>
                  <TableHead className="text-right">Added items (£)</TableHead>
                  <TableHead className="text-right">Net (£)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((j) => {
                  const tonnes = historicalJobTonnes(j);
                  return (
                    <TableRow key={j.id}>
                      <TableCell className="whitespace-nowrap">{fmtDate(j.job_date)}</TableCell>
                      <TableCell className="font-mono text-sm">JOB {j.job_number}</TableCell>
                      <TableCell className="font-mono text-sm">{j.weighbridge_tickets.map((ticket) => `WB ${ticket}`).join(", ") || "-"}</TableCell>
                      <TableCell>{j.site ?? "-"}</TableCell>
                      <TableCell>{historicalJobDescription({ ...j, site: null }) || "-"}</TableCell>
                      <TableCell className="font-mono text-sm">{j.order_no ?? "-"}</TableCell>
                      <TableCell className="text-right tabular-nums">{tonnes == null ? "-" : tonnes.toFixed(3)}</TableCell>
                      <TableCell className="text-right tabular-nums">{j.haulage == null ? "-" : money(j.haulage)}</TableCell>
                      <TableCell className="text-right tabular-nums">{j.waste == null ? "-" : money(j.waste)}</TableCell>
                      <TableCell className="text-right tabular-nums">{j.added == null ? "-" : money(j.added)}</TableCell>
                      <TableCell className="text-right tabular-nums">{j.net == null ? "-" : money(j.net)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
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
            Shows the jobs on this invoice for your sites. VAT is worked out at {totals.vatRate}%; your invoice remains
            the definitive record.
          </p>
        </div>
      )}
    </div>
  );
}

export default CustomerPortalInvoiceSearch;
