import { useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  detectInvoiceFileSource,
  hasInvoiceColumn,
  invoicePairsFromRows,
  sourceLabel,
} from "@/lib/historical-invoices";

const CHUNK = 2000;

interface Result {
  file: string;
  source: string;
  received: number;
  updated: number;
  unchanged: number;
  notFound: number;
}

/**
 * Historical invoice numbers: fills the invoice number on jobs already in the
 * portal from a Skiptrak or Midweigh export. Never adds or changes anything else.
 */
export function InvoiceNumberUpload({ canUpload, onDone }: { canUpload: boolean; onDone?: () => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const handle = async (file: File) => {
    setResult(null);
    setBusy("Reading file…");
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
      const headers = rows.length ? Object.keys(rows[0]) : [];
      const source = detectInvoiceFileSource(headers);
      if (!source) throw new Error("This doesn't look like a Skiptrak or Midweigh export.");
      if (!hasInvoiceColumn(headers)) throw new Error("The file has no INV (invoice number) column.");

      const pairs = invoicePairsFromRows(rows, source);
      const totals = { received: 0, matched: 0, updated: 0, not_found: 0 };
      for (let i = 0; i < pairs.length; i += CHUNK) {
        setBusy(`Matching invoice numbers… ${Math.min(i + CHUNK, pairs.length).toLocaleString()} of ${pairs.length.toLocaleString()}`);
        const { data, error } = await (supabase as any).rpc("apply_job_invoice_numbers", {
          _source: source,
          _rows: pairs.slice(i, i + CHUNK),
        });
        if (error) throw error;
        for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += Number(data?.[k] ?? 0);
      }
      setResult({
        file: file.name,
        source,
        received: totals.received,
        updated: totals.updated,
        unchanged: totals.matched - totals.updated,
        notFound: totals.not_found,
      });
      onDone?.();
    } catch (e: any) {
      toast({ title: "Invoice numbers not applied", description: e?.message ?? "Please try again.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Historical invoice numbers</CardTitle>
        <CardDescription>
          Upload a Skiptrak or Midweigh export that includes the INV column. Invoice numbers are added to jobs already
          in the portal — no new jobs are created and nothing else on a job is changed.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input
          type="file"
          accept=".xlsx,.xls"
          aria-label="Historical invoice numbers file"
          disabled={!canUpload || busy !== null}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            e.currentTarget.value = "";
            void handle(file);
          }}
        />
        {busy && <p className="text-sm text-muted-foreground" role="status">{busy}</p>}
        {result && (
          <p className="text-sm" role="status" data-testid="invoice-upload-result">
            {sourceLabel(result.source)} · {result.file}: {result.received.toLocaleString()} jobs with an invoice number
            — {result.updated.toLocaleString()} updated, {result.unchanged.toLocaleString()} already recorded,{" "}
            {result.notFound.toLocaleString()} not in the portal (not added).
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default InvoiceNumberUpload;
