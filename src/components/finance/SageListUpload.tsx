import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { parseSageList, previewSageUpload, type SageListKind, type UploadStatus } from "@/lib/sage-matching";

const STATUS: Record<UploadStatus, { label: string; className: string }> = {
  new: { label: "New", className: "border-primary/30 bg-primary/15 text-primary" },
  changed: { label: "Will update", className: "bg-accent text-accent-foreground" },
  unchanged: { label: "No change", className: "bg-muted text-muted-foreground" },
  invalid: { label: "Skipped", className: "border-destructive/30 bg-destructive/15 text-destructive" },
};

interface Props {
  kind: SageListKind;
  existing: { key: string; name: string; is_active: boolean }[];
  disabled?: boolean;
}

/** CSV upload for a Sage list with a preview before anything is saved. Only the Sage lists change, never portal customers. */
export function SageListUpload({ kind, existing, disabled }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const [state, setState] = useState<{ file: string; usedHeader: boolean; result: ReturnType<typeof previewSageUpload> } | null>(null);
  const [deactivate, setDeactivate] = useState(false);
  const [saving, setSaving] = useState(false);
  const table = kind === "accounts" ? "sage_accounts" : "sage_nominal_codes";
  const keyCol = kind === "accounts" ? "account_ref" : "code";
  const noun = kind === "accounts" ? "Sage accounts" : "nominal codes";

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const { rows, usedHeader } = parseSageList(await file.text(), kind);
    if (!rows.length) return toast.error("That file has no rows to read");
    setDeactivate(false);
    setState({ file: file.name, usedHeader, result: previewSageUpload(rows, existing) });
  };

  const apply = async () => {
    if (!state) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const rows = state.result.preview.filter((p) => p.status !== "invalid").map((p) => ({ [keyCol]: p.key, name: p.name, is_active: true, last_seen_at: now }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await (supabase as any).from(table).upsert(rows.slice(i, i + 500), { onConflict: keyCol });
        if (error) throw error;
      }
      if (deactivate) {
        for (let i = 0; i < state.result.notInFile.length; i += 200) {
          const { error } = await (supabase as any).from(table).update({ is_active: false }).in(keyCol, state.result.notInFile.slice(i, i + 200));
          if (error) throw error;
        }
      }
      toast.success(`${rows.length} ${noun} saved`);
      await qc.invalidateQueries({ queryKey: ["sage"] });
      setState(null);
    } catch (e: any) {
      toast.error("Upload could not be saved", { description: e.message });
    } finally {
      setSaving(false);
    }
  };

  const c = state?.result.counts;
  return (
    <>
      <input ref={input} type="file" accept=".csv,text/csv" className="hidden" data-testid={`sage-upload-${kind}`}
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      <Button variant="outline" size="sm" disabled={disabled} onClick={() => input.current?.click()}>
        <Upload className="mr-2 h-4 w-4" /> Upload CSV
      </Button>
      <Dialog open={!!state} onOpenChange={(v) => !v && !saving && setState(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Preview: {state?.file}</DialogTitle>
            <DialogDescription>
              Nothing is saved until you press Save. This only updates the list of {noun}; portal customers are never created or changed.
              {state && !state.usedHeader && " No heading row was recognised, so the first column was read as the code and the second as the name."}
            </DialogDescription>
          </DialogHeader>
          {c && (
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge variant="outline" className={STATUS.new.className}>{c.new} new</Badge>
              <Badge variant="outline" className={STATUS.changed.className}>{c.changed} to update</Badge>
              <Badge variant="outline" className={STATUS.unchanged.className}>{c.unchanged} unchanged</Badge>
              <Badge variant="outline" className={STATUS.invalid.className}>{c.invalid} skipped</Badge>
            </div>
          )}
          <div className="max-h-[45vh] overflow-y-auto rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Row</TableHead>
                  <TableHead>{kind === "accounts" ? "Account reference" : "Nominal code"}</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {state?.result.preview.slice(0, 300).map((p) => (
                  <TableRow key={`${p.line}-${p.key}`}>
                    <TableCell className="tabular-nums text-muted-foreground">{p.line}</TableCell>
                    <TableCell className="font-medium">{p.key || "—"}</TableCell>
                    <TableCell>
                      {p.name || "—"}
                      {p.status === "changed" && p.previousName !== p.name && <span className="block text-sm text-muted-foreground">was: {p.previousName || "—"}</span>}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS[p.status].className}>{STATUS[p.status].label}</Badge>
                      {p.error && <span className="ml-2 text-sm text-destructive">{p.error}</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {state && state.result.preview.length > 300 && <p className="text-sm text-muted-foreground">Showing the first 300 of {state.result.preview.length} rows.</p>}
          {state && state.result.notInFile.length > 0 && (
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={deactivate} onCheckedChange={(v) => setDeactivate(v === true)} className="mt-0.5" />
              <span>Mark the {state.result.notInFile.length} active {noun} that are not in this file as inactive. Leave unticked to keep them as they are.</span>
            </label>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setState(null)} disabled={saving}>Cancel</Button>
            <Button onClick={apply} disabled={saving || !c || c.new + c.changed + c.unchanged === 0}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save {c ? c.new + c.changed + c.unchanged : 0} {noun}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default SageListUpload;
