import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, Check, Users } from "lucide-react";
import { RichTextEditor } from "@/components/RichTextEditor";
import { UserSelector } from "@/components/UserSelector";
import {
  BANK_AUDIENCES, audienceText, groupSize, recentDeliveryWarning, signOffCount, ukDate, withSiteNotes,
  type BankTalk, type BankUse, type StaffMember,
} from "@/lib/toolbox-talk-bank";
import { londonCalendarKey } from "@/lib/ui-calendar";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { BANK_KEY } from "@/hooks/useToolboxTalkBank";
import { AudiencePicker } from "./bank-ui";

const STEPS = ["Review", "Assign", "Publish"];

interface Props {
  talk: BankTalk | null;
  uses: BankUse[];
  staff: StaffMember[];
  onOpenChange: (open: boolean) => void;
  /** Called after a talk has gone live (or been scheduled) so lists can refresh. */
  onPublished: () => void;
}

export const UseBankTalkDialog = ({ talk, uses, staff, onOpenChange, onPublished }: Props) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const today = londonCalendarKey();
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [siteNotes, setSiteNotes] = useState("");
  const [audience, setAudience] = useState<string[]>([]);
  const [named, setNamed] = useState<string[]>([]);
  const [mandatory, setMandatory] = useState(false);
  const [deliveryDate, setDeliveryDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [presenter, setPresenter] = useState("none");
  const [site, setSite] = useState("");
  const [when, setWhen] = useState<"now" | "schedule">("now");
  const [publishOn, setPublishOn] = useState("");
  const [translate, setTranslate] = useState(true);
  const [confirmedRepeat, setConfirmedRepeat] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!talk) return;
    setStep(0);
    setTitle(talk.title);
    setContent(talk.body);
    setSiteNotes("");
    setAudience(talk.suggested_audience.filter((t) => (BANK_AUDIENCES as readonly string[]).includes(t)));
    setNamed([]);
    setMandatory(talk.default_mandatory);
    setDeliveryDate("");
    setDueDate("");
    setPresenter("none");
    setSite("");
    setWhen("now");
    setPublishOn("");
    setTranslate(true);
    setConfirmedRepeat(false);
  }, [talk]);

  if (!talk) return null;

  const counts = Object.fromEntries(BANK_AUDIENCES.map((t) => [t, groupSize(staff, t)]));
  const people = signOffCount(staff, audience, named);
  const groups = audienceText(audience) || (named.length ? "named people" : "");
  const repeatWarning = recentDeliveryWarning(talk, uses, today);
  const scheduled = when === "schedule" && publishOn > today;

  const stepProblem = (): string | null => {
    if (step === 0) {
      if (!title.trim()) return "Add a title";
      if (!content.replace(/<[^>]+>/g, "").trim()) return "The talk has no wording";
    }
    if (step === 1) {
      if (audience.length === 0 && named.length === 0) return "Choose at least one audience group";
      if (dueDate && dueDate < today) return "The sign-off due date is in the past";
    }
    if (step === 2) {
      if (when === "schedule" && !publishOn) return "Choose the date to publish on";
      if (when === "schedule" && publishOn < today) return "The publish date is in the past";
      if (repeatWarning && !confirmedRepeat) return "Tick the box to confirm publishing this talk again";
    }
    return null;
  };

  const next = () => {
    const problem = stepProblem();
    if (problem) return toast({ title: problem, variant: "destructive" });
    setStep((s) => s + 1);
  };

  const publish = async () => {
    const problem = stepProblem();
    if (problem) return toast({ title: problem, variant: "destructive" });
    setBusy(true);
    const { data, error } = await supabase.rpc("publish_toolbox_talk_from_template", {
      _template_id: talk.id,
      _title: title.trim().slice(0, 200),
      _content: sanitizeHtml(withSiteNotes(content, siteNotes.slice(0, 2000))),
      _user_types: audience,
      _assigned_users: named,
      _is_mandatory: mandatory,
      _sign_off_due_date: dueDate || null,
      _delivery_date: deliveryDate || null,
      _presenter_id: presenter === "none" ? null : presenter,
      _delivery_site: site.trim().slice(0, 120) || null,
      _publish_on: scheduled ? publishOn : null,
    });
    if (error) {
      setBusy(false);
      return toast({ title: "Couldn't publish the talk", description: error.message, variant: "destructive" });
    }
    const result = data as { id: string; reference_code: string; is_published: boolean };

    let translated = true;
    if (translate) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/translate-toolbox-talk`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
          body: JSON.stringify({ toolbox_talk_id: result.id }),
        });
        translated = res.ok && !!(await res.json()).success;
      } catch {
        translated = false;
      }
    }
    setBusy(false);
    await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    const signOffs = `${people} sign-off${people === 1 ? "" : "s"}`;
    toast({
      title: result.is_published
        ? `${result.reference_code} published to ${groups} – ${signOffs} requested`
        : `${result.reference_code} scheduled for ${ukDate(publishOn)} – ${signOffs} will be requested`,
      description: translated ? undefined : "The talk was saved, but translating it failed. Open it in Manage to translate again.",
    });
    onPublished();
    onOpenChange(false);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col gap-0 p-0 sm:h-auto sm:max-h-[92vh] sm:max-w-3xl">
        <DialogHeader className="border-b p-5">
          <DialogTitle>Use this talk</DialogTitle>
          <DialogDescription>{talk.title}</DialogDescription>
          <ol className="mt-3 flex items-center gap-2 text-sm" aria-label="Steps">
            {STEPS.map((label, i) => (
              <li key={label} className="flex items-center gap-2" aria-current={i === step ? "step" : undefined}>
                <span className={`flex h-7 w-7 items-center justify-center rounded-full border text-sm font-semibold tabular-nums ${i < step ? "border-primary bg-primary text-primary-foreground" : i === step ? "border-primary text-primary" : "border-border text-muted-foreground"}`}>
                  {i < step ? <Check className="h-4 w-4" /> : i + 1}
                </span>
                <span className={i === step ? "font-semibold" : "text-muted-foreground"}>{label}</span>
                {i < STEPS.length - 1 && <span className="mx-1 h-px w-6 bg-border sm:w-10" />}
              </li>
            ))}
          </ol>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {step === 0 && (
            <>
              <p className="text-sm text-muted-foreground">Changes you make here apply to this live talk only. The banked talk stays as it is.</p>
              <div>
                <Label htmlFor="use-title">Title</Label>
                <Input id="use-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div>
                <Label>Talk wording</Label>
                <RichTextEditor content={content} onChange={setContent} />
              </div>
              <div>
                <Label htmlFor="use-site-notes">Site notes (optional)</Label>
                <Textarea
                  id="use-site-notes" rows={3} maxLength={2000} value={siteNotes} onChange={(e) => setSiteNotes(e.target.value)}
                  placeholder="Local additions, e.g. specific yard areas. Added to the end of the talk."
                />
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div>
                <Label>Audience groups</Label>
                <div className="mt-2"><AudiencePicker value={audience} onChange={setAudience} counts={counts} /></div>
              </div>
              <UserSelector selectedUsers={named} onSelectionChange={setNamed} label="Also ask named people (optional)" />
              <div className="flex items-center gap-2">
                <Switch id="use-mandatory" checked={mandatory} onCheckedChange={setMandatory} />
                <Label htmlFor="use-mandatory">Mandatory</Label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="use-delivery">Delivery date</Label>
                  <Input id="use-delivery" type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="use-due">Sign-off due date</Label>
                  <Input id="use-due" type="date" min={today} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </div>
                <div>
                  <Label>Presenter</Label>
                  <Select value={presenter} onValueChange={setPresenter}>
                    <SelectTrigger aria-label="Presenter"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not set</SelectItem>
                      {staff.filter((p) => p.full_name).map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="use-site">Site (optional)</Label>
                  <Input id="use-site" value={site} maxLength={120} onChange={(e) => setSite(e.target.value)} />
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <RadioGroup value={when} onValueChange={(v) => setWhen(v as "now" | "schedule")} className="space-y-2">
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="now" id="use-now" />
                  <Label htmlFor="use-now">Publish now</Label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <RadioGroupItem value="schedule" id="use-schedule" />
                  <Label htmlFor="use-schedule">Schedule for</Label>
                  <Input
                    type="date" aria-label="Publish date" className="w-auto" min={today} value={publishOn}
                    onChange={(e) => { setPublishOn(e.target.value); setWhen("schedule"); }}
                  />
                </div>
              </RadioGroup>
              {when === "schedule" && (
                <p className="text-sm text-muted-foreground">A scheduled talk gets its TBT number now and goes live just after midnight on that date. Until then nobody is asked to sign.</p>
              )}
              <div className="flex items-start gap-2">
                <Checkbox id="use-translate" checked={translate} onCheckedChange={(v) => setTranslate(v === true)} className="mt-1" />
                <Label htmlFor="use-translate" className="font-normal">Translate into Polish, Ukrainian and Romanian</Label>
              </div>
              {repeatWarning && (
                <div className="rounded-lg border border-warning/40 bg-warning-subtle p-3">
                  <p className="flex items-start gap-2 text-sm font-medium text-warning-text">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{repeatWarning}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <Checkbox id="use-repeat" checked={confirmedRepeat} onCheckedChange={(v) => setConfirmedRepeat(v === true)} />
                    <Label htmlFor="use-repeat" className="font-normal">Yes, publish it again</Label>
                  </div>
                </div>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border p-3 text-sm">
                <dt className="text-muted-foreground">Talk</dt><dd className="font-medium">{title}</dd>
                <dt className="text-muted-foreground">Mandatory</dt><dd>{mandatory ? "Yes" : "No"}</dd>
                {deliveryDate && (<><dt className="text-muted-foreground">Delivery</dt><dd className="tabular-nums">{ukDate(deliveryDate)}</dd></>)}
                {dueDate && (<><dt className="text-muted-foreground">Sign by</dt><dd className="tabular-nums">{ukDate(dueDate)}</dd></>)}
              </dl>
            </>
          )}
        </div>

        {step > 0 && (
          <p className="flex items-center gap-2 border-t bg-primary/5 px-5 py-3 text-sm font-medium" data-testid="sign-off-summary">
            <Users className="h-4 w-4 text-primary" />
            {people} {people === 1 ? "person" : "people"}{groups ? ` in ${groups}` : ""} will be asked to sign
          </p>
        )}
        <DialogFooter className="border-t p-4">
          <Button variant="outline" disabled={busy} onClick={() => (step === 0 ? onOpenChange(false) : setStep((s) => s - 1))}>
            {step === 0 ? "Cancel" : "Back"}
          </Button>
          {step < 2
            ? <Button onClick={next}>Next</Button>
            : <Button onClick={publish} disabled={busy}>{busy ? "Publishing…" : scheduled ? "Schedule talk" : "Publish now"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
