/**
 * Sage 50 export readiness — the one place that decides whether an invoice may be
 * exported and which Sage codes each line carries. Pure and read-only: the
 * sage-invoice-readiness function loads the records and calls checkInvoice.
 * Nothing here guesses a code: a missing account, nominal or tax code blocks.
 */

export const SAGE_LIMITS = { accountRef: 8, nominalCode: 8, reference: 30, details: 60, departmentMax: 999 } as const;

export interface SageInvoice {
  id: string;
  invoice_number: string | null;
  customer_id: string | null;
  status: string | null;
  issue_date: string | null;
  purchase_order: string | null;
  net_total: number | string | null;
  vat_total: number | string | null;
  gross_total: number | string | null;
  zero_price_reason?: string | null;
}
export interface SageInvoiceLine {
  id?: string | null;
  invoice_id?: string | null;
  sort_order?: number | null;
  description: string | null;
  net_amount: number | string | null;
  vat_rate: number | string | null;
  vat_amount: number | string | null;
  nominal_code?: string | null;
  charge_type?: string | null;
  vat_treatment?: string | null;
}
export interface SageFinanceDetails {
  customer_id: string;
  finance_contact_name?: string | null;
  finance_contact_email?: string | null;
  billing_address_line1?: string | null;
  billing_postcode?: string | null;
  po_required?: boolean | null;
  accounting_customer_ref?: string | null;
}
export interface SageContext {
  accounts: { account_ref: string; is_active: boolean }[];
  nominals: { code: string; is_active: boolean }[];
  chargeMappings: { charge_type: string; label?: string | null; nominal_code: string | null; department: number | null; tax_code: string | null }[];
  vatMappings: { vat_treatment: string; vat_rate: number | string; tax_code: string; is_active?: boolean | null }[];
}
export interface SageProblem {
  code: string;
  /** Plain-English reason shown to finance staff. */
  message: string;
  /** In-app path that fixes it. */
  fix: string;
  fixLabel: string;
}
export interface SageRow {
  type: "SI";
  account_ref: string;
  nominal_code: string;
  department: string;
  date: string;
  reference: string;
  details: string;
  net: string;
  tax_code: string;
  tax: string;
}
export interface SageReadiness {
  invoice_id: string;
  invoice_number: string;
  customer_id: string | null;
  ready: boolean;
  problems: SageProblem[];
  /** One row per invoice line; empty unless ready. */
  rows: SageRow[];
}

const text = (v: unknown) => String(v ?? "").trim();
const pennies = (v: unknown) => Math.round((Number(v) || 0) * 100 + Number.EPSILON);
const pounds = (p: number) => (p / 100).toFixed(2);
const TAX_CODE = /^T[0-9]{1,2}$/;

/** YYYY-MM-DD to DD/MM/YYYY without any timezone conversion. */
export function sageDate(iso: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(iso));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

/** Details are cut to Sage's 60 characters; line breaks become spaces. */
export function sageDetails(description: string | null | undefined): string {
  return text(description).replace(/\s+/g, " ").slice(0, SAGE_LIMITS.details);
}

export const fixLinks = {
  invoice: (id: string) => `/finance?tab=invoices&invoice=${id}`,
  match: (customerId: string | null) => `/finance?tab=sage-match${customerId ? `&customer=${customerId}` : ""}`,
  financeDetails: (customerId: string | null) => `/finance?tab=sage-match${customerId ? `&customer=${customerId}&details=1` : ""}`,
  mapping: () => "/finance?tab=settings&section=sage",
};

function resolveNominal(line: SageInvoiceLine, ctx: SageContext, n: number, invoiceId: string): { nominal: string | null; department: number; problem: SageProblem | null } {
  const active = new Set(ctx.nominals.filter((x) => x.is_active).map((x) => x.code));
  const known = new Set(ctx.nominals.map((x) => x.code));
  const mapping = text(line.charge_type) ? ctx.chargeMappings.find((m) => m.charge_type === text(line.charge_type)) ?? null : null;
  const department = mapping?.department ?? 0;
  const own = text(line.nominal_code);
  const candidate = own || text(mapping?.nominal_code);
  const where = own ? `nominal code ${own}` : `nominal code ${candidate} (from the ${mapping?.label || text(line.charge_type)} charge mapping)`;
  const bad = (code: string, message: string, fix: string, fixLabel: string) => ({ nominal: null, department, problem: { code, message, fix, fixLabel } });

  if (!candidate) {
    if (!text(line.charge_type)) return bad("line_no_nominal", `Line ${n} has no nominal code and no charge type, so Sage would not know which nominal account to post it to.`, fixLinks.invoice(invoiceId), "Set the charge type on the invoice");
    if (!mapping) return bad("line_no_nominal", `Line ${n} uses charge type "${text(line.charge_type)}", which is not in the Sage charge mapping.`, fixLinks.mapping(), "Open Sage mapping");
    return bad("line_no_nominal", `Line ${n} is ${mapping.label || mapping.charge_type}, which has no nominal code in the Sage charge mapping yet.`, fixLinks.mapping(), "Open Sage mapping");
  }
  if (candidate.length > SAGE_LIMITS.nominalCode) return bad("nominal_too_long", `Line ${n}: ${where} is longer than Sage's ${SAGE_LIMITS.nominalCode} characters.`, fixLinks.mapping(), "Open Sage mapping");
  if (!known.has(candidate)) return bad("nominal_unknown", `Line ${n}: ${where} is not in the Sage nominal code list.`, fixLinks.mapping(), "Open Sage mapping");
  if (!active.has(candidate)) return bad("nominal_inactive", `Line ${n}: ${where} is marked inactive in the Sage nominal code list.`, fixLinks.mapping(), "Open Sage mapping");
  return { nominal: candidate, department, problem: null };
}

function resolveTaxCode(line: SageInvoiceLine, ctx: SageContext, n: number): { taxCode: string | null; problem: SageProblem | null } {
  const rate = Number(line.vat_rate);
  const treatment = text(line.vat_treatment);
  const bad = (code: string, message: string) => ({ taxCode: null, problem: { code, message, fix: fixLinks.mapping(), fixLabel: "Open Sage mapping" } });
  if (line.vat_rate === null || line.vat_rate === undefined || line.vat_rate === "" || !Number.isFinite(rate)) return bad("line_no_tax_code", `Line ${n} has no VAT rate, so no Sage tax code can be found.`);
  const candidates = ctx.vatMappings.filter((m) => m.is_active !== false && Number(m.vat_rate) === rate && (!treatment || m.vat_treatment === treatment) && TAX_CODE.test(text(m.tax_code)));
  const codes = Array.from(new Set(candidates.map((m) => text(m.tax_code))));
  const mapping = text(line.charge_type) ? ctx.chargeMappings.find((m) => m.charge_type === text(line.charge_type)) ?? null : null;
  const chargeTax = text(mapping?.tax_code);
  const label = `${rate}% VAT${treatment ? ` (${treatment.replace(/_/g, " ")})` : ""}`;
  if (!codes.length) return bad("line_no_tax_code", `Line ${n} is ${label}, which has no Sage tax code in the VAT mapping yet.`);
  if (codes.length > 1) {
    if (chargeTax && codes.includes(chargeTax)) return { taxCode: chargeTax, problem: null };
    return bad("line_tax_code_ambiguous", `Line ${n} is ${label}, which matches more than one Sage tax code (${codes.join(", ")}). Set the tax code on the charge type so the right one is used.`);
  }
  if (chargeTax && chargeTax !== codes[0]) return bad("line_tax_code_conflict", `Line ${n}: the VAT mapping gives ${codes[0]} for ${label}, but the ${mapping?.label || text(line.charge_type)} charge mapping says ${chargeTax}.`);
  return { taxCode: codes[0], problem: null };
}

/** Every blocking problem for one invoice, and its Sage rows when there are none. */
export function checkInvoice(invoice: SageInvoice, lines: SageInvoiceLine[], finance: SageFinanceDetails | null | undefined, ctx: SageContext): SageReadiness {
  const problems: SageProblem[] = [];
  const add = (code: string, message: string, fix: string, fixLabel: string) => problems.push({ code, message, fix, fixLabel });
  const number = text(invoice.invoice_number);
  const inv = fixLinks.invoice(invoice.id);
  const status = text(invoice.status);

  if (status === "draft") add("status_draft", "The invoice is still a draft. Only issued invoices can go to Sage.", inv, "Open the invoice");
  if (status === "cancelled") add("status_cancelled", "The invoice is cancelled, so it must not be exported to Sage.", inv, "Open the invoice");

  if (!number) add("invoice_number_missing", "The invoice has no invoice number.", inv, "Open the invoice");
  else if (number.length > SAGE_LIMITS.reference) add("invoice_number_too_long", `Invoice number ${number} is longer than Sage's ${SAGE_LIMITS.reference}-character reference.`, inv, "Open the invoice");

  const date = sageDate(invoice.issue_date);
  if (!date) add("issue_date_missing", "The invoice has no issue date.", inv, "Open the invoice");

  const ref = text(finance?.accounting_customer_ref).toUpperCase();
  const account = ref ? ctx.accounts.find((a) => a.account_ref === ref) ?? null : null;
  if (!ref) add("sage_ref_missing", "The customer has no confirmed Sage account reference.", fixLinks.match(invoice.customer_id), "Match this customer to Sage");
  else if (ref.length > SAGE_LIMITS.accountRef) add("sage_ref_too_long", `Sage account reference ${ref} is longer than Sage's ${SAGE_LIMITS.accountRef} characters.`, fixLinks.match(invoice.customer_id), "Match this customer to Sage");
  else if (!account) add("sage_ref_unknown", `Sage account reference ${ref} is not in the Sage account list.`, fixLinks.match(invoice.customer_id), "Match this customer to Sage");
  else if (!account.is_active) add("sage_ref_inactive", `Sage account ${ref} is marked inactive in the Sage account list.`, fixLinks.match(invoice.customer_id), "Match this customer to Sage");

  const details = fixLinks.financeDetails(invoice.customer_id);
  if (!text(finance?.finance_contact_name) && !text(finance?.finance_contact_email)) add("finance_contact_missing", "The customer has no finance contact.", details, "Add finance details");
  if (!text(finance?.billing_address_line1) || !text(finance?.billing_postcode)) add("billing_address_missing", "The customer's billing address is incomplete (first line and postcode are needed).", details, "Add finance details");
  if (finance?.po_required && !text(invoice.purchase_order)) add("po_missing", "This customer requires a PO number and the invoice has none.", inv, "Open the invoice");

  const netLines = lines.reduce((s, l) => s + pennies(l.net_amount), 0);
  const vatLines = lines.reduce((s, l) => s + pennies(l.vat_amount), 0);
  const net = pennies(invoice.net_total), vat = pennies(invoice.vat_total), gross = pennies(invoice.gross_total);
  if (!lines.length) add("no_lines", "The invoice has no lines.", inv, "Open the invoice");
  else {
    if (netLines !== net) add("totals_net", `The invoice net total (£${pounds(net)}) does not equal its lines (£${pounds(netLines)}).`, inv, "Open the invoice");
    if (vatLines !== vat) add("totals_vat", `The invoice VAT total (£${pounds(vat)}) does not equal its lines (£${pounds(vatLines)}).`, inv, "Open the invoice");
    if (net + vat !== gross) add("totals_gross", `The invoice total (£${pounds(gross)}) is not net plus VAT (£${pounds(net + vat)}).`, inv, "Open the invoice");
  }
  if (gross === 0 && !text(invoice.zero_price_reason)) add("zero_value_no_reason", "The invoice is for £0.00 and no reason has been recorded.", inv, "Open the invoice");

  const rows: SageRow[] = [];
  const ordered = [...lines].sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
  ordered.forEach((line, i) => {
    const nominal = resolveNominal(line, ctx, i + 1, invoice.id);
    if (nominal.problem) problems.push(nominal.problem);
    const tax = resolveTaxCode(line, ctx, i + 1);
    if (tax.problem) problems.push(tax.problem);
    if (nominal.department < 0 || nominal.department > SAGE_LIMITS.departmentMax) add("department_invalid", `Line ${i + 1}: department ${nominal.department} is outside Sage's 0 to ${SAGE_LIMITS.departmentMax}.`, fixLinks.mapping(), "Open Sage mapping");
    rows.push({
      type: "SI", account_ref: ref, nominal_code: nominal.nominal ?? "", department: String(nominal.department),
      date: date ?? "", reference: number, details: sageDetails(line.description),
      net: pounds(pennies(line.net_amount)), tax_code: tax.taxCode ?? "", tax: pounds(pennies(line.vat_amount)),
    });
  });

  const ready = problems.length === 0;
  return { invoice_id: invoice.id, invoice_number: number, customer_id: invoice.customer_id, ready, problems, rows: ready ? rows : [] };
}
