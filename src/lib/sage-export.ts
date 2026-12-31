/**
 * Sage 50 CSV export. Every decision (which invoices may go, which codes each line
 * carries) comes from the shared server-side readiness check; this file only turns
 * its rows into a file and records what happened.
 */
import { supabase } from "@/integrations/supabase/client";
import type { SageReadiness, SageRow } from "../../supabase/functions/_shared/sage-readiness";

export type { SageReadiness, SageProblem, SageRow } from "../../supabase/functions/_shared/sage-readiness";

export const SAGE_CSV_HEADER = [
  "Type", "Account Reference", "Nominal A/C Ref", "Department Code", "Date",
  "Reference", "Details", "Net Amount", "Tax Code", "Tax Amount",
] as const;

const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** Sage 50 "Audit Trail Transactions" import file: one row per invoice line. */
export function sageCsvFromRows(rows: SageRow[]): string {
  const out = [SAGE_CSV_HEADER.map(esc).join(",")];
  for (const r of rows) {
    out.push([r.type, r.account_ref, r.nominal_code, r.department, r.date, r.reference, r.details, r.net, r.tax_code, r.tax].map(esc).join(","));
  }
  return out.join("\r\n");
}

/** Only invoices that passed the readiness check are exported; the rest are listed with their reasons. */
export function splitReadiness(results: SageReadiness[]) {
  const ready = results.filter((r) => r.ready && r.rows.length > 0);
  const blocked = results.filter((r) => !(r.ready && r.rows.length > 0));
  return { ready, blocked, rows: ready.flatMap((r) => r.rows) };
}

export const sageExportedLogMessage = (invoiceNumber: string, fileName: string) =>
  `Sage 50 CSV file ${fileName} downloaded for ${invoiceNumber}. Nothing has been sent to Sage: the file still needs importing in Sage 50 (File > Import > Audit Trail Transactions), then mark the invoice as synced.`;

export const sageBlockedLogMessage = (r: SageReadiness) =>
  `Not exported to Sage 50 CSV: ${r.problems.map((p) => p.message).join(" ")}`;

/** Asks the server which invoices are ready. Read-only. */
export async function fetchSageReadiness(invoiceIds: string[]): Promise<SageReadiness[]> {
  const ids = Array.from(new Set(invoiceIds));
  const out: SageReadiness[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.functions.invoke("sage-invoice-readiness", { body: { invoice_ids: ids.slice(i, i + 200) } });
    if (error) throw new Error(error.message || "The Sage readiness check could not be run");
    if ((data as any)?.error) throw new Error(typeof (data as any).error === "string" ? (data as any).error : "The Sage readiness check could not be run");
    out.push(...(((data as any)?.results ?? []) as SageReadiness[]));
  }
  return out;
}

function download(filename: string, csv: string) {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface SageExportOutcome { fileName: string | null; exported: SageReadiness[]; blocked: SageReadiness[] }

/**
 * Runs the readiness check, downloads a CSV of the invoices that pass and records each one
 * in the accounting sync log. Invoices that fail are returned with their reasons and never exported.
 */
export async function exportInvoicesToSageCsv(invoiceIds: string[], fileName: string, opts: { logBlocked?: boolean } = {}): Promise<SageExportOutcome> {
  const { ready, blocked, rows } = splitReadiness(await fetchSageReadiness(invoiceIds));
  const sb = supabase as any;
  if (ready.length) {
    download(fileName, sageCsvFromRows(rows));
    const now = new Date().toISOString();
    await sb.from("invoices").update({ accounting_sync_status: "pending", accounting_synced_at: now }).in("id", ready.map((r) => r.invoice_id));
    await sb.from("accounting_sync_log").insert(ready.map((r) => ({
      invoice_id: r.invoice_id, entity_id: r.invoice_id, entity_type: "invoice", provider: "sage50", direction: "push", status: "pending",
      message: sageExportedLogMessage(r.invoice_number, fileName),
      payload: { file: fileName, account_ref: r.rows[0]?.account_ref, lines: r.rows.length, method: "csv_download" },
    })));
  }
  if (opts.logBlocked && blocked.length) {
    await sb.from("accounting_sync_log").insert(blocked.filter((r) => r.customer_id !== null || r.invoice_number).map((r) => ({
      invoice_id: r.invoice_id, entity_id: r.invoice_id, entity_type: "invoice", provider: "sage50", direction: "push", status: "error",
      message: sageBlockedLogMessage(r), payload: { problems: r.problems.map((p) => p.code), method: "csv_download" },
    })));
  }
  return { fileName: ready.length ? fileName : null, exported: ready, blocked };
}
