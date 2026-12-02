import { useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileUp, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { CoshhFormDialog, type CoshhFormMode } from "@/components/coshh/CoshhFormDialog";
import { CoshhSignOff } from "@/components/coshh/CoshhSignOff";
import { useHsAccess } from "@/hooks/useHsAccess";
import { cn } from "@/lib/utils";
import { readCoshhWordFile } from "@/lib/coshh-word";
import {
  briefing, coshhStats, formatDate, formatMonth, londonToday, missingFields, nextReference, registerBadge, registerFindings, reviewState,
  type CoshhAssessment, type CoshhSignature, type CoshhStaff, type RegisterBadge,
} from "@/lib/coshh";

const BADGE: Record<RegisterBadge["tone"], string> = {
  bad: "bg-destructive/10 text-destructive", warn: "bg-warning-subtle text-warning-text", muted: "bg-muted text-muted-foreground", good: "bg-success/10 text-success",
};
const HAZARD_TONE: Record<string, string> = {
  Flammable: "bg-destructive/10 text-destructive", "Health hazard": "bg-destructive/10 text-destructive", Toxic: "bg-destructive/10 text-destructive",
  Explosive: "bg-destructive/10 text-destructive", Irritant: "bg-warning-subtle text-warning-text", Corrosive: "bg-warning-subtle text-warning-text",
  Oxidising: "bg-warning-subtle text-warning-text", Environment: "bg-info/10 text-info",
};

const CoshhPage = () => {
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const access = useHsAccess();
  const today = londonToday();
  const fileInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<{ mode: CoshhFormMode; initial: Partial<CoshhAssessment> | null } | null>(null);
  const [toDelete, setToDelete] = useState<CoshhAssessment | null>(null);
  const showNotAssessed = params.get("unassessed") !== "0";
  const setParam = (key: string, value: string | null) => setParams(prev => { const next = new URLSearchParams(prev); if (value) next.set(key, value); else next.delete(key); return next; }, { replace: true });

  const register = useQuery({
    queryKey: ["coshh", "register"],
    queryFn: async () => {
      const [assessments, signatures] = await Promise.all([
        supabase.from("coshh_assessments").select("*").neq("status", "archived").order("sort_order").order("substance"),
        supabase.from("coshh_signatures").select("assessment_id, user_id, signed_at, employee_name").limit(10000),
      ]);
      if (assessments.error) throw new Error(assessments.error.message);
      if (signatures.error) throw new Error(signatures.error.message);
      return { list: assessments.data as unknown as CoshhAssessment[], signatures: signatures.data as CoshhSignature[] };
    },
  });
  const staffQuery = useQuery({
    queryKey: ["coshh", "staff"],
    enabled: access.canManage,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("id, full_name, email, user_types, is_archived, left_at").limit(2000);
      if (error) throw new Error(error.message);
      return data as CoshhStaff[];
    },
  });

  const list = useMemo(() => register.data?.list ?? [], [register.data]);
  const signatures = register.data?.signatures ?? [];
  const staff = staffQuery.data ?? [];
  const visible = showNotAssessed ? list : list.filter(a => a.status !== "not_assessed");
  const selected = list.find(a => a.id === params.get("id")) ?? visible[0] ?? null;
  const stats = coshhStats(list, today);
  const assessed = list.filter(a => a.status === "assessed");
  const briefed = assessed.reduce((t, a) => { const b = briefing(a, staff, signatures); return { signed: t.signed + b.signed, required: t.required + b.required }; }, { signed: 0, required: 0 });
  const findings = registerFindings(list, signatures.length, today);

  const attachSds = useMutation({
    mutationFn: async ({ assessment, file }: { assessment: CoshhAssessment; file: File }) => {
      const path = `${assessment.id}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
      const upload = await supabase.storage.from("coshh-documents").upload(path, file, { contentType: file.type || "application/pdf" });
      if (upload.error) throw new Error(upload.error.message);
      const { error } = await supabase.from("coshh_assessments").update({ sds_path: path, sds_name: file.name }).eq("id", assessment.id);
      if (error) throw new Error(error.message);
      if (assessment.sds_path) await supabase.storage.from("coshh-documents").remove([assessment.sds_path]);
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["coshh"] }); toast.success("Safety data sheet attached"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: async (assessment: CoshhAssessment) => {
      const { error } = await supabase.from("coshh_assessments").delete().eq("id", assessment.id);
      if (error) throw new Error(error.message);
      if (assessment.sds_path) await supabase.storage.from("coshh-documents").remove([assessment.sds_path]);
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["coshh"] }); queryClient.invalidateQueries({ queryKey: ["hs-dashboard"] }); setParam("id", null); setToDelete(null); toast.success("Removed from the register"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const openSds = async (assessment: CoshhAssessment) => {
    const tab = window.open("", "_blank");
    const { data, error } = await supabase.storage.from("coshh-documents").createSignedUrl(assessment.sds_path!, 120);
    if (error || !data) { tab?.close(); toast.error(error?.message ?? "The safety data sheet could not be opened."); return; }
    if (tab) tab.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  };
  const importWord = async (file: File | undefined) => {
    if (!file) return;
    try { setForm({ mode: "new", initial: await readCoshhWordFile(file) }); toast.success("Check the details read from the file, then save"); }
    catch (e) { toast.error((e as Error).message); }
    if (fileInput.current) fileInput.current.value = "";
  };

  const cards = [
    { label: "Overdue review", value: stats.assessed ? `${stats.overdue} of ${stats.assessed}` : "0", detail: stats.overdue ? `Review due ${formatMonth(stats.oldestReview)}${stats.newestReview !== stats.oldestReview ? ` – ${formatMonth(stats.newestReview)}` : ""}` : "Every assessment is in date", tone: stats.overdue ? "bad" : "good" },
    { label: "Incomplete fields", value: String(stats.incomplete), detail: stats.incomplete ? "Missing classification, risk rating, assessor or “adequately controlled”" : "Every assessment is complete", tone: stats.incomplete ? "warn" : "good" },
    { label: "Not yet assessed", value: String(stats.notAssessed), detail: "Substances implied by current RAMS", tone: stats.notAssessed ? "warn" : "good" },
    { label: "Operatives briefed", value: !access.canManage ? "—" : briefed.required ? `${briefed.signed} of ${briefed.required}` : "—", detail: !access.canManage ? "Shown to managers" : briefed.signed ? "Sign-offs since each assessment's date" : "No sign-offs recorded yet", tone: "muted" },
  ] as const;
  const cardTone = { bad: ["border-t-destructive", "text-destructive"], warn: ["border-t-warning", "text-warning-text"], good: ["border-t-success", "text-success"], muted: ["border-t-muted-foreground/50", ""] };

  const detail = (a: CoshhAssessment) => {
    const state = reviewState(a, today);
    const missing = missingFields(a);
    if (a.status === "not_assessed") return (
      <Card><CardContent className="space-y-4 py-6">
        <div>
          <p className="text-sm text-muted-foreground">Not yet assessed</p>
          <h2 className="text-2xl font-bold">{a.substance}</h2>
          <p className="text-sm text-muted-foreground">{a.implied_by ? `Implied by: ${a.implied_by}` : "No assessment on file"}</p>
        </div>
        <p>There is no COSHH assessment for this substance yet. Get the product's safety data sheet from the supplier, then record the hazards and controls.</p>
        {access.canManage && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setForm({ mode: "new", initial: { id: a.id, substance: a.substance, status: a.status } })}>Start assessment</Button>
            {access.isAdmin && <Button variant="outline" onClick={() => setToDelete(a)}><Trash2 className="mr-2 h-4 w-4" />Remove from list</Button>}
          </div>
        )}
      </CardContent></Card>
    );
    const sections: [string, string | null][] = [
      ["Risks to health", a.risks_to_health], ["Control measures", a.control_measures], ["First aid", a.first_aid],
      ["Storage, spills & fire", [a.storage_handling, a.disposal && `Disposal: ${a.disposal}`, a.fire_fighting && `Fire fighting: ${a.fire_fighting}`].filter(Boolean).join("\n\n") || null],
    ];
    return (
      <Card><CardContent className="space-y-5 py-6">
        <div>
          <p className="text-sm text-muted-foreground">{a.reference_code ?? "No reference"} · Version {a.version ?? "—"} · Assessed {formatDate(a.assessed_on)} · Assessor: {a.assessor || "not recorded"}</p>
          <h2 className="text-2xl font-bold">{a.substance}</h2>
          <p className="text-sm text-muted-foreground">{[a.activity, a.process_description !== a.activity ? a.process_description : null, a.location].filter(Boolean).join(" · ") || "No activity recorded"}</p>
          {a.status === "duplicate" && <p className="mt-2 rounded-md bg-warning-subtle p-3 text-sm">{a.review_note || "This file is marked as a duplicate."}{a.source_substance ? ` The file's own “Substance used” box says “${a.source_substance}”.` : ""}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-full px-3 py-1.5 text-sm font-semibold", state === "overdue" ? BADGE.bad : state === "due_soon" ? BADGE.warn : BADGE.good)}>
            {state === "overdue" ? (a.review_due ? `Review overdue since ${formatDate(a.review_due)}` : "No review date set") : `Review due ${formatDate(a.review_due)}`}
          </span>
          {access.canManage && <Button variant="outline" onClick={() => setForm({ mode: "review", initial: a })}>Start review</Button>}
          {access.canManage && <Button variant="ghost" onClick={() => setForm({ mode: "edit", initial: a })}>Edit</Button>}
          {access.isAdmin && <Button variant="ghost" onClick={() => setToDelete(a)} aria-label={`Delete ${a.substance}`}><Trash2 className="h-4 w-4" /></Button>}
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Hazard classes (from SDS)</p>
            {a.hazard_classes.length ? <div className="mt-1.5 flex flex-wrap gap-1.5">{a.hazard_classes.map(h => <span key={h} className={cn("rounded-full px-2.5 py-0.5 text-sm font-semibold", HAZARD_TONE[h] ?? "bg-muted text-foreground")}>{h}</span>)}</div> : <p className="mt-1 font-semibold text-destructive">Not classified</p>}
          </div>
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Routes of exposure</p>
            <p className={cn("mt-1", !a.routes_of_exposure && "font-semibold text-destructive")}>{a.routes_of_exposure || "Not recorded"}</p>
          </div>
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Workplace exposure limits</p>
            <p className="mt-1">{a.exposure_limits || "n/a"}</p>
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Required PPE</p>
          {a.ppe.length ? <div className="flex flex-wrap gap-2">{a.ppe.map(p => <span key={p} className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm"><ShieldCheck className="h-4 w-4 text-primary" />{p}</span>)}</div> : <p className="text-muted-foreground">None recorded</p>}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {sections.map(([title, body]) => (
            <details key={title} className="rounded-lg border px-4 py-3">
              <summary className="cursor-pointer font-semibold">{title}</summary>
              <p className="mt-2 whitespace-pre-line text-sm">{body || "Not recorded"}</p>
            </details>
          ))}
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-lg border border-dashed p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Exposure adequately controlled?</p>
            <p className={cn("mt-1 font-semibold", a.exposure_controlled === null ? "text-destructive" : a.exposure_controlled ? "text-success" : "text-destructive")}>{a.exposure_controlled === null ? "Not answered" : a.exposure_controlled ? "Yes" : "No"}</p>
          </div>
          <div className="rounded-lg border border-dashed p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Risk after controls</p>
            <p className={cn("mt-1 font-semibold capitalize", !a.risk_rating && "normal-case text-destructive")}>{a.risk_rating || "Not rated"}</p>
          </div>
          <div className="rounded-lg border border-dashed p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Safety data sheet</p>
            {a.sds_path ? <button type="button" className="mt-1 block max-w-full truncate text-left font-semibold text-primary underline" onClick={() => openSds(a)}>{a.sds_name || "Open SDS"}</button> : <p className="mt-1 font-semibold text-destructive">Not attached</p>}
            {access.canManage && (
              <label className="mt-1 inline-block cursor-pointer text-sm font-semibold text-primary underline">
                {a.sds_path ? "Replace" : "Attach SDS (PDF)"}
                <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={attachSds.isPending} onChange={e => { const file = e.target.files?.[0]; if (file) attachSds.mutate({ assessment: a, file }); e.target.value = ""; }} />
              </label>
            )}
          </div>
        </div>
        {missing.length > 0 && <p className="text-sm text-warning-text">Still to complete: {missing.join(", ")}.</p>}
        <p className="text-sm text-muted-foreground">Emergency telephone: {a.emergency_phone || "not recorded"} · Persons at risk: {a.persons_at_risk.join(", ") || "not recorded"}</p>

        <CoshhSignOff assessment={a} signatures={signatures} staff={staff} userId={access.user?.id} fullName={access.fullName} savedSignature={access.savedSignature} canManage={access.canManage} />
      </CardContent></Card>
    );
  };

  return (
    <div className="mx-auto max-w-screen-2xl space-y-5 p-4 md:p-6">
      <PageHeading
        title="COSHH Assessments"
        description="Substances hazardous to health · register, assessments, safety data sheets and operative sign-off"
        actions={access.canManage && (
          <>
            <input ref={fileInput} type="file" accept=".docx" className="sr-only" aria-label="Word COSHH file" onChange={e => importWord(e.target.files?.[0])} />
            <Button variant="outline" onClick={() => fileInput.current?.click()}><FileUp className="mr-2 h-4 w-4" />Import from Word</Button>
            <Button onClick={() => setForm({ mode: "new", initial: null })}><Plus className="mr-2 h-4 w-4" />New assessment</Button>
          </>
        )}
      />
      <p className="-mt-3 text-sm"><Link to="/health-safety" className="font-semibold text-primary hover:underline">Health & Safety</Link> <span className="text-muted-foreground">/ COSHH Assessments</span></p>

      {register.error ? (
        <Card><CardContent className="space-y-3 py-6"><p className="text-destructive">The register could not be loaded: {(register.error as Error).message}</p><Button variant="outline" onClick={() => register.refetch()}>Try again</Button></CardContent></Card>
      ) : register.isLoading ? <p className="text-muted-foreground">Loading…</p> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map(c => (
              <Card key={c.label} className={cn("border-t-4", cardTone[c.tone][0])}>
                <CardContent className="space-y-1 py-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{c.label}</p>
                  <p className={cn("text-[28px] font-bold leading-9 tabular-nums", cardTone[c.tone][1])}>{c.value}</p>
                  <p className="text-sm text-muted-foreground">{c.detail}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(320px,2fr)_3fr]">
            <Card>
              <CardContent className="py-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">Register</h2>
                  <label className="flex items-center gap-2 text-sm"><Checkbox checked={showNotAssessed} onCheckedChange={v => setParam("unassessed", v ? null : "0")} />Show not yet assessed</label>
                </div>
                {visible.length === 0 ? <p className="text-muted-foreground">No assessments yet.</p> : (
                  <ul className="space-y-2">
                    {visible.map(a => {
                      const badge = registerBadge(a, today);
                      return (
                        <li key={a.id}>
                          <button type="button" onClick={() => setParam("id", a.id)} aria-current={selected?.id === a.id}
                            className={cn("flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left hover:bg-muted/50", selected?.id === a.id && "border-primary bg-primary/5")}>
                            <span className="min-w-0">
                              <span className="block truncate font-semibold">{a.substance}</span>
                              <span className="block truncate text-sm text-muted-foreground">{a.status === "not_assessed" ? `— · ${a.implied_by ?? "no assessment"}` : `${a.reference_code ?? "—"} · ${a.status === "duplicate" && a.source_substance ? `Header says ${a.source_substance}` : a.location ?? "location not recorded"}`}</span>
                            </span>
                            <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-sm font-semibold", BADGE[badge.tone])}>{badge.label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            <div className="space-y-4">
              {selected ? detail(selected) : <Card><CardContent className="py-6 text-muted-foreground">Choose a substance from the register.</CardContent></Card>}
              {access.canManage && findings.length > 0 && (
                <Card className="border-warning/40 bg-warning-subtle">
                  <CardContent className="py-5">
                    <h2 className="mb-2 text-lg font-semibold">To put right on the register</h2>
                    <ul className="space-y-2 text-sm">{findings.map(f => <li key={f} className="flex gap-2"><span className="font-bold text-warning-text" aria-hidden>!</span><span>{f}</span></li>)}</ul>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </>
      )}

      <CoshhFormDialog open={!!form} onOpenChange={open => !open && setForm(null)} mode={form?.mode ?? "new"} initial={form?.initial ?? null}
        reference={nextReference(list)} assessorName={access.fullName} userId={access.user?.id} onSaved={id => setParam("id", id)} />

      <AlertDialog open={!!toDelete} onOpenChange={open => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {toDelete?.substance} from the register?</AlertDialogTitle>
            <AlertDialogDescription>This deletes the assessment, its safety data sheet and its sign-offs. It cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => toDelete && remove.mutate(toDelete)}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default CoshhPage;
