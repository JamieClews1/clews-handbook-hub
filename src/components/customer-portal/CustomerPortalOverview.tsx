import { useMemo, useState } from "react";
import { ArrowRight, CalendarDays, FileText, Package, Plus, Receipt, Sparkles } from "lucide-react";
import { format, subDays, subMonths } from "date-fns";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { CustomerPortalSnapshot } from "@/hooks/useCustomerPortalData";
import { customerBookingStatus, portalCount, portalDate, portalHasMissingPo, portalMoney, portalService, portalSiteName, portalTotalTonnes, portalWaste } from "@/lib/customer-portal";
import { historicalJobTonnes } from "@/lib/historical-invoices";
import { PortalPaidBadge } from "./CustomerPortalInvoices";
import { jobCharges } from "@/lib/portal-job-charges";
import { estimatePortalContainers } from "@/lib/customer-portal-stock";
import { PortalError, PortalLoading, StatusChip } from "./PortalStates";

interface Props {
  customerId: string;
  customerName: string;
  selectedSiteId: string;
  data: CustomerPortalSnapshot;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  onNavigate: (section: string, extra?: Record<string, string>) => void;
  readOnly?: boolean;
}

export function CustomerPortalOverview({ customerId, customerName, selectedSiteId, data, isLoading, error, onRetry, onNavigate, readOnly = false }: Props) {
  const [question, setQuestion] = useState("");
  const today = format(new Date(), "yyyy-MM-dd");
  const thirtyDaysAgo = format(subDays(new Date(), 30), "yyyy-MM-dd");
  const sixMonthsAgo = format(subMonths(new Date(), 6), "yyyy-MM-dd");
  const periodJobs = useMemo(() => data.reportJobs.filter((job) => job.job_date && job.job_date >= thirtyDaysAgo && job.job_date <= today), [data.reportJobs, thirtyDaysAgo, today]);
  const missingPo = useMemo(() => data.reportJobs.filter((job) => job.job_date && job.job_date >= sixMonthsAgo && job.job_date <= today && portalHasMissingPo(job)), [data.reportJobs, sixMonthsAgo, today]);
  const containers = useMemo(() => estimatePortalContainers(data.jobs, data.selectedSites), [data.jobs, data.selectedSites]);
  const upcoming = useMemo(() => {
    const booked = data.bookings.filter((booking) => booking.collection_date && booking.collection_date >= today && !["completed", "cancelled"].includes(booking.status)).map((booking) => ({
      id: booking.id,
      reference: booking.booking_reference,
      date: booking.collection_date as string,
      site: portalSiteName(booking.site_id, data.selectedSites),
      service: `${booking.service_type === "collection" ? "Collection" : booking.service_type === "delivery" ? "Delivery" : booking.service_type === "wait_and_load" ? "Wait and load" : "Exchange"} · ${booking.container_type ?? "Container to confirm"}`,
      waste: booking.waste_type || "Waste type to confirm",
      status: customerBookingStatus(booking.status),
      needs: !booking.waste_type?.trim(),
    }));
    const scheduled = data.jobs.filter((job) => job.source === "skiptrak" && job.job_date && job.job_date > today).map((job) => ({
      id: job.id,
      reference: job.job_number,
      date: job.job_date as string,
      site: job.site ?? "Site to confirm",
      service: portalService(job),
      waste: portalWaste(job).name,
      status: "Booked" as const,
      needs: portalWaste(job).needsConfirmation,
    }));
    return [...booked, ...scheduled].sort((a, b) => a.date.localeCompare(b.date) || a.reference.localeCompare(b.reference));
  }, [data.bookings, data.jobs, data.selectedSites, today]);
  const needsWaste = upcoming.filter((item) => item.needs).length;
  const weight = periodJobs.reduce((sum, job) => sum + (historicalJobTonnes(job) ?? 0), 0);
  const missingCharges = periodJobs.filter((job) => jobCharges(job.raw).total == null).length;
  const charged = periodJobs.reduce((sum, job) => sum + (jobCharges(job.raw).total ?? 0), 0);
  const wasteGroups = Object.values(periodJobs.reduce<Record<string, { name: string; weight: number }>>((groups, job) => {
    const name = portalWaste(job).label;
    groups[name] ??= { name, weight: 0 };
    groups[name].weight += historicalJobTonnes(job) ?? 0;
    return groups;
  }, {})).sort((a, b) => b.weight - a.weight);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  if (isLoading) return <><div className="mb-8"><h1 className="text-[28px] font-bold">{greeting}</h1><p className="mt-2 text-muted-foreground">{customerName}</p></div><PortalLoading rows={6} label="Loading your overview" /></>;
  if (error) return <PortalError message="Your overview could not be loaded. No figures are shown until the data is available." onRetry={onRetry} />;

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-[28px] font-bold">{greeting}</h1>
          <p className="mt-2 text-base text-muted-foreground">{customerName} · {data.sites.length} site{data.sites.length === 1 ? "" : "s"} · Questions? 01788 541549</p>
        </div>
        {!readOnly && <Button size="lg" onClick={() => onNavigate("bookings", { book: "1" })}><Plus className="h-5 w-5" /> Book a service</Button>}
      </div>

      <Card>
        <CardHeader className="flex-row items-center gap-3 space-y-0">
          <CardTitle>Needs you</CardTitle>
          {(missingPo.length > 0 || needsWaste > 0) && <StatusChip tone="warning">{Number(missingPo.length > 0) + Number(needsWaste > 0)} to do</StatusChip>}
        </CardHeader>
        <CardContent className="divide-y p-0">
          {missingPo.length > 0 && (
            <div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
              <div><p className="font-semibold">{missingPo.length} completed job{missingPo.length === 1 ? "" : "s"} need a PO number</p><p className="mt-1 text-sm text-muted-foreground">Completed jobs in the last 6 months · one PO can cover several jobs of the same waste</p></div>
              {!readOnly && <Button onClick={() => onNavigate("po")}>Add PO numbers</Button>}
            </div>
          )}
          {needsWaste > 0 && (
            <div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
              <div><p className="font-semibold">Waste type to confirm on {needsWaste} upcoming service{needsWaste === 1 ? "" : "s"}</p><p className="mt-1 text-sm text-muted-foreground">Check the details with the office before the service</p></div>
              <Button variant="outline" onClick={() => onNavigate("bookings", { filter: "needs" })}>Review services</Button>
            </div>
          )}
          {missingPo.length === 0 && needsWaste === 0 && <p className="p-5 text-muted-foreground">Nothing needs you right now.</p>}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0"><div><CardTitle>Coming up</CardTitle><p className="mt-1 text-sm text-muted-foreground">Next services</p></div><Button variant="link" onClick={() => onNavigate("bookings")}>See all {upcoming.length}</Button></CardHeader>
          <CardContent className="divide-y p-0">
            {upcoming.slice(0, 4).map((item) => <div key={item.id} className="flex items-center gap-4 p-4"><div className="min-w-0 flex-1"><p className="font-semibold">{portalDate(item.date, true)}</p><p className="mt-1 text-sm">{item.service}</p><p className="text-sm text-muted-foreground">{item.site} · {item.waste}</p></div><StatusChip tone={item.needs ? "warning" : "default"}>{item.needs ? "Needs you" : item.status}</StatusChip></div>)}
            {!upcoming.length && <p className="p-5 text-sm text-muted-foreground">No services are booked yet.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>On your sites</CardTitle><p className="text-sm text-muted-foreground">{containers.reduce((sum, item) => sum + item.count, 0)} containers</p></CardHeader>
          <CardContent className="divide-y p-0">
            {containers.slice(0, 4).map((container) => <div key={container.key} className="flex items-center gap-3 p-4"><div className="min-w-0 flex-1"><p className="font-semibold">{container.containerType} · {container.siteName}</p><p className="text-sm text-muted-foreground">Last emptied {portalDate(container.lastActivityDate)}{container.daysOnSite > 0 ? ` · ${portalCount(container.daysOnSite, "day")} on site` : ""}</p></div>{!readOnly && <Button variant="link" onClick={() => onNavigate("bookings", { book: "1", container: container.key })}>Book</Button>}</div>)}
            {!containers.length && <p className="p-5 text-sm text-muted-foreground">No containers are estimated on the selected sites.</p>}
          </CardContent>
        </Card>
      </div>

      <section>
        <div className="mb-4 flex flex-wrap items-baseline gap-3"><h2 className="text-lg font-semibold">Last 30 days</h2><span className="text-sm text-muted-foreground">{portalDate(thirtyDaysAgo)} – {portalDate(today)} · {data.selectedSites.length === data.sites.length ? "all sites" : data.selectedSites[0]?.site_name}</span></div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[{ label: "Jobs done", value: String(periodJobs.length), note: "Exchanges and weighbridge tickets", icon: CalendarDays }, { label: "Waste handled", value: portalTotalTonnes(weight), note: wasteGroups.map((group) => `${weight ? (group.weight / weight * 100).toFixed(1) : "0.0"}% ${group.name}`).join(", ") || "No waste recorded", icon: Package }, { label: "Charged in the period", value: missingCharges ? "To confirm" : portalMoney(charged), note: missingCharges ? `${portalCount(missingCharges, "job")} ${missingCharges === 1 ? "has" : "have"} no recorded total` : "From your recycling report", icon: FileText }, { label: "Jobs without a PO", value: String(missingPo.length), note: "Add them so invoices can be paid", icon: Receipt }].map((stat) => <Card key={stat.label}><CardContent className="p-5"><stat.icon className="h-5 w-5 text-muted-foreground" /><p className="mt-4 text-[28px] font-bold tabular-nums">{stat.value}</p><p className="mt-2 font-semibold">{stat.label}</p><p className="mt-1 text-sm text-muted-foreground">{stat.note}</p></CardContent></Card>)}
        </div>
      </section>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle>Latest invoices</CardTitle><Button variant="link" onClick={() => onNavigate("invoices")}>All invoices</Button></CardHeader>
        <CardContent className="divide-y p-0">
          {data.invoices.slice(0, 3).map((invoice) => <button key={invoice.invoice} className="flex w-full items-center gap-4 p-4 text-left hover:bg-muted/50" onClick={() => onNavigate("invoices", { invoice: invoice.invoice })}><div className="min-w-0 flex-1"><p className="font-semibold">Invoice {invoice.invoice}</p><p className="text-sm text-muted-foreground">{portalDate(invoice.from)}{invoice.from !== invoice.to ? ` – ${portalDate(invoice.to)}` : ""} · {portalCount(invoice.jobs.length, "job")} · {invoice.sites[0] ?? "Your sites"}</p></div>{invoice.paidOn && <PortalPaidBadge paidOn={invoice.paidOn} />}<span className="font-semibold tabular-nums">{portalMoney(invoice.totals.gross)}</span><ArrowRight className="h-4 w-4 text-muted-foreground" /></button>)}
          {!data.invoices.length && <p className="p-5 text-sm text-muted-foreground">No invoices are recorded for the selected sites.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4">
          <form className="flex flex-col gap-3 sm:flex-row" onSubmit={(event) => { event.preventDefault(); onNavigate("help", question.trim() ? { ask: question.trim() } : { assistant: "1" }); }}>
            <Sparkles className="mt-3 h-5 w-5 shrink-0 text-primary" />
            <Input aria-label="Ask One about your jobs or invoices" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask One about your jobs, invoices or paperwork" />
            <Button type="submit" variant="outline">Ask</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
