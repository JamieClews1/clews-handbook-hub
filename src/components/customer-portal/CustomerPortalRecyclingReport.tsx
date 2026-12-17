import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { format, subDays } from "date-fns";
import { Download, FileSpreadsheet, FileText, Receipt, Save } from "lucide-react";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OrderFileViewer, type OrderFileToView } from "@/components/orders/OrderFileViewer";
import { useToast } from "@/hooks/use-toast";
import { friendlyJobSite, historicalJobTonnes, portalDate, portalDateRange, portalMoney, portalOrderNumber, portalService, portalTicketTonnes, portalTotalTonnes, portalWaste, type PortalJob, type PortalSite } from "@/lib/customer-portal";
import { jobCharges } from "@/lib/portal-job-charges";
import { printMidweighTicket } from "@/lib/imported-ticket-print";
import { PortalError, PortalLoading, PortalPageTitle } from "./PortalStates";

interface Props {
  customerId: string;
  customerName: string;
  jobs: PortalJob[];
  allJobs: PortalJob[];
  sites: PortalSite[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  onSaved: () => void;
  onOpenInvoice: (invoice: string) => void;
}

export function CustomerPortalRecyclingReport({ customerId, customerName, jobs, allJobs, sites, isLoading, error, onRetry, onSaved, onOpenInvoice }: Props) {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [openJob, setOpenJob] = useState<string | null>(null);
  const [editingPo, setEditingPo] = useState<string | null>(null);
  const [poValue, setPoValue] = useState("");
  const [savingPo, setSavingPo] = useState(false);
  const [viewing, setViewing] = useState<OrderFileToView | null>(null);
  const from = searchParams.get("reportFrom") ?? format(subDays(new Date(), 30), "yyyy-MM-dd");
  const to = searchParams.get("reportTo") ?? format(new Date(), "yyyy-MM-dd");
  const updateDates = (changes: Record<string, string>) => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(changes)) next.set(key, value);
    return next;
  });
  const filtered = useMemo(() => jobs.filter((job) => job.job_date && job.job_date >= from && job.job_date <= to).sort((a, b) => (a.job_date ?? "").localeCompare(b.job_date ?? "") || a.job_number.localeCompare(b.job_number, undefined, { numeric: true })), [jobs, from, to]);
  const jobNumbers = useMemo(() => Array.from(new Set(filtered.map((job) => job.job_number))), [filtered]);
  const paperwork = useQuery({
    queryKey: ["recycling-paperwork-v2", jobNumbers.join(",")],
    enabled: !isLoading && !error,
    queryFn: async () => {
      if (!jobNumbers.length) return { pods: new Set<string>(), wtns: new Set<string>() };
      const [podResult, wtnResult] = await Promise.all([supabase.functions.invoke("pod-lookup", { body: { job_numbers: jobNumbers } }), supabase.functions.invoke("wtn-lookup", { body: { job_numbers: jobNumbers } })]);
      if (podResult.error) throw podResult.error;
      if (wtnResult.error) throw wtnResult.error;
      return { pods: new Set<string>((podResult.data?.available ?? []).map(String)), wtns: new Set<string>((wtnResult.data?.available ?? []).map(String)) };
    },
  });
  const weight = filtered.reduce((sum, job) => sum + (historicalJobTonnes(job) ?? 0), 0);
  const missingCharges = filtered.filter((job) => jobCharges(job.raw).total == null).length;
  const charged = filtered.reduce((sum, job) => sum + (jobCharges(job.raw).total ?? 0), 0);
  const summary = Object.values(filtered.reduce<Record<string, { name: string; jobs: number; weight: number }>>((result, job) => {
    const name = portalWaste(job).label;
    result[name] ??= { name, jobs: 0, weight: 0 };
    result[name].jobs += 1;
    result[name].weight += historicalJobTonnes(job) ?? 0;
    return result;
  }, {})).sort((a, b) => b.weight - a.weight);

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

  const exportRows = () => filtered.map((job) => {
    const charges = jobCharges(job.raw);
    return { Date: portalDate(job.job_date), Job: job.job_number, "Order no.": portalOrderNumber(job) ?? "Not given", Invoice: job.invoice_number ?? "", Site: friendlyJobSite(job, sites), Service: portalService(job), Waste: portalWaste(job).label, Vehicle: job.vehicle_registration ?? "", "Weight (t)": historicalJobTonnes(job) ?? "", "Net (£)": charges.total ?? "", "Cost of waste (£)": charges.waste ?? "", "Haulage (£)": charges.haulage ?? "", "Added items (£)": charges.added ?? "" };
  });

  const downloadExcel = () => {
    const workbook = XLSX.utils.book_new();
    const summaryRows = [["Recycling report"], ["Customer", customerName], ["Dates", portalDateRange(from, to)], ["Jobs", filtered.length], ["Waste handled", portalTotalTonnes(weight)], ["Charged", missingCharges ? "To confirm" : charged], []];
    const detail = exportRows();
    const sheet = XLSX.utils.aoa_to_sheet(summaryRows);
    XLSX.utils.sheet_add_json(sheet, detail, { origin: -1 });
    XLSX.utils.book_append_sheet(workbook, sheet, "Recycling report");
    XLSX.writeFile(workbook, `recycling-report-${from}-to-${to}.xlsx`);
  };

  const downloadPdf = () => {
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const columns = [12, 35, 58, 90, 115, 165, 225, 268];
    const headers = ["Date", "Job", "Order no.", "Invoice", "Service", "Waste", "Weight", "Net"];
    doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(22, 32, 27); doc.text("Recycling report", 12, 12);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(`${customerName} · ${portalDateRange(from, to)}`, 12, 30);
    doc.text(`${filtered.length} jobs · ${portalTotalTonnes(weight)} · ${missingCharges ? "Charges to confirm" : portalMoney(charged)}`, 12, 36);
    let y = 44;
    // Place the table header below the report title on the first page and at the top thereafter.
    doc.setFont("helvetica", "bold"); doc.setFontSize(8);
    headers.forEach((header, index) => doc.text(header, columns[index], y));
    y += 6;
    doc.setFont("helvetica", "normal"); doc.setTextColor(22, 32, 27);
    filtered.forEach((job) => {
      if (y > 190) { doc.addPage(); y = 16; headers.forEach((header, index) => doc.text(header, columns[index], y)); y += 6; }
      const values = [format(new Date(`${job.job_date}T00:00:00`), "d MMM"), job.job_number, portalOrderNumber(job) ?? "Not given", job.invoice_number ?? "–", portalService(job), portalWaste(job).name, portalTicketTonnes(job), jobCharges(job.raw).total == null ? "To confirm" : portalMoney(jobCharges(job.raw).total)];
      doc.setFontSize(7);
      values.forEach((value, index) => doc.text(String(value), columns[index], y, { maxWidth: index === values.length - 1 ? 18 : columns[index + 1] - columns[index] - 3 }));
      y += 7;
    });
    doc.save(`recycling-report-${from}-to-${to}.pdf`);
  };

  const savePo = async (job: PortalJob) => {
    if (!poValue.trim()) return;
    setSavingPo(true);
    try {
      const { error: updateError } = await supabase.from("data_hub_jobs").update({ order_number_override: poValue.trim() }).eq("id", job.id);
      if (updateError) throw updateError;
      const { data: { user } } = await supabase.auth.getUser();
      await supabase.functions.invoke("po-change-notification", { body: { notificationEmail: "orders@clewsrecycling.co.uk", recipients: ["orders@clewsrecycling.co.uk", "sharon@clewsrecycling.co.uk"], customerName, changedBy: user?.email || "Customer portal user", changes: [{ siteName: friendlyJobSite(job, sites), jobNumber: job.job_number, jobDate: job.job_date ?? "", oldPONumber: portalOrderNumber(job), newPONumber: poValue.trim() }] } });
      await supabase.from("po_pending_changes").insert({ customer_id: customerId, customer_name: customerName, user_id: user?.id, changed_by: user?.email || "Customer portal user", notification_email: "orders@clewsrecycling.co.uk", job_id: job.id, site_name: friendlyJobSite(job, sites), job_number: job.job_number, job_date: job.job_date ?? "", old_po_number: portalOrderNumber(job), new_po_number: poValue.trim(), sent: true, sent_at: new Date().toISOString() });
      toast({ title: "PO number saved", description: "The office has been told." });
      setEditingPo(null);
      onSaved();
    } catch {
      toast({ title: "PO number could not be saved", description: "Please try again or contact the office.", variant: "destructive" });
    } finally { setSavingPo(false); }
  };

  if (isLoading) return <><PortalPageTitle title="Recycling report" /><PortalLoading rows={7} label="Loading your recycling report" /></>;
  if (error) return <><PortalPageTitle title="Recycling report" /><PortalError message="Your recycling report could not be loaded." onRetry={onRetry} /></>;

  return (
    <div className="space-y-6">
      <PortalPageTitle title="Recycling report" description={`${sites.length === 1 ? sites[0].site_name : "All sites"} · ${portalDateRange(from, to)}`} action={<div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!filtered.length} onClick={downloadExcel}><FileSpreadsheet className="h-4 w-4" /> Download Excel</Button><Button variant="outline" disabled={!filtered.length} onClick={downloadPdf}><Download className="h-4 w-4" /> Download PDF</Button></div>} />
      <div className="flex flex-wrap gap-3"><div className="space-y-2"><Label htmlFor="report-from">From</Label><Input id="report-from" type="date" value={from} max={to} onChange={(event) => updateDates({ reportFrom: event.target.value })} /></div><div className="space-y-2"><Label htmlFor="report-to">To</Label><Input id="report-to" type="date" value={to} min={from} onChange={(event) => updateDates({ reportTo: event.target.value })} /></div></div>
      <div className="grid gap-4 sm:grid-cols-3">{[{ value: String(filtered.length), label: "Jobs" }, { value: portalTotalTonnes(weight), label: "Waste handled" }, { value: missingCharges ? "To confirm" : portalMoney(charged), label: missingCharges ? `${missingCharges} jobs need a recorded total` : "Charged in the period" }].map((stat) => <Card key={stat.label}><CardContent className="p-5"><p className="text-[28px] font-bold tabular-nums">{stat.value}</p><p className="mt-2 text-sm text-muted-foreground">{stat.label}</p></CardContent></Card>)}</div>
      <Card><CardHeader><CardTitle>By waste type</CardTitle></CardHeader><CardContent><div className="mb-5 flex h-3 overflow-hidden rounded-full bg-muted">{summary.map((row, index) => <div key={row.name} className={index === 0 ? "bg-primary" : "bg-primary/50"} style={{ width: `${weight ? row.weight / weight * 100 : 0}%` }} />)}</div><ul className="space-y-3">{summary.map((row, index) => <li key={row.name} className="grid gap-2 text-sm sm:grid-cols-[1fr_auto_auto]"><span className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${index === 0 ? "bg-primary" : "bg-primary/50"}`} />{row.name}</span><span className="text-muted-foreground">{row.jobs} jobs</span><span className="font-semibold">{portalTotalTonnes(row.weight)} · {weight ? (row.weight / weight * 100).toFixed(1) : "0.0"}%</span></li>)}</ul></CardContent></Card>
      {paperwork.isLoading ? <PortalLoading rows={4} label="Checking job paperwork" /> : paperwork.error ? <PortalError message="The report is ready, but paperwork availability could not be checked." onRetry={() => paperwork.refetch()} /> : <div className="overflow-x-auto rounded-[10px] border bg-card"><Table><TableHeader><TableRow className="portal-table-head"><TableHead>Date</TableHead><TableHead>Job</TableHead><TableHead>Order no.</TableHead><TableHead>Invoice</TableHead><TableHead>Service</TableHead><TableHead>Waste</TableHead><TableHead className="text-right">Weight</TableHead><TableHead>Paperwork</TableHead></TableRow></TableHeader><TableBody>
        {filtered.map((job) => {
          const charges = jobCharges(job.raw);
          const wb = job.source === "midweigh" ? job : allJobs.find((candidate) => candidate.source === "midweigh" && candidate.linked_skip_job === job.job_number);
          const isOpen = openJob === job.id;
          return <Fragment key={job.id}><TableRow className="cursor-pointer" onClick={() => setOpenJob(isOpen ? null : job.id)}><TableCell>{portalDate(job.job_date)}</TableCell><TableCell><Button variant="link" className="h-auto p-0 font-semibold" onClick={(event) => { event.stopPropagation(); setOpenJob(isOpen ? null : job.id); }}>{job.job_number}</Button></TableCell><TableCell>{portalOrderNumber(job) ?? "Not given"}</TableCell><TableCell>{job.invoice_number ? <Button variant="link" className="h-auto p-0" onClick={(event) => { event.stopPropagation(); onOpenInvoice(job.invoice_number as string); }}>{job.invoice_number}</Button> : "–"}</TableCell><TableCell>{portalService(job)}</TableCell><TableCell>{portalWaste(job).name}</TableCell><TableCell className="whitespace-nowrap text-right font-semibold">{portalTicketTonnes(job)}</TableCell><TableCell onClick={(event) => event.stopPropagation()}><div className="flex flex-wrap gap-1">{paperwork.data?.pods.has(job.job_number) && <Button size="sm" variant="outline" onClick={() => setViewing(file("POD", job.job_number))}>POD</Button>}{paperwork.data?.wtns.has(job.job_number) && <Button size="sm" variant="outline" onClick={() => setViewing(file("WTN", job.job_number))}>WTN</Button>}{wb && <Button size="sm" variant="outline" onClick={() => printMidweighTicket(wb.id).catch(() => toast({ title: "Could not open the ticket", variant: "destructive" }))}><Receipt className="h-4 w-4" /> Ticket</Button>}</div></TableCell></TableRow>{isOpen && <TableRow><TableCell colSpan={8} className="bg-muted/30 p-5"><div className="grid gap-5 text-sm md:grid-cols-2 xl:grid-cols-4"><div><p className="text-muted-foreground">Site</p><p className="mt-1 font-medium">{friendlyJobSite(job, sites)}</p></div><div><p className="text-muted-foreground">Vehicle</p><p className="mt-1 font-medium">{job.vehicle_registration || "Not recorded"}</p></div><div><p className="text-muted-foreground">Net / waste / haulage / added</p><p className="mt-1 font-medium">{[charges.total, charges.waste, charges.haulage, charges.added].map((value) => portalMoney(value)).join(" · ")}</p></div><div><p className="text-muted-foreground">Customer</p><p className="mt-1 font-medium">{job.customer || customerName}</p></div></div><div className="mt-4 flex flex-wrap items-end gap-2">{editingPo === job.id ? <><Input aria-label={`PO for job ${job.job_number}`} className="max-w-xs" value={poValue} onChange={(event) => setPoValue(event.target.value)} /><Button size="sm" disabled={savingPo || !poValue.trim()} onClick={() => savePo(job)}><Save className="h-4 w-4" /> Save PO</Button><Button size="sm" variant="ghost" onClick={() => setEditingPo(null)}>Cancel</Button></> : <Button size="sm" variant="outline" onClick={() => { setEditingPo(job.id); setPoValue(portalOrderNumber(job) ?? ""); }}>Change PO number</Button>}</div></TableCell></TableRow>}</Fragment>;
        })}
        {!filtered.length && <TableRow><TableCell colSpan={8} className="py-10 text-center text-muted-foreground">No jobs were found for this period.</TableCell></TableRow>}
      </TableBody></Table></div>}
      <OrderFileViewer file={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
