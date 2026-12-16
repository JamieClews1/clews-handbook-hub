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
import { jobCharges } from "@/lib/portal-job-charges";
import { fetchCompanyBranding, fetchFinanceSettings } from "@/lib/invoice-service";
import { buildHistoricalInvoicePdf } from "@/lib/historical-invoice-pdf";
import {
  historicalInvoiceTotals,
  historicalJobDescription,
  historicalJobTonnes,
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
        .select("id, source, job_number, job_date, customer, account_code, site, postcode, movement_type, job_type, container_type, waste_description, ewc, weight_t, order_number_override, invoice_ref, raw")
        .eq("invoice_number", invoice)
        .order("job_date", { ascending: true })
        .order("job_number", { ascending: true })
        .limit(1000);
      if (error) throw error;
      const jobs: HistoricalInvoiceJob[] = ((data ?? []) as any[])
        .filter((j) => jobBelongsToPortalSites(j, sites))
        .map((j) => {
          const charges = jobCharges(j.raw);
          const rawOrder = j.raw && typeof j.raw === "object" ? String(j.raw["Order No"] ?? "").trim() : "";
          return {
            id: j.id,
            source: j.source,
            job_number: j.job_number,
            job_date: j.job_date,
            customer: j.customer,
            account_code: j.account_code,
            site: j.site,
            postcode: j.postcode,
            movement_type: j.movement_type,
            job_type: j.job_type,
            container_type: j.container_type,
            waste_description: j.waste_description,
            ewc: j.ewc,
            weight_t: j.weight_t,
            order_no: (j.order_number_override ?? "").trim() || rawOrder || null,
            net: charges.total ?? (charges.haulage != null ? charges.haulage + (charges.added ?? 0) : null),
            invoice_ref: j.invoice_ref,
          };
        });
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

  const downloadPdf = async () => {
    if (!result) return;
    setDownloading(true);
    try {
      // Customers cannot read the company profile or invoice design; fall back to the plain company name.
      const [company, settings] = await Promise.all([
        fetchCompanyBranding().catch(() => ({})),
        fetchFinanceSettings().catch(() => ({})),
      ]);
      const branding = (company as any).company_name ? company : { ...company, company_name: "Clews Recycling Ltd" };
      buildHistoricalInvoicePdf(result.invoice, jobs, branding, settings, "report").save(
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
      ["Date", "Job No.", "Type", "Site", "Description", "Order No.", "EWC", "Weight (t)", "Net (£)"],
      ...jobs.map((j) => [
        fmtDate(j.job_date),
        j.job_number,
        j.source === "midweigh" ? "Weighbridge" : "Skip",
        j.site ?? "",
        historicalJobDescription({ ...j, site: null }),
        j.order_no ?? "",
        j.ewc ?? "",
        historicalJobTonnes(j) ?? "",
        j.net ?? "",
      ]),
      [],
      ["", "", "", "", "", "", "", "Net", totals.net],
      ["", "", "", "", "", "", "", `VAT at ${totals.vatRate}%`, totals.vat],
      ["", "", "", "", "", "", "", "Total", totals.gross],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = [{ wch: 12 }, { wch: 12 }, { wch: 13 }, { wch: 28 }, { wch: 40 }, { wch: 16 }, { wch: 10 }, { wch: 12 }, { wch: 12 }];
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
                  <TableHead>Job No.</TableHead>
                  <TableHead>Site</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Order No.</TableHead>
                  <TableHead className="text-right">Weight (t)</TableHead>
                  <TableHead className="text-right">Net (£)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((j) => {
                  const tonnes = historicalJobTonnes(j);
                  return (
                    <TableRow key={j.id}>
                      <TableCell className="whitespace-nowrap">{fmtDate(j.job_date)}</TableCell>
                      <TableCell className="font-mono text-sm">{j.job_number}</TableCell>
                      <TableCell>{j.site ?? "-"}</TableCell>
                      <TableCell>{historicalJobDescription({ ...j, site: null }) || "-"}</TableCell>
                      <TableCell className="font-mono text-sm">{j.order_no ?? "-"}</TableCell>
                      <TableCell className="text-right tabular-nums">{tonnes == null ? "-" : tonnes.toFixed(3)}</TableCell>
                      <TableCell className="text-right tabular-nums">{j.net == null ? "-" : money(j.net)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <dl className="ml-auto grid w-64 grid-cols-2 gap-y-1 text-sm">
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
