import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { format, subDays } from "date-fns";
import { Download, FileText, Receipt } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { OrderFileViewer, type OrderFileToView } from "@/components/orders/OrderFileViewer";
import { friendlyJobSite, portalDate, portalOrderNumber, portalService, portalWaste, type PortalJob, type PortalSite } from "@/lib/customer-portal";
import { printMidweighTicket } from "@/lib/imported-ticket-print";
import { PortalError, PortalLoading } from "./PortalStates";

interface Props {
  jobs: PortalJob[];
  sites: PortalSite[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

export function CustomerPortalPods({ jobs, sites, isLoading, error, onRetry }: Props) {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [viewing, setViewing] = useState<OrderFileToView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const from = searchParams.get("documentsFrom") ?? format(subDays(new Date(), 30), "yyyy-MM-dd");
  const to = searchParams.get("documentsTo") ?? format(new Date(), "yyyy-MM-dd");
  const search = searchParams.get("documentSearch") ?? "";
  const update = (changes: Record<string, string | null>) => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
    return next;
  });
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return jobs.filter((job) => {
      if (!job.job_date || job.job_date < from || job.job_date > to) return false;
      if (!term) return true;
      return [job.job_number, portalOrderNumber(job), job.site, job.waste_description, job.container_type].some((value) => value?.toLowerCase().includes(term));
    });
  }, [jobs, from, to, search]);
  const jobNumbers = useMemo(() => Array.from(new Set(filtered.map((job) => job.job_number))), [filtered]);
  const availability = useQuery({
    queryKey: ["portal-documents-v2", jobNumbers.join(",")],
    enabled: !isLoading && !error,
    queryFn: async () => {
      if (!jobNumbers.length) return { pods: new Set<string>(), wtns: new Set<string>() };
      const [podResult, wtnResult] = await Promise.all([
        supabase.functions.invoke("pod-lookup", { body: { job_numbers: jobNumbers } }),
        supabase.functions.invoke("wtn-lookup", { body: { job_numbers: jobNumbers } }),
      ]);
      if (podResult.error) throw podResult.error;
      if (wtnResult.error) throw wtnResult.error;
      return { pods: new Set<string>((podResult.data?.available ?? []).map(String)), wtns: new Set<string>((wtnResult.data?.available ?? []).map(String)) };
    },
  });
  const rows = filtered.filter((job) => availability.data?.pods.has(job.job_number) || availability.data?.wtns.has(job.job_number) || job.source === "midweigh" || jobs.some((candidate) => candidate.source === "midweigh" && candidate.linked_skip_job === job.job_number));

  const file = (kind: "POD" | "WTN", jobNumber: string): OrderFileToView => ({
    name: `${kind} ${jobNumber}.pdf`,
    load: async () => {
      const { data, error: functionError } = await supabase.functions.invoke(kind === "POD" ? "pod-lookup" : "wtn-lookup", { body: { job_number: jobNumber } });
      if (functionError) throw functionError;
      if (!data?.url) throw new Error("No document on file");
      const response = await fetch(data.url);
      if (!response.ok) throw new Error("Could not load the document");
      return await response.blob();
    },
  });

  const heading = <div><h2 className="text-xl font-semibold">Job paperwork</h2><p className="mt-1 text-sm text-muted-foreground">Proof of delivery, waste transfer notes and weighbridge tickets for your jobs</p></div>;

  if (isLoading) return <div className="space-y-5">{heading}<PortalLoading rows={6} label="Loading your documents" /></div>;
  if (error) return <div className="space-y-5">{heading}<PortalError message="Your documents could not be loaded." onRetry={onRetry} /></div>;

  return (
    <div className="space-y-5">
      {heading}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[180px_180px_minmax(240px,1fr)]">
        <div className="space-y-2"><Label htmlFor="documents-from">From</Label><Input id="documents-from" type="date" value={from} max={to} onChange={(event) => update({ documentsFrom: event.target.value })} /></div>
        <div className="space-y-2"><Label htmlFor="documents-to">To</Label><Input id="documents-to" type="date" value={to} min={from} onChange={(event) => update({ documentsTo: event.target.value })} /></div>
        <div className="space-y-2"><Label htmlFor="document-search">Search</Label><Input id="document-search" placeholder="Job, order, site or waste" value={search} onChange={(event) => update({ documentSearch: event.target.value })} /></div>
      </div>
      {availability.isLoading ? <PortalLoading rows={5} label="Finding available documents" /> : availability.error ? <PortalError message="Document availability could not be checked." onRetry={() => availability.refetch()} /> : (
        <div className="overflow-x-auto rounded-[10px] border bg-card"><Table><TableHeader><TableRow className="portal-table-head"><TableHead>Date</TableHead><TableHead>Job</TableHead><TableHead>Order no.</TableHead><TableHead>Site</TableHead><TableHead>Service</TableHead><TableHead>Waste</TableHead><TableHead>Paperwork</TableHead></TableRow></TableHeader><TableBody>
          {rows.map((job) => {
            const wb = job.source === "midweigh" ? job : jobs.find((candidate) => candidate.source === "midweigh" && candidate.linked_skip_job === job.job_number);
            return <TableRow key={job.id}><TableCell>{portalDate(job.job_date)}</TableCell><TableCell className="font-semibold">{job.job_number}</TableCell><TableCell>{portalOrderNumber(job) ?? "Not given"}</TableCell><TableCell>{friendlyJobSite(job, sites)}</TableCell><TableCell>{portalService(job)}</TableCell><TableCell>{portalWaste(job).label}</TableCell><TableCell><div className="flex flex-wrap gap-2">{availability.data?.pods.has(job.job_number) && <Button size="sm" variant="outline" onClick={() => setViewing(file("POD", job.job_number))}><FileText className="h-4 w-4" /> POD</Button>}{availability.data?.wtns.has(job.job_number) && <Button size="sm" variant="outline" onClick={() => setViewing(file("WTN", job.job_number))}><Download className="h-4 w-4" /> WTN</Button>}{wb && <Button size="sm" variant="outline" disabled={busy === job.id} onClick={async () => { setBusy(job.id); try { await printMidweighTicket(wb.id); } catch { toast({ title: "Could not open the weighbridge ticket", variant: "destructive" }); } finally { setBusy(null); } }}><Receipt className="h-4 w-4" /> Ticket</Button>}</div></TableCell></TableRow>;
          })}
          {!rows.length && <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">No documents were found for these filters.</TableCell></TableRow>}
        </TableBody></Table></div>
      )}
      <OrderFileViewer file={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
