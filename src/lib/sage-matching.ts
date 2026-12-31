/**
 * Pure helpers for the Sage 50 setup screens: reading uploaded Sage lists, suggesting a
 * Sage account for a portal customer, and validating a chosen reference. Suggestions are
 * only ever suggestions: a person confirms each match before anything is saved.
 */

export const SAGE_REF_MAX = 8;
export const SAGE_NOMINAL_MAX = 8;
export const TAX_CODE_PATTERN = /^T[0-9]{1,2}$/;

export const VAT_TREATMENTS = [
  { value: "standard", label: "Standard rated" },
  { value: "reduced", label: "Reduced rated" },
  { value: "zero", label: "Zero rated" },
  { value: "exempt", label: "Exempt" },
  { value: "outside_scope", label: "Outside the scope of VAT" },
  { value: "reverse_charge", label: "Reverse charge" },
] as const;

export interface SageAccount { account_ref: string; name: string; is_active: boolean }
export interface MatchCustomer { id: string; customer_name: string; customer_code?: string | null; data_hub_customer?: string | null; is_active?: boolean }

/* ---------- names ---------- */

const SUFFIXES = new Set(["ltd", "limited", "plc", "llp", "lp", "the", "co", "company", "uk", "inc", "group", "holdings"]);

/** Lower-cased name without punctuation or company suffixes, for comparing like with like. */
export function normaliseName(v: unknown): string {
  const words = String(v ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !SUFFIXES.has(w));
  return (kept.length ? kept : words).join(" ");
}

const bigrams = (s: string) => {
  const t = s.replace(/ /g, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
};

/** 0 to 1: how alike two normalised names are (Dice coefficient on letter pairs). */
export function nameSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a), B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const x of A) if (B.has(x)) both++;
  return Math.min(0.99, (2 * both) / (A.size + B.size));
}

/* ---------- suggestions ---------- */

export type SuggestionReason = "code" | "name" | "similar";
export interface SageSuggestion { account: SageAccount; reason: SuggestionReason; score: number }
export const SUGGESTION_LABEL: Record<SuggestionReason, string> = {
  code: "Same code as the portal customer code",
  name: "Same name",
  similar: "Similar name",
};

/** Best active Sage account for a customer: exact code, then exact name, then a similar name. Never saved automatically. */
export function suggestSageAccount(customer: MatchCustomer, accounts: SageAccount[], minSimilarity = 0.8): SageSuggestion | null {
  const active = accounts.filter((a) => a.is_active);
  const code = String(customer.customer_code ?? "").trim().toUpperCase();
  const byCode = code ? active.find((a) => a.account_ref === code) : undefined;
  if (byCode) return { account: byCode, reason: "code", score: 1 };
  const names = [normaliseName(customer.customer_name), normaliseName(customer.data_hub_customer)].filter(Boolean);
  let best: SageSuggestion | null = null;
  for (const a of active) {
    const n = normaliseName(a.name);
    if (!n) continue;
    for (const name of names) {
      const score = nameSimilarity(name, n);
      if (score >= minSimilarity && (!best || score > best.score)) best = { account: a, reason: score === 1 ? "name" : "similar", score };
    }
  }
  return best;
}

/** A reference a person typed or picked: 1 to 8 characters and an active Sage account. */
export function validateSageRef(input: unknown, accounts: SageAccount[]): { ok: boolean; ref: string; error: string | null } {
  const ref = String(input ?? "").trim().toUpperCase();
  if (!ref) return { ok: false, ref, error: "Enter a Sage account reference." };
  if (ref.length > SAGE_REF_MAX) return { ok: false, ref, error: `A Sage account reference is at most ${SAGE_REF_MAX} characters.` };
  const account = accounts.find((a) => a.account_ref === ref);
  if (!account) return { ok: false, ref, error: `${ref} is not in the Sage account list.` };
  if (!account.is_active) return { ok: false, ref, error: `${ref} is marked inactive in the Sage account list.` };
  return { ok: true, ref, error: null };
}

/** Sage references saved against more than one customer, with those customers' ids. */
export function sharedSageRefs(finance: { customer_id: string; accounting_customer_ref: string | null }[]): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const f of finance) {
    const ref = String(f.accounting_customer_ref ?? "").trim().toUpperCase();
    if (ref) by.set(ref, [...(by.get(ref) ?? []), f.customer_id]);
  }
  return new Map([...by].filter(([, ids]) => ids.length > 1));
}

/* ---------- job customer names ---------- */

export interface ActivityRow { source: string; customer_name: string | null; account_code: string | null; customer_id: string | null; jobs: number; last_date: string | null }
export interface CustomerActivity { jobs: number; invoices: number; lastDate: string | null }
export interface UnlinkedJobName { name: string; sources: string[]; jobs: number; lastDate: string | null; nearest: { customer: MatchCustomer; score: number } | null }

const keyOf = (v: unknown) => String(v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

/**
 * Links recent job customer names to billing customers the way invoicing does (account code,
 * then exact name or Data Hub name), and lists the names that link to nobody, each with the
 * nearest billing customer for information only.
 */
export function linkActivity(rows: ActivityRow[], customers: MatchCustomer[], minNearest = 0.7): { byCustomer: Map<string, CustomerActivity>; unlinked: UnlinkedJobName[] } {
  const byCode = new Map<string, MatchCustomer>(), byName = new Map<string, MatchCustomer>();
  const active = customers.filter((c) => c.is_active !== false);
  for (const c of active) {
    if (c.customer_code) byCode.set(keyOf(c.customer_code), c);
    byName.set(keyOf(c.customer_name), c);
    if (c.data_hub_customer) byName.set(keyOf(c.data_hub_customer), c);
  }
  const byCustomer = new Map<string, CustomerActivity>();
  const bump = (id: string, jobs: number, invoices: number, date: string | null) => {
    const cur = byCustomer.get(id) ?? { jobs: 0, invoices: 0, lastDate: null };
    byCustomer.set(id, { jobs: cur.jobs + jobs, invoices: cur.invoices + invoices, lastDate: later(cur.lastDate, date) });
  };
  const loose = new Map<string, UnlinkedJobName>();
  for (const r of rows) {
    const n = Number(r.jobs) || 0;
    if (r.source === "invoice") { if (r.customer_id) bump(r.customer_id, 0, n, r.last_date); continue; }
    const c = (r.account_code && byCode.get(keyOf(r.account_code))) || byName.get(keyOf(r.customer_name));
    if (c) { bump(c.id, n, 0, r.last_date); continue; }
    const k = keyOf(r.customer_name);
    if (!k) continue;
    const cur = loose.get(k) ?? { name: String(r.customer_name).trim(), sources: [], jobs: 0, lastDate: null, nearest: null };
    loose.set(k, { ...cur, sources: Array.from(new Set([...cur.sources, r.source])), jobs: cur.jobs + n, lastDate: later(cur.lastDate, r.last_date) });
  }
  const index = active.map((c) => ({ c, names: [normaliseName(c.customer_name), normaliseName(c.data_hub_customer)].filter(Boolean) }));
  const unlinked = [...loose.values()].map((u) => {
    const name = normaliseName(u.name);
    let nearest: UnlinkedJobName["nearest"] = null;
    for (const { c, names } of index) for (const n of names) {
      const score = nameSimilarity(name, n);
      if (score >= minNearest && (!nearest || score > nearest.score)) nearest = { customer: c, score };
    }
    return { ...u, nearest };
  }).sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name));
  return { byCustomer, unlinked };
}

/* ---------- uploaded Sage lists ---------- */

export function parseCsv(textIn: string): string[][] {
  const text = textIn.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

export type SageListKind = "accounts" | "nominals";
const KEY_HEADERS: Record<SageListKind, string[]> = {
  accounts: ["a/c", "a/c ref", "account reference", "account ref", "account", "ref", "reference", "customer ref", "customer account"],
  nominals: ["n/c", "nominal code", "nominal", "nominal a/c ref", "code", "account", "a/c"],
};
const NAME_HEADERS = ["name", "company name", "account name", "customer name", "description", "nominal name"];

export interface SageListRow { line: number; key: string; name: string; error: string | null }

/** Reads a Sage export (account list or nominal list). Uses the header row when it recognises one, else the first two columns. */
export function parseSageList(text: string, kind: SageListKind): { rows: SageListRow[]; usedHeader: boolean } {
  const cells = parseCsv(text);
  if (!cells.length) return { rows: [], usedHeader: false };
  const head = cells[0].map((h) => h.toLowerCase().replace(/\s+/g, " "));
  let keyCol = head.findIndex((h) => KEY_HEADERS[kind].includes(h));
  let nameCol = head.findIndex((h) => NAME_HEADERS.includes(h));
  const usedHeader = keyCol >= 0;
  if (!usedHeader) { keyCol = 0; nameCol = 1; }
  const max = kind === "accounts" ? SAGE_REF_MAX : SAGE_NOMINAL_MAX;
  const what = kind === "accounts" ? "Account reference" : "Nominal code";
  const seen = new Set<string>();
  const rows = cells.slice(usedHeader ? 1 : 0).map((r, i) => {
    const raw = (r[keyCol] ?? "").trim();
    const key = kind === "accounts" ? raw.toUpperCase() : raw;
    const name = nameCol >= 0 ? (r[nameCol] ?? "").trim() : "";
    let error: string | null = null;
    if (!key) error = `${what} is blank`;
    else if (key.length > max) error = `${what} is longer than ${max} characters`;
    else if (seen.has(key)) error = `${what} appears more than once in the file`;
    if (!error) seen.add(key);
    return { line: i + (usedHeader ? 2 : 1), key, name, error };
  });
  return { rows, usedHeader };
}

export type UploadStatus = "new" | "changed" | "unchanged" | "invalid";
export interface UploadPreviewRow extends SageListRow { status: UploadStatus; previousName: string | null }

/** What an upload would do, before anything is saved. Only touches the Sage lists, never portal customers. */
export function previewSageUpload(rows: SageListRow[], existing: { key: string; name: string; is_active: boolean }[]) {
  const by = new Map(existing.map((e) => [e.key, e]));
  const preview: UploadPreviewRow[] = rows.map((r) => {
    if (r.error) return { ...r, status: "invalid", previousName: null };
    const cur = by.get(r.key);
    if (!cur) return { ...r, status: "new", previousName: null };
    const changed = cur.name !== r.name || !cur.is_active;
    return { ...r, status: changed ? "changed" : "unchanged", previousName: cur.name };
  });
  const inFile = new Set(preview.filter((p) => p.status !== "invalid").map((p) => p.key));
  const notInFile = existing.filter((e) => e.is_active && !inFile.has(e.key)).map((e) => e.key);
  const count = (s: UploadStatus) => preview.filter((p) => p.status === s).length;
  return { preview, notInFile, counts: { new: count("new"), changed: count("changed"), unchanged: count("unchanged"), invalid: count("invalid") } };
}

/** Checks one charge mapping row before saving; blank codes are allowed and simply block export later. */
export function validateChargeMapping(m: { nominal_code: string | null; department: number | string | null; tax_code: string | null }, nominals: { code: string; is_active: boolean }[]): string | null {
  const nominal = String(m.nominal_code ?? "").trim();
  if (nominal) {
    if (nominal.length > SAGE_NOMINAL_MAX) return `Nominal code is at most ${SAGE_NOMINAL_MAX} characters.`;
    const n = nominals.find((x) => x.code === nominal);
    if (!n) return `Nominal code ${nominal} is not in the Sage nominal code list.`;
    if (!n.is_active) return `Nominal code ${nominal} is marked inactive.`;
  }
  if (m.department !== null && m.department !== "") {
    const d = Number(m.department);
    if (!Number.isInteger(d) || d < 0 || d > 999) return "Department must be a whole number from 0 to 999.";
  }
  const tax = String(m.tax_code ?? "").trim();
  if (tax && !TAX_CODE_PATTERN.test(tax)) return "Sage tax code must be T0 to T99.";
  return null;
}
