// Read-only Sage 50 readiness check. Both export buttons call this; it never writes.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { checkInvoice, type SageContext } from "../_shared/sage-readiness.ts";

const json = (p: unknown, status = 200) =>
  new Response(JSON.stringify(p), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Body = z.object({ invoice_ids: z.array(z.string().uuid()).min(1).max(200) });

// deno-lint-ignore no-explicit-any
async function readAll(build: (from: number, to: number) => any): Promise<any[]> {
  const out: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) return out;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    // Runs as the signed-in user, so the finance row-level rules apply to every read.
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user }, error: authError } = await sb.auth.getUser();
    if (authError || !user) return json({ error: "Not signed in" }, 401);
    const { data: allowed, error: roleError } = await sb.rpc("is_finance_user", { _user_id: user.id });
    if (roleError || !allowed) return json({ error: "Finance access required" }, 403);

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
    const ids = Array.from(new Set(parsed.data.invoice_ids));

    const invoices = await readAll((f, t) => sb.from("invoices")
      .select("id, invoice_number, customer_id, status, issue_date, purchase_order, net_total, vat_total, gross_total, zero_price_reason")
      .in("id", ids).order("id").range(f, t));
    const customerIds = Array.from(new Set(invoices.map((i) => i.customer_id).filter(Boolean)));
    const [lines, finance, accounts, nominals, chargeMappings, vatMappings] = await Promise.all([
      readAll((f, t) => sb.from("invoice_line_items")
        .select("id, invoice_id, sort_order, description, net_amount, vat_rate, vat_amount, nominal_code, charge_type, vat_treatment")
        .in("invoice_id", ids).order("id").range(f, t)),
      customerIds.length
        ? readAll((f, t) => sb.from("customer_finance_details")
          .select("customer_id, finance_contact_name, finance_contact_email, billing_address_line1, billing_postcode, po_required, accounting_customer_ref")
          .in("customer_id", customerIds).order("customer_id").range(f, t))
        : Promise.resolve([]),
      readAll((f, t) => sb.from("sage_accounts").select("account_ref, is_active").order("account_ref").range(f, t)),
      readAll((f, t) => sb.from("sage_nominal_codes").select("code, is_active").order("code").range(f, t)),
      readAll((f, t) => sb.from("sage_charge_mappings").select("charge_type, label, nominal_code, department, tax_code").order("charge_type").range(f, t)),
      readAll((f, t) => sb.from("sage_vat_mappings").select("vat_treatment, vat_rate, tax_code, is_active").order("id").range(f, t)),
    ]);

    const ctx: SageContext = { accounts, nominals, chargeMappings, vatMappings };
    const financeBy = new Map(finance.map((f) => [f.customer_id, f]));
    const linesBy = new Map<string, typeof lines>();
    for (const l of lines) linesBy.set(l.invoice_id, [...(linesBy.get(l.invoice_id) ?? []), l]);
    const byId = new Map(invoices.map((i) => [i.id, i]));

    const results = ids.map((id) => {
      const invoice = byId.get(id);
      if (!invoice) {
        return { invoice_id: id, invoice_number: "", customer_id: null, ready: false, rows: [],
          problems: [{ code: "not_found", message: "The invoice could not be found.", fix: "/finance?tab=invoices", fixLabel: "Open invoices" }] };
      }
      return checkInvoice(invoice, linesBy.get(id) ?? [], financeBy.get(invoice.customer_id) ?? null, ctx);
    });
    return json({ results });
  } catch (e) {
    console.error("sage-invoice-readiness", e);
    return json({ error: e instanceof Error ? e.message : "Readiness check failed" }, 500);
  }
});
