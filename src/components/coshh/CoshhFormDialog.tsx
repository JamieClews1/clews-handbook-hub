import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { HAZARD_CLASSES, PERSONS_AT_RISK, TEAM_LABELS, londonToday, nextReviewDate, type CoshhAssessment } from "@/lib/coshh";

export type CoshhFormMode = "new" | "edit" | "review";
interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: CoshhFormMode;
  /** Existing record (edit/review) or fields read from a Word file (new). */
  initial: Partial<CoshhAssessment> | null;
  reference: string;
  assessorName: string | null;
  userId: string | undefined;
  onSaved: (id: string) => void;
}

type Form = {
  reference_code: string; substance: string; manufacturer: string; description: string; emergency_phone: string; location: string; activity: string;
  process_description: string; persons_at_risk: string[]; hazard_classes: string[]; routes_of_exposure: string; exposure_limits: string; risks_to_health: string;
  control_measures: string; ppe: string; first_aid: string; storage_handling: string; disposal: string; fire_fighting: string; exposure_controlled: string;
  risk_rating: string; assessed_on: string; review_due: string; assessor: string; linked_rams: string; user_types: string[];
};

const toForm = (a: Partial<CoshhAssessment> | null, reference: string): Form => ({
  reference_code: a?.reference_code ?? reference, substance: a?.substance ?? "", manufacturer: a?.manufacturer ?? "", description: a?.description ?? "",
  emergency_phone: a?.emergency_phone ?? "", location: a?.location ?? "", activity: a?.activity ?? "", process_description: a?.process_description ?? "",
  persons_at_risk: a?.persons_at_risk ?? [...PERSONS_AT_RISK], hazard_classes: a?.hazard_classes ?? [], routes_of_exposure: a?.routes_of_exposure ?? "",
  exposure_limits: a?.exposure_limits ?? "", risks_to_health: a?.risks_to_health ?? "", control_measures: a?.control_measures ?? "", ppe: (a?.ppe ?? []).join("\n"),
  first_aid: a?.first_aid ?? "", storage_handling: a?.storage_handling ?? "", disposal: a?.disposal ?? "", fire_fighting: a?.fire_fighting ?? "",
  exposure_controlled: a?.exposure_controlled === true ? "yes" : a?.exposure_controlled === false ? "no" : "", risk_rating: a?.risk_rating ?? "",
  assessed_on: a?.assessed_on ?? londonToday(), review_due: a?.review_due ?? nextReviewDate(a?.assessed_on ?? londonToday()), assessor: a?.assessor ?? "",
  linked_rams: a?.linked_rams ?? "", user_types: a?.user_types ?? ["driver", "yard"],
});

const TITLES: Record<CoshhFormMode, [string, string]> = {
  new: ["New COSHH assessment", "Record the substance, its hazards and the controls. Take hazard details from the product's safety data sheet."],
  edit: ["Edit assessment", "Correct or complete this assessment. The assessment date stays as it is unless you change it."],
  review: ["Review assessment", "Check every section against the current safety data sheet. Saving records today as the assessment date, sets the next review in 12 months and asks operatives to sign again."],
};

export function CoshhFormDialog({ open, onOpenChange, mode, initial, reference, assessorName, userId, onSaved }: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(() => toForm(initial, reference));
  useEffect(() => {
    if (!open) return;
    const next = toForm(initial, reference);
    if (mode === "review") { next.assessed_on = londonToday(); next.review_due = nextReviewDate(next.assessed_on); next.assessor = assessorName ?? next.assessor; }
    if (mode === "new" && !next.assessor) next.assessor = assessorName ?? "";
    setForm(next);
  }, [open, initial, reference, mode, assessorName]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm(f => ({ ...f, [key]: value }));
  const toggle = (key: "persons_at_risk" | "hazard_classes" | "user_types", value: string) =>
    setForm(f => ({ ...f, [key]: f[key].includes(value) ? f[key].filter(v => v !== value) : [...f[key], value] }));

  const save = useMutation({
    mutationFn: async () => {
      if (!form.substance.trim()) throw new Error("Enter the substance name.");
      if (!form.assessed_on || !form.review_due) throw new Error("Enter the assessment date and the review date.");
      if (form.review_due <= form.assessed_on) throw new Error("The review date must be after the assessment date.");
      if (!form.user_types.length) throw new Error("Choose at least one team who must be shown this assessment.");
      const text = (v: string) => v.trim() || null;
      const body = {
        reference_code: text(form.reference_code), substance: form.substance.trim(), manufacturer: text(form.manufacturer), description: text(form.description),
        emergency_phone: text(form.emergency_phone), location: text(form.location), activity: text(form.activity), process_description: text(form.process_description),
        persons_at_risk: form.persons_at_risk, hazard_classes: form.hazard_classes, routes_of_exposure: text(form.routes_of_exposure), exposure_limits: text(form.exposure_limits),
        risks_to_health: text(form.risks_to_health), control_measures: text(form.control_measures), ppe: form.ppe.split("\n").map(p => p.trim()).filter(Boolean),
        first_aid: text(form.first_aid), storage_handling: text(form.storage_handling), disposal: text(form.disposal), fire_fighting: text(form.fire_fighting),
        exposure_controlled: form.exposure_controlled === "yes" ? true : form.exposure_controlled === "no" ? false : null, risk_rating: form.risk_rating || null,
        assessed_on: form.assessed_on, review_due: form.review_due, assessor: text(form.assessor), linked_rams: text(form.linked_rams), user_types: form.user_types,
        status: initial?.status === "duplicate" && mode === "edit" ? "duplicate" : "assessed",
        version: form.assessed_on.slice(0, 4), updated_by: userId ?? null,
        ...(mode === "review" ? { review_note: null } : {}),
      };
      if (initial?.id) {
        const { error } = await supabase.from("coshh_assessments").update(body).eq("id", initial.id);
        if (error) throw new Error(error.message);
        return initial.id;
      }
      const { data, error } = await supabase.from("coshh_assessments").insert({ ...body, created_by: userId ?? null }).select("id").single();
      if (error) throw new Error(error.code === "23505" ? `Reference ${form.reference_code} is already used.` : error.message);
      return data.id as string;
    },
    onSuccess: id => {
      queryClient.invalidateQueries({ queryKey: ["coshh"] });
      queryClient.invalidateQueries({ queryKey: ["hs-dashboard"] });
      toast.success(mode === "review" ? "Review saved — next review due in 12 months" : "Assessment saved");
      onOpenChange(false);
      onSaved(id);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const field = (key: keyof Form, label: string, props: { area?: boolean; rows?: number; type?: string; hint?: string } = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`coshh-${key}`}>{label}</Label>
      {props.area
        ? <Textarea id={`coshh-${key}`} rows={props.rows ?? 3} value={form[key] as string} onChange={e => set(key, e.target.value as never)} />
        : <Input id={`coshh-${key}`} type={props.type ?? "text"} value={form[key] as string} onChange={e => set(key, e.target.value as never)} />}
      {props.hint && <p className="text-sm text-muted-foreground">{props.hint}</p>}
    </div>
  );
  const checks = (key: "persons_at_risk" | "hazard_classes" | "user_types", legend: string, options: readonly string[], labels?: Record<string, string>) => (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {options.map(o => (
          <label key={o} className="flex items-center gap-2 text-sm">
            <Checkbox checked={form[key].includes(o)} onCheckedChange={() => toggle(key, o)} />{labels?.[o] ?? o}
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle>{TITLES[mode][0]}</DialogTitle><DialogDescription>{TITLES[mode][1]}</DialogDescription></DialogHeader>
        <form className="space-y-6" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
          <section className="grid gap-4 sm:grid-cols-2">
            {field("substance", "Substance")}
            {field("reference_code", "Reference")}
            {field("manufacturer", "Manufacturer")}
            {field("emergency_phone", "Emergency telephone number")}
            <div className="sm:col-span-2">{field("description", "Description of product")}</div>
            {field("location", "Location of process")}
            {field("activity", "Activity being carried out")}
            <div className="sm:col-span-2">{field("process_description", "How long, how often and how much is used", { area: true, rows: 2 })}</div>
            <div className="sm:col-span-2">{checks("persons_at_risk", "Persons at risk", PERSONS_AT_RISK)}</div>
          </section>
          <section className="space-y-4 border-t pt-5">
            {checks("hazard_classes", "Hazard classes (from the safety data sheet)", HAZARD_CLASSES)}
            <div className="grid gap-4 sm:grid-cols-2">
              {field("routes_of_exposure", "Routes of exposure", { hint: "For example: Skin · Eyes · Inhalation" })}
              {field("exposure_limits", "Workplace exposure limits", { hint: "Leave blank if not applicable" })}
            </div>
            {field("risks_to_health", "Risks to health", { area: true, rows: 4 })}
            {field("control_measures", "Control measures", { area: true, rows: 4 })}
            {field("ppe", "Required PPE (one item per line)", { area: true, rows: 4 })}
            {field("first_aid", "First aid measures", { area: true, rows: 4 })}
            {field("storage_handling", "Storage and handling", { area: true, rows: 4 })}
            {field("disposal", "Disposal of substance and contaminated containers", { area: true, rows: 2 })}
            {field("fire_fighting", "Fire fighting measures", { area: true, rows: 3 })}
          </section>
          <section className="grid gap-4 border-t pt-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Is exposure adequately controlled?</Label>
              <Select value={form.exposure_controlled || "unanswered"} onValueChange={v => set("exposure_controlled", v === "unanswered" ? "" : v)}>
                <SelectTrigger aria-label="Is exposure adequately controlled?"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="unanswered">Not answered</SelectItem><SelectItem value="yes">Yes</SelectItem><SelectItem value="no">No</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Risk rating after control measures</Label>
              <Select value={form.risk_rating || "unrated"} onValueChange={v => set("risk_rating", v === "unrated" ? "" : v)}>
                <SelectTrigger aria-label="Risk rating after control measures"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="unrated">Not rated</SelectItem><SelectItem value="low">Low</SelectItem><SelectItem value="medium">Medium</SelectItem><SelectItem value="high">High</SelectItem></SelectContent>
              </Select>
            </div>
            {field("assessed_on", "Assessment date", { type: "date" })}
            {field("review_due", "Review due", { type: "date", hint: "Normally 12 months after the assessment date" })}
            {field("assessor", "Assessor")}
            {field("linked_rams", "Linked RAMS", { hint: "For example: RA 20, RA 30" })}
            <div className="sm:col-span-2">{checks("user_types", "Who must be shown this assessment", Object.keys(TEAM_LABELS), TEAM_LABELS)}</div>
          </section>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : mode === "review" ? "Save review" : "Save assessment"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
