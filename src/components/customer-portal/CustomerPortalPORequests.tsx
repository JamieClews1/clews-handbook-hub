import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addMonths, format, subMonths } from "date-fns";
import { ArrowLeft, CheckCircle2, Loader2, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { friendlyJobSite, historicalJobTonnes, poChargeSummary, portalDate, portalHasMissingPo, portalMoney, portalService, portalTicketTonnes, portalTotalTonnes, portalWaste, type PortalJob, type PortalSite } from "@/lib/customer-portal";
import { PortalError, PortalLoading, PortalPageTitle } from "./PortalStates";

const ALWAYS_NOTIFY = ["orders@clewsrecycling.co.uk", "sharon@clewsrecycling.co.uk"];

type Group = { key: string; waste: string; periodLabel: string | null; jobs: PortalJob[] };

interface Props {
  customerId: string;
  customerName: string;
  jobs: PortalJob[];
  sites: PortalSite[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  onSaved: () => void;
  onClose: () => void;
}

export function CustomerPortalPORequests({ customerId, customerName, jobs, sites, isLoading, error, onRetry, onSaved, onClose }: Props) {
  const { toast } = useToast();
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const customerQuery = useQuery({
    queryKey: ["portal-po-settings", customerId],
    queryFn: async () => {
      const { data, error: settingsError } = await supabase.from("customers").select("po_notification_email, po_spans_periods").eq("id", customerId).maybeSingle();
      if (settingsError) throw settingsError;
      return data;
    },
  });

  const groups = useMemo<Group[]>(() => {
    const today = format(new Date(), "yyyy-MM-dd");
    const start = format(subMonths(new Date(), 6), "yyyy-MM-dd");
    const perPeriod = customerName.toLowerCase().includes("biffa") && !customerQuery.data?.po_spans_periods;
    const map = new Map<string, Group>();
    for (const job of jobs) {
      if (!job.job_date || job.job_date < start || job.job_date > today || !portalHasMissingPo(job)) continue;
      const waste = portalWaste(job).label;
      let periodKey = "";
      let periodLabel: string | null = null;
      if (perPeriod) {
        const date = new Date(`${job.job_date}T00:00:00`);
        const shifted = date.getDate() > 21 ? addMonths(date, 1) : date;
        periodKey = format(shifted, "yyyy-MM");
        periodLabel = `${format(shifted, "MMMM yyyy")} (22 ${format(subMonths(shifted, 1), "MMM")} – 21 ${format(shifted, "MMM")})`;
      }
      const key = `${periodKey}::${waste}`;
      const group = map.get(key) ?? { key, waste, periodLabel, jobs: [] };
      group.jobs.push(job);
      map.set(key, group);
    }
    return Array.from(map.values()).map((group) => ({ ...group, jobs: group.jobs.sort((a, b) => (b.job_date ?? "").localeCompare(a.job_date ?? "")) })).sort((a, b) => a.waste.localeCompare(b.waste));
  }, [jobs, customerName, customerQuery.data]);
  const totalMissing = groups.reduce((sum, group) => sum + group.jobs.length, 0);
  const ready = groups.flatMap((group) => {
    const po = inputs[group.key]?.trim();
    const selected = group.jobs.filter((job) => !excluded.has(job.id));
    return po && selected.length ? [{ group, po, jobs: selected }] : [];
  });

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, value: string) => setter((current) => {
    const next = new Set(current);
    next.has(value) ? next.delete(value) : next.add(value);
    return next;
  });

  const save = async () => {
    if (!ready.length) return;
    setSaving(true);
    const notificationEmail = customerQuery.data?.po_notification_email || "orders@clewsrecycling.co.uk";
    let savedCount = 0;
    let emailFailures = 0;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      for (const item of ready) {
        const ids = item.jobs.map((job) => job.id);
        const { error: updateError } = await supabase.from("data_hub_jobs").update({ order_number_override: item.po }).in("id", ids);
        if (updateError) throw updateError;
        savedCount += ids.length;
        const changes = item.jobs.map((job) => ({
          siteName: friendlyJobSite(job, sites),
          jobNumber: job.job_number,
          jobDate: job.job_date ? format(new Date(`${job.job_date}T00:00:00`), "dd/MM/yyyy") : "",
          oldPONumber: null,
          newPONumber: item.po,
        }));
        let sent = false;
        try {
          const { error: notifyError } = await supabase.functions.invoke("po-change-notification", {
            body: { notificationEmail, recipients: ALWAYS_NOTIFY, customerName, changedBy: user?.email || "Customer portal user", changes },
          });
          if (notifyError) throw notifyError;
          sent = true;
        } catch {
          emailFailures += 1;
        }
        await supabase.from("po_pending_changes").delete().in("job_id", ids).eq("sent", false);
        await supabase.from("po_pending_changes").insert(item.jobs.map((job, index) => ({
          customer_id: customerId,
          customer_name: customerName,
          user_id: user?.id,
          changed_by: user?.email || "Customer portal user",
          notification_email: notificationEmail,
          job_id: job.id,
          site_name: changes[index].siteName,
          job_number: job.job_number,
          job_date: changes[index].jobDate,
          old_po_number: null,
          new_po_number: item.po,
          sent,
          sent_at: sent ? new Date().toISOString() : null,
        })));
      }
      setInputs({});
      setExcluded(new Set());
      toast({ title: "PO numbers saved", description: `${savedCount} jobs updated.${emailFailures ? " The office notification needs attention." : " The office has been told."}` });
      onSaved();
      if (ready.reduce((sum, item) => sum + item.jobs.length, 0) === totalMissing) onClose();
    } catch {
      toast({ title: "PO numbers could not be saved", description: "No further changes were made. Please try again or contact the office.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return <><PortalPageTitle title="Add PO numbers" /><PortalLoading rows={5} label="Loading jobs that need a PO" /></>;
  if (error) return <><PortalPageTitle title="Add PO numbers" /><PortalError message="Jobs needing a PO could not be loaded." onRetry={onRetry} /></>;

  return (
    <div className="space-y-6">
      <PortalPageTitle
        title={`${totalMissing} job${totalMissing === 1 ? "" : "s"} need a PO number`}
        description="One PO number per waste type. A single PO can cover several jobs of the same waste. Completed jobs in the last 6 months."
        action={<Button variant="outline" onClick={onClose}><ArrowLeft className="h-4 w-4" /> Overview</Button>}
      />
      {!groups.length ? (
        <Card><CardContent className="flex flex-col items-center gap-3 py-10 text-center"><CheckCircle2 className="h-9 w-9 text-primary" /><p className="font-semibold">All completed jobs have a PO number</p><p className="text-sm text-muted-foreground">There are no outstanding PO requests for this period.</p></CardContent></Card>
      ) : groups.map((group) => {
        const selectedJobs = group.jobs.filter((job) => !excluded.has(job.id));
        const summary = poChargeSummary(selectedJobs);
        const weight = selectedJobs.reduce((sum, job) => sum + (historicalJobTonnes(job) ?? 0), 0);
        const shownJobs = expanded.has(group.key) ? group.jobs : group.jobs.slice(0, 5);
        return (
          <Card key={group.key}>
            <CardHeader>
              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
                <div><CardTitle>{group.waste}</CardTitle><p className="mt-2 text-sm text-muted-foreground">{selectedJobs.length} jobs · {portalTotalTonnes(weight)}{group.periodLabel ? ` · ${group.periodLabel}` : ""}</p><p className={`mt-2 text-sm font-semibold ${summary.missing ? "text-warning-text" : ""}`}>{summary.missing ? summary.label : `Net value ${portalMoney(summary.net)}`}</p></div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end"><div className="space-y-2"><Label htmlFor={`po-${group.key}`}>PO number</Label><Input id={`po-${group.key}`} value={inputs[group.key] ?? ""} onChange={(event) => setInputs((current) => ({ ...current, [group.key]: event.target.value }))} placeholder="e.g. COV392690" /></div><Button variant="outline" disabled={!inputs[group.key]?.trim() || !selectedJobs.length} onClick={() => document.getElementById("po-review")?.scrollIntoView()}>Use for {selectedJobs.length} job{selectedJobs.length === 1 ? "" : "s"}</Button></div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto"><Table><TableHeader><TableRow className="portal-table-head"><TableHead>Job</TableHead><TableHead>Date</TableHead><TableHead>Container</TableHead><TableHead>Site</TableHead><TableHead className="text-right">Weight</TableHead><TableHead>PO number</TableHead></TableRow></TableHeader><TableBody>{shownJobs.map((job) => <TableRow key={job.id} className={excluded.has(job.id) ? "opacity-50" : ""}><TableCell><div className="flex items-center gap-3"><Checkbox aria-label={`Include job ${job.job_number}`} checked={!excluded.has(job.id)} onCheckedChange={() => toggleSet(setExcluded, job.id)} /><span className="font-semibold">{job.job_number}</span></div></TableCell><TableCell>{portalDate(job.job_date)}</TableCell><TableCell>{portalService(job)}</TableCell><TableCell>{friendlyJobSite(job, sites)}</TableCell><TableCell className="text-right font-semibold">{portalTicketTonnes(job)}</TableCell><TableCell className="text-muted-foreground">{excluded.has(job.id) ? "Left unchanged" : inputs[group.key]?.trim() || "Uses the PO above"}</TableCell></TableRow>)}</TableBody></Table></div>
              {group.jobs.length > 5 && <Button variant="link" className="m-3" onClick={() => toggleSet(setExpanded, group.key)}>{expanded.has(group.key) ? "Show fewer jobs" : `Show the other ${group.jobs.length - 5} jobs`}</Button>}
            </CardContent>
          </Card>
        );
      })}
      {ready.length > 0 && <div id="po-review" className="sticky bottom-20 flex flex-col justify-between gap-4 rounded-[10px] border bg-primary-subtle p-5 sm:flex-row sm:items-center"><p className="text-sm"><span className="font-semibold">Review:</span> {ready.map((item) => `${item.po} for ${item.jobs.length} ${item.group.waste} jobs`).join("; ")}. The office is told straight away.</p><Button disabled={saving} onClick={save}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save PO numbers</Button></div>}
    </div>
  );
}
