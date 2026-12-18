// Paid status for Sage (historical) invoices, keyed by invoice number.
// Only invoices recorded as paid carry an entry; no entry means "not recorded as paid", never "overdue".
import { supabase } from "@/integrations/supabase/client";

export interface InvoicePayment {
  invoice_number: string;
  paid_on: string;
  note: string | null;
}

const CHUNK = 200;

export async function fetchInvoicePayments(invoiceNumbers: string[]): Promise<Map<string, InvoicePayment>> {
  const numbers = Array.from(new Set(invoiceNumbers.filter(Boolean)));
  const found = new Map<string, InvoicePayment>();
  for (let i = 0; i < numbers.length; i += CHUNK) {
    const { data, error } = await supabase
      .from("historical_invoice_payments")
      .select("invoice_number, paid_on, note")
      .in("invoice_number", numbers.slice(i, i + CHUNK));
    if (error) throw error;
    for (const row of data ?? []) found.set(row.invoice_number, row);
  }
  return found;
}

export async function markInvoicePaid(invoiceNumber: string, paidOn: string, note?: string | null) {
  const { data: auth } = await supabase.auth.getUser();
  const { error } = await supabase.from("historical_invoice_payments").upsert(
    { invoice_number: invoiceNumber, paid_on: paidOn, note: note?.trim() || null, recorded_by: auth.user?.id ?? null, updated_at: new Date().toISOString() },
    { onConflict: "invoice_number" },
  );
  if (error) throw error;
}

export async function markInvoiceNotPaid(invoiceNumber: string) {
  const { error } = await supabase.from("historical_invoice_payments").delete().eq("invoice_number", invoiceNumber);
  if (error) throw error;
}
