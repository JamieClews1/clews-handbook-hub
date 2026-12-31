import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Loader2, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import {
  useCanEditSageMappings, useSageAccounts, useSageChanges, useSageChargeMappings, useSageNominals, useSageVatMappings, useStaffNames, whenChanged,
  type SageChargeMappingRow,
} from "@/lib/sage-data";
import { SAGE_NOMINAL_MAX, SAGE_REF_MAX, TAX_CODE_PATTERN, VAT_TREATMENTS, validateChargeMapping } from "@/lib/sage-matching";
import { SageListUpload } from "./SageListUpload";

const sb = supabase as any;
const NONE = "__none";
const treatmentLabel = (v: string) => VAT_TREATMENTS.find((t) => t.value === v)?.label ?? v;

function ChargeRow({ row, nominals, canEdit, names, onSaved }: { row: SageChargeMappingRow; nominals: { code: string; name: string; is_active: boolean }[]; canEdit: boolean; names?: Record<string, string>; onSaved: () => void }) {
  const [nominal, setNominal] = useState(row.nominal_code ?? "");
  const [department, setDepartment] = useState(row.department === null ? "" : String(row.department));
  const [tax, setTax] = useState(row.tax_code ?? "");
  const [saving, setSaving] = useState(false);
  const dirty = nominal !== (row.nominal_code ?? "") || department !== (row.department === null ? "" : String(row.department)) || tax.trim().toUpperCase() !== (row.tax_code ?? "");
  const options = nominals.filter((n) => n.is_active || n.code === nominal);

  const save = async () => {
    const next = { nominal_code: nominal || null, department: department === "" ? null : Number(department), tax_code: tax.trim().toUpperCase() || null };
    const problem = validateChargeMapping(next, nominals);
    if (problem) return toast.error(problem);
    setSaving(true);
    const { error } = await sb.from("sage_charge_mappings").update(next).eq("id", row.id);
    setSaving(false);
    if (error) return toast.error("Could not save", { description: error.message });
    toast.success(`${row.label} mapping saved`);
    onSaved();
  };

  return (
    <TableRow>
      <TableCell className="font-medium">{row.label}</TableCell>
      <TableCell>
        <Select value={nominal || NONE} onValueChange={(v) => setNominal(v === NONE ? "" : v)} disabled={!canEdit}>
          <SelectTrigger className="w-64" aria-label={`Nominal code for ${row.label}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Not set</SelectItem>
            {options.map((n) => <SelectItem key={n.code} value={n.code}>{n.code}{n.name ? ` – ${n.name}` : ""}</SelectItem>)}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell>
        <Input className="w-24" inputMode="numeric" placeholder="Not set" aria-label={`Department for ${row.label}`} value={department} disabled={!canEdit}
          onChange={(e) => setDepartment(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))} />
      </TableCell>
      <TableCell>
        <Input className="w-24" placeholder="Not set" aria-label={`Sage tax code for ${row.label}`} value={tax} disabled={!canEdit} maxLength={3}
          onChange={(e) => setTax(e.target.value.toUpperCase())} />
      </TableCell>
      <TableCell className="text-sm text-muted-foreground">{whenChanged(row.updated_by ? row.updated_at : null, row.updated_by, names)}</TableCell>
      <TableCell className="text-right">
        {canEdit && <Button size="sm" onClick={save} disabled={!dirty || saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button>}
      </TableCell>
    </TableRow>
  );
}

function CodeList({ kind, canEdit }: { kind: "accounts" | "nominals"; canEdit: boolean }) {
  const qc = useQueryClient();
  const accounts = useSageAccounts();
  const nominals = useSageNominals();
  const q = kind === "accounts" ? accounts : nominals;
  const table = kind === "accounts" ? "sage_accounts" : "sage_nominal_codes";
  const keyCol = kind === "accounts" ? "account_ref" : "code";
  const max = kind === "accounts" ? SAGE_REF_MAX : SAGE_NOMINAL_MAX;
  const what = kind === "accounts" ? "Account reference" : "Nominal code";
  const rows = useMemo(() => ((q.data ?? []) as any[]).map((r) => ({ id: r.id as string, key: r[keyCol] as string, name: r.name as string, is_active: r.is_active as boolean, last_seen_at: r.last_seen_at as string | null })), [q.data, keyCol]);
  const [search, setSearch] = useState("");
  const [newKey, setNewKey] = useState("");
  const [newName, setNewName] = useState("");
  const [shown, setShown] = useState(50);
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s ? rows.filter((r) => r.key.toLowerCase().includes(s) || r.name.toLowerCase().includes(s)) : rows;
  }, [rows, search]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["sage"] });

  const add = async () => {
    const key = kind === "accounts" ? newKey.trim().toUpperCase() : newKey.trim();
    if (!key) return toast.error(`${what} is needed`);
    if (key.length > max) return toast.error(`${what} is at most ${max} characters`);
    if (rows.some((r) => r.key === key)) return toast.error(`${key} is already in the list`);
    const { error } = await sb.from(table).insert({ [keyCol]: key, name: newName.trim() });
    if (error) return toast.error("Could not add", { description: error.message });
    setNewKey(""); setNewName("");
    refresh();
  };
  const setActive = async (id: string, is_active: boolean) => {
    const { error } = await sb.from(table).update({ is_active }).eq("id", id);
    if (error) return toast.error("Could not save", { description: error.message });
    refresh();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-64" placeholder={`Search ${rows.length} ${kind === "accounts" ? "accounts" : "codes"}…`} value={search} onChange={(e) => { setSearch(e.target.value); setShown(50); }} />
        <span className="text-sm text-muted-foreground">{rows.filter((r) => r.is_active).length} active</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canEdit && (
            <>
              <Input className="w-36" placeholder={what} aria-label={`New ${what.toLowerCase()}`} maxLength={max} value={newKey} onChange={(e) => setNewKey(e.target.value)} />
              <Input className="w-48" placeholder="Name" aria-label="New name" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <Button variant="outline" size="sm" onClick={add}><Plus className="mr-2 h-4 w-4" /> Add</Button>
            </>
          )}
          <SageListUpload kind={kind} existing={rows} disabled={!canEdit} />
        </div>
      </div>
      {q.isLoading ? (
        <p className="flex items-center gap-2 p-4 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : q.isError ? (
        <p className="p-4 text-destructive">This list could not be loaded. Refresh the page to try again.</p>
      ) : rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-border p-6 text-muted-foreground">
          Nothing here yet. Export the {kind === "accounts" ? "customer account list" : "nominal code list"} from Sage 50 as a CSV file and upload it.
        </p>
      ) : (
        <div className="rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{what}</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Last seen in an upload</TableHead>
                <TableHead>Active</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.slice(0, shown).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.key}</TableCell>
                  <TableCell>{r.name || "—"}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{r.last_seen_at ? new Date(r.last_seen_at).toLocaleDateString("en-GB") : "Never (added by hand)"}</TableCell>
                  <TableCell><Switch checked={r.is_active} disabled={!canEdit} aria-label={`${r.key} active`} onCheckedChange={(v) => setActive(r.id, v)} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {filtered.length > shown && (
            <div className="border-t border-border p-2 text-center">
              <Button variant="ghost" size="sm" onClick={() => setShown((n) => n + 100)}>Show more ({filtered.length - shown} hidden)</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function VatMappings({ canEdit, names }: { canEdit: boolean; names?: Record<string, string> }) {
  const qc = useQueryClient();
  const vat = useSageVatMappings();
  const [treatment, setTreatment] = useState("");
  const [rate, setRate] = useState("");
  const [code, setCode] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["sage"] });

  const add = async () => {
    const r = Number(rate), c = code.trim().toUpperCase();
    if (!treatment) return toast.error("Choose the VAT treatment");
    if (rate === "" || !Number.isFinite(r) || r < 0 || r > 100) return toast.error("Enter the VAT rate as a percentage, for example 20");
    if (!TAX_CODE_PATTERN.test(c)) return toast.error("Sage tax code must be T0 to T99");
    if ((vat.data ?? []).some((m) => m.vat_treatment === treatment && Number(m.vat_rate) === r)) return toast.error("That treatment and rate is already mapped");
    const { error } = await sb.from("sage_vat_mappings").insert({ vat_treatment: treatment, vat_rate: r, tax_code: c });
    if (error) return toast.error("Could not add", { description: error.message });
    setTreatment(""); setRate(""); setCode("");
    refresh();
  };
  const patch = async (id: string, values: Record<string, unknown>) => {
    const { error } = await sb.from("sage_vat_mappings").update(values).eq("id", id);
    if (error) return toast.error("Could not save", { description: error.message });
    refresh();
  };
  const remove = async (id: string) => {
    const { error } = await sb.from("sage_vat_mappings").delete().eq("id", id);
    if (error) return toast.error("Could not remove", { description: error.message });
    refresh();
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Each VAT rate used on invoice lines needs a Sage tax code here. Nothing is assumed: a line whose rate is not listed is held back from export.
      </p>
      <div className="rounded-md border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Portal VAT treatment</TableHead>
              <TableHead>Rate</TableHead>
              <TableHead>Sage tax code</TableHead>
              <TableHead>Active</TableHead>
              <TableHead>Last changed</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {(vat.data ?? []).length === 0 && (
              <TableRow><TableCell colSpan={6} className="text-muted-foreground">No VAT rates are mapped yet.</TableCell></TableRow>
            )}
            {(vat.data ?? []).map((m) => (
              <TableRow key={m.id}>
                <TableCell>{treatmentLabel(m.vat_treatment)}</TableCell>
                <TableCell className="tabular-nums">{Number(m.vat_rate)}%</TableCell>
                <TableCell className="font-medium">{m.tax_code}</TableCell>
                <TableCell><Switch checked={m.is_active} disabled={!canEdit} aria-label={`${treatmentLabel(m.vat_treatment)} ${Number(m.vat_rate)}% active`} onCheckedChange={(v) => patch(m.id, { is_active: v })} /></TableCell>
                <TableCell className="text-sm text-muted-foreground">{whenChanged(m.updated_at, m.updated_by, names)}</TableCell>
                <TableCell className="text-right">
                  {canEdit && <Button variant="ghost" size="icon" aria-label={`Remove ${treatmentLabel(m.vat_treatment)} ${Number(m.vat_rate)}%`} onClick={() => remove(m.id)}><Trash2 className="h-4 w-4" /></Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={treatment} onValueChange={setTreatment}>
            <SelectTrigger className="w-64" aria-label="VAT treatment"><SelectValue placeholder="VAT treatment" /></SelectTrigger>
            <SelectContent>{VAT_TREATMENTS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
          </Select>
          <Input className="w-28" inputMode="decimal" placeholder="Rate %" aria-label="VAT rate" value={rate} onChange={(e) => setRate(e.target.value)} />
          <Input className="w-36" placeholder="Sage tax code" aria-label="Sage tax code" maxLength={3} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <Button variant="outline" size="sm" onClick={add}><Plus className="mr-2 h-4 w-4" /> Add VAT mapping</Button>
        </div>
      )}
    </div>
  );
}

const describeChange = (c: { table_name: string; action: string; record_key: string | null; old_values: any; new_values: any }) => {
  const what = { sage_accounts: "Sage account", sage_nominal_codes: "Nominal code", sage_charge_mappings: "Charge mapping", sage_vat_mappings: "VAT mapping", customer_finance_details: "Customer match" }[c.table_name] ?? c.table_name;
  const fields = Object.keys({ ...(c.old_values ?? {}), ...(c.new_values ?? {}) }).filter((k) => !["id", "label", "sort_order"].includes(k) && JSON.stringify(c.old_values?.[k] ?? null) !== JSON.stringify(c.new_values?.[k] ?? null));
  const detail = c.action === "update" || c.action === "confirm_customer_match"
    ? fields.map((k) => `${k.replace(/_/g, " ")}: ${c.old_values?.[k] ?? "blank"} → ${c.new_values?.[k] ?? "blank"}`).join("; ")
    : c.action === "insert" ? "added" : "removed";
  return `${what} ${c.record_key ?? ""}: ${detail}`;
};

/** Finance > Settings & Sage: the codes the Sage 50 export uses. Nothing here is guessed or pre-filled. */
export function SageMappingSection() {
  const qc = useQueryClient();
  const canEdit = useCanEditSageMappings();
  const charges = useSageChargeMappings();
  const nominals = useSageNominals();
  const names = useStaffNames();
  const changes = useSageChanges();

  return (
    <Card id="sage-mapping">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
        <div>
          <CardTitle className="text-base">Sage mapping</CardTitle>
          <CardDescription>
            The Sage accounts, nominal codes and tax codes the export uses. No code is guessed: anything left blank holds the invoice back until it is set.
            {!canEdit && " You can view these; only admin and finance roles can change them."}
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link to="/finance?tab=sage-match"><Users className="mr-2 h-4 w-4" /> Match customers to Sage</Link>
        </Button>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="charges">
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="charges">Charge types</TabsTrigger>
            <TabsTrigger value="vat">VAT codes</TabsTrigger>
            <TabsTrigger value="accounts">Sage accounts</TabsTrigger>
            <TabsTrigger value="nominals">Nominal codes</TabsTrigger>
            <TabsTrigger value="history">Change history</TabsTrigger>
          </TabsList>
          <TabsContent value="charges" className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground">
              Choose the nominal code from the uploaded nominal list. Department is 0 to 999; when left blank the export uses Sage's default department 0.
              The tax code is only needed where one VAT rate could mean more than one Sage tax code.
            </p>
            <div className="rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Charge type</TableHead>
                    <TableHead>Nominal code</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Sage tax code</TableHead>
                    <TableHead>Last changed</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(charges.data ?? []).map((row) => (
                    <ChargeRow key={`${row.id}-${row.updated_at}`} row={row} nominals={nominals.data ?? []} canEdit={canEdit} names={names.data}
                      onSaved={() => qc.invalidateQueries({ queryKey: ["sage"] })} />
                  ))}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
          <TabsContent value="vat" className="mt-4"><VatMappings canEdit={canEdit} names={names.data} /></TabsContent>
          <TabsContent value="accounts" className="mt-4"><CodeList kind="accounts" canEdit={canEdit} /></TabsContent>
          <TabsContent value="nominals" className="mt-4"><CodeList kind="nominals" canEdit={canEdit} /></TabsContent>
          <TabsContent value="history" className="mt-4">
            {(changes.data ?? []).length === 0 ? (
              <p className="text-muted-foreground">No mapping changes have been recorded yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {(changes.data ?? []).map((c) => (
                  <li key={c.id} className="flex flex-wrap items-baseline gap-x-3 border-b border-border pb-2">
                    <Badge variant="outline">{whenChanged(c.changed_at, c.changed_by, names.data)}</Badge>
                    <span>{describeChange(c)}</span>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

export default SageMappingSection;
