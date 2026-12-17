import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRightLeft, Calendar, Check, Eye, Loader2, Package, Plus, Send, Truck } from "lucide-react";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import type { CustomerPortalSnapshot } from "@/hooks/useCustomerPortalData";
import { bookingNeedsWaste, bookingStatusClass, customerBookingStatus, portalCount, portalDate, portalService, portalSiteName, portalWaste, type PortalBooking } from "@/lib/customer-portal";
import { estimatePortalContainers, type PortalContainerEstimate } from "@/lib/customer-portal-stock";
import { CONTAINER_GROUPS, pricingSizeLabel } from "@/lib/container-taxonomy";
import { pricingContainerOptions, type PricingSize } from "@/lib/booking-container-options";
import { pickableWasteStreams, standardWasteName, type WasteStream } from "@/lib/waste-streams";
import { ChoicePill, PortalError, PortalLoading, PortalPageTitle, StatusChip } from "./PortalStates";

const SERVICES = [
  { value: "exchange", label: "Exchange" },
  { value: "collection", label: "Collection only" },
  { value: "delivery", label: "Delivery" },
  { value: "wait_and_load", label: "Wait and load" },
] as const;
type ServiceType = typeof SERVICES[number]["value"];

type Form = {
  service_type: ServiceType;
  site_id: string;
  container_type: string;
  waste_type: string;
  collection_date: string;
  po_number: string;
  special_instructions: string;
};

const emptyForm = (siteId = ""): Form => ({ service_type: "exchange", site_id: siteId, container_type: "", waste_type: "", collection_date: "", po_number: "", special_instructions: "" });

interface Props {
  customerId: string;
  customerName: string;
  data: CustomerPortalSnapshot;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  onSaved: () => void;
  onAskAbout: (reference: string) => void;
  readOnly?: boolean;
}

export const CustomerPortalBookings = ({ customerId, customerName, data, isLoading, error, onRetry, onSaved, onAskAbout, readOnly = false }: Props) => {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const bookingOpen = searchParams.get("book") === "1";
  const editId = searchParams.get("edit");
  const filter = searchParams.get("filter") ?? "all";
  const prefillKey = searchParams.get("container");
  const [step, setStep] = useState<"details" | "review">("details");
  const [form, setForm] = useState<Form>(() => emptyForm());
  const [containerGroup, setContainerGroup] = useState("Skip");
  const [otherWaste, setOtherWaste] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cancelBooking, setCancelBooking] = useState<PortalBooking | null>(null);
  const [viewBooking, setViewBooking] = useState<PortalBooking | null>(null);

  const containers = useMemo(() => estimatePortalContainers(data.jobs, data.selectedSites), [data.jobs, data.selectedSites]);
  const editing = data.bookings.find((booking) => booking.id === editId) ?? null;
  const sizesQuery = useQuery({
    queryKey: ["customer-booking-container-sizes"],
    queryFn: async () => {
      const { data: sizes, error: sizeError } = await supabase.from("pricing_skip_sizes").select("size_code, display_name, is_active").eq("is_active", true);
      if (sizeError) throw sizeError;
      return (sizes ?? []) as PricingSize[];
    },
  });
  const wasteStreams = useMemo(() => pickableWasteStreams("incoming", false), []);
  const serviceLabel = SERVICES.find((service) => service.value === form.service_type)?.label ?? "Service";

  const updateParams = (changes: Record<string, string | null>) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) value == null || value === "" ? next.delete(key) : next.set(key, value);
      return next;
    });
  };

  useEffect(() => {
    if (!bookingOpen) return;
    if (editing) {
      setForm({ service_type: editing.service_type ?? "exchange", site_id: editing.site_id ?? "", container_type: editing.container_type ?? "", waste_type: editing.waste_type ?? "", collection_date: editing.collection_date ?? "", po_number: editing.po_number ?? "", special_instructions: editing.special_instructions ?? "" });
    } else {
      const prefill = containers.find((container) => container.key === prefillKey);
      const requestedService = searchParams.get("service");
      const initial = emptyForm(data.selectedSites.length === 1 ? data.selectedSites[0].id : "");
      initial.service_type = SERVICES.some((service) => service.value === requestedService) ? requestedService as ServiceType : prefill ? "exchange" : "exchange";
      if (prefill) {
        initial.site_id = data.selectedSites.find((site) => site.site_name === prefill.siteName)?.id ?? initial.site_id;
        initial.container_type = prefill.containerType;
        initial.waste_type = prefill.wasteType.split(" (")[0];
      }
      setForm(initial);
    }
    setStep("details");
    setOtherWaste(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingOpen, editId, prefillKey]);

  const today = format(new Date(), "yyyy-MM-dd");
  const upcomingBookings = data.bookings.filter((booking) => booking.collection_date && booking.collection_date >= today && !["completed", "cancelled"].includes(booking.status));
  const scheduledJobs = data.jobs.filter((job) => job.source === "skiptrak" && job.job_date && job.job_date > today);
  const needsWasteCount = upcomingBookings.filter(bookingNeedsWaste).length + scheduledJobs.filter((job) => portalWaste(job).needsConfirmation).length;
  const filteredBookings = upcomingBookings.filter((booking) => filter === "all" || (filter === "needs" ? bookingNeedsWaste(booking) : true));
  const filteredJobs = scheduledJobs.filter((job) => filter === "all" || (filter === "needs" ? portalWaste(job).needsConfirmation : true));
  const upcomingCount = upcomingBookings.length + scheduledJobs.length;

  const openBooking = (service: ServiceType = "exchange", container?: PortalContainerEstimate) => updateParams({ book: "1", edit: null, service, container: container?.key ?? null });
  const closeBooking = () => updateParams({ book: null, edit: null, service: null, container: null });

  const selectContainer = (container: PortalContainerEstimate) => {
    const site = data.selectedSites.find((item) => item.site_name === container.siteName);
    setForm((current) => ({ ...current, site_id: site?.id ?? current.site_id, container_type: container.containerType, waste_type: container.wasteType.split(" (")[0] }));
    setOtherWaste(false);
  };

  const review = () => {
    if (!form.site_id || !form.container_type || !form.collection_date) {
      toast({ title: "Finish the booking details", description: "Choose a site, container and preferred date.", variant: "destructive" });
      return;
    }
    setStep("review");
  };

  const notifyOffice = async (reference: string, requestType: string) => {
    try {
      await supabase.functions.invoke("booking-notification", { body: {
        requestType,
        customerName,
        siteName: portalSiteName(form.site_id, data.selectedSites),
        containerType: form.container_type,
        wasteType: form.waste_type || "Waste type to confirm",
        preferredDate: form.collection_date,
        poNumber: form.po_number || null,
        specialInstructions: form.special_instructions || null,
        bookingReference: reference,
      } });
    } catch {
      // The saved booking remains available to the office if its email is delayed.
    }
  };

  const submit = async () => {
    setSaving(true);
    try {
      if (editing) {
        const { data: updated, error: updateError } = await supabase.rpc("update_customer_portal_booking", {
          p_booking_id: editing.id,
          p_collection_date: form.collection_date,
          p_collection_time_slot: null,
          p_container_type: form.container_type,
          p_waste_type: form.waste_type || null,
          p_po_number: form.po_number || null,
          p_special_instructions: form.special_instructions || null,
          p_service_type: form.service_type,
          p_site_id: form.site_id,
          p_cancel: false,
        });
        if (updateError) throw updateError;
        await notifyOffice(editing.booking_reference, "amendment");
        toast({ title: "Booking updated", description: "Your changes were sent to the office." });
      } else {
        const { data: inserted, error: insertError } = await supabase.from("bookings").insert({
          customer_id: customerId,
          site_id: form.site_id,
          collection_date: form.collection_date,
          container_type: form.container_type,
          waste_type: form.waste_type || null,
          quantity: 1,
          special_instructions: form.special_instructions || null,
          service_type: form.service_type,
          po_number: form.po_number || null,
          source: "portal",
          status: "pending" as const,
        } as any).select("booking_reference").single();
        if (insertError) throw insertError;
        await notifyOffice(inserted.booking_reference, form.service_type);
        toast({ title: "Booking sent", description: "The office will confirm your service." });
      }
      closeBooking();
      onSaved();
    } catch {
      toast({ title: "Booking could not be saved", description: "Please review your details and try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const confirmCancel = async () => {
    if (!cancelBooking) return;
    setSaving(true);
    try {
      const { error: cancelError } = await supabase.rpc("update_customer_portal_booking", { p_booking_id: cancelBooking.id, p_cancel: true });
      if (cancelError) throw cancelError;
      toast({ title: "Booking cancelled", description: `${cancelBooking.booking_reference} has been cancelled.` });
      setCancelBooking(null);
      onSaved();
    } catch {
      toast({ title: "Booking could not be cancelled", description: "Please contact the office for help.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return <><PortalPageTitle title="Bookings" /><PortalLoading rows={6} label="Loading your bookings" /></>;
  if (error) return <><PortalPageTitle title="Bookings" /><PortalError message="Your bookings could not be loaded. Please try again." onRetry={onRetry} /></>;

  if (bookingOpen && !readOnly) {
    const selectedSite = data.selectedSites.find((site) => site.id === form.site_id);
    const availableSizes = pricingContainerOptions(sizesQuery.data ?? [], containerGroup);
    return (
      <div>
        <PortalPageTitle title={editing ? `Change ${editing.booking_reference}` : "What do you need?"} description="Check your booking, then send it. The office confirms every booking." action={<Button variant="outline" onClick={closeBooking}><ArrowLeft className="h-4 w-4" /> Bookings</Button>} />
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="space-y-7">
            <section><h2 className="mb-3 font-semibold">Service</h2><div className="flex flex-wrap gap-2">{SERVICES.map((service) => <ChoicePill key={service.value} selected={form.service_type === service.value} onClick={() => setForm((current) => ({ ...current, service_type: service.value, container_type: ["delivery", "wait_and_load"].includes(service.value) ? "" : current.container_type }))}>{service.label}</ChoicePill>)}</div></section>
            <section>
              <h2 className="mb-3 font-semibold">Which container?</h2>
              {["exchange", "collection"].includes(form.service_type) && containers.length > 0 ? <div className="flex flex-wrap gap-2">{containers.map((container) => <ChoicePill key={container.key} selected={form.container_type === container.containerType && selectedSite?.site_name === container.siteName} onClick={() => selectContainer(container)}>{container.containerType} · {container.siteName}</ChoicePill>)}</div> : <div className="space-y-3"><Select value={containerGroup} onValueChange={(value) => { setContainerGroup(value); setForm((current) => ({ ...current, container_type: "" })); }}><SelectTrigger aria-label="Container group"><SelectValue /></SelectTrigger><SelectContent>{CONTAINER_GROUPS.map((group) => <SelectItem key={group.value} value={group.value}>{group.label}</SelectItem>)}</SelectContent></Select><div className="flex flex-wrap gap-2">{availableSizes.map((size) => <ChoicePill key={size.size_code} selected={form.container_type === pricingSizeLabel(size.size_code, size.display_name)} onClick={() => setForm((current) => ({ ...current, container_type: pricingSizeLabel(size.size_code, size.display_name) }))}>{size.display_name}</ChoicePill>)}</div>{sizesQuery.isLoading && <PortalLoading rows={1} label="Loading container choices" />}</div>}
              {form.container_type && <p className="mt-3 text-sm text-muted-foreground">Selected: {form.container_type}</p>}
            </section>
            <section><h2 className="mb-3 font-semibold">Site</h2><Select value={form.site_id} onValueChange={(value) => setForm((current) => ({ ...current, site_id: value }))}><SelectTrigger aria-label="Booking site"><SelectValue placeholder="Choose a site" /></SelectTrigger><SelectContent>{data.selectedSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.site_name}</SelectItem>)}</SelectContent></Select></section>
            <section>
              <h2 className="mb-3 font-semibold">Waste</h2>
              <div className="flex flex-wrap gap-2">{form.waste_type && !otherWaste && <ChoicePill selected onClick={() => setOtherWaste(false)}>{standardWasteName(form.waste_type, null, { source: "skiptrak" })}</ChoicePill>}<ChoicePill selected={otherWaste} onClick={() => { setOtherWaste(true); setForm((current) => ({ ...current, waste_type: "" })); }}>Something else</ChoicePill></div>
              {(otherWaste || !form.waste_type) && <Select value={form.waste_type} onValueChange={(value) => setForm((current) => ({ ...current, waste_type: value }))}><SelectTrigger className="mt-3" aria-label="Waste type"><SelectValue placeholder="Waste type to confirm with the office" /></SelectTrigger><SelectContent>{wasteStreams.map((stream: WasteStream) => <SelectItem key={stream.ref} value={stream.name}>{stream.name}{stream.ewc ? ` (${stream.ewc})` : ""}</SelectItem>)}</SelectContent></Select>}
            </section>
            <section><h2 className="mb-3 font-semibold">When?</h2><Input type="date" aria-label="Preferred service date" min={today} value={form.collection_date} onChange={(event) => setForm((current) => ({ ...current, collection_date: event.target.value }))} /><p className="mt-2 text-sm text-muted-foreground">We’ll confirm the time with you before the day.</p></section>
            <section><h2 className="mb-3 font-semibold">PO number</h2><Input aria-label="PO number" value={form.po_number} onChange={(event) => setForm((current) => ({ ...current, po_number: event.target.value }))} placeholder="Optional" /><p className="mt-2 text-sm text-muted-foreground">Optional now. Add it later from Needs you; one PO can cover several jobs of the same waste.</p></section>
            <section><h2 className="mb-3 font-semibold">Anything the driver should know?</h2><Textarea aria-label="Driver notes" value={form.special_instructions} onChange={(event) => setForm((current) => ({ ...current, special_instructions: event.target.value }))} placeholder="For example, gate code or access after 7am" /></section>
          </div>
          <Card className="sticky top-24">
            <CardHeader><CardTitle>Your booking</CardTitle><p className="text-sm text-muted-foreground">Check it, then send. The office confirms every booking.</p></CardHeader>
            <CardContent>
              <dl className="divide-y text-sm">{[["Service", serviceLabel], ["Container", form.container_type || "Not chosen"], ["Site", selectedSite?.site_name || "Not chosen"], ["Waste", form.waste_type || "Waste type to confirm"], ["Date", form.collection_date ? portalDate(form.collection_date, true) : "Not chosen"], ["PO number", form.po_number || "Not given yet"], ["Price", "Your agreed rates apply; shown on the invoice"]].map(([label, value]) => <div key={label} className="grid grid-cols-[110px_1fr] gap-3 py-3"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>)}</dl>
              {step === "details" ? <Button className="mt-5 w-full" size="lg" onClick={review}>Review booking</Button> : <div className="mt-5 space-y-3"><div className="rounded-[10px] bg-primary-subtle p-3 text-sm"><Check className="mr-2 inline h-4 w-4" />Reviewed and ready to send.</div><Button className="w-full" size="lg" disabled={saving} onClick={submit}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {editing ? "Save changes" : "Send booking"}</Button><Button className="w-full" variant="ghost" onClick={() => setStep("details")}>Change details</Button></div>}
              <p className="mt-4 text-sm text-muted-foreground">Change or cancel from Bookings until it is confirmed.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <PortalPageTitle title="Bookings" description={`${containers.reduce((sum, container) => sum + container.count, 0)} containers on your sites · ${upcomingCount} services booked`} action={!readOnly ? <Button size="lg" onClick={() => openBooking()}><Plus className="h-5 w-5" /> Book a service</Button> : undefined} />
      <section><h2 className="mb-4 text-lg font-semibold">On your sites</h2><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{containers.map((container) => <Card key={container.key}><CardContent className="p-5"><p className="text-sm text-muted-foreground">{container.siteName}</p><p className="mt-2 text-lg font-semibold">{container.containerType}</p><p className="mt-2 text-sm text-muted-foreground">{container.wasteType}</p><p className="mt-3 text-sm text-muted-foreground">Last emptied {portalDate(container.lastActivityDate)}{container.lastJobNumber ? ` · job ${container.lastJobNumber}` : ""}{container.daysOnSite > 0 ? ` · ${portalCount(container.daysOnSite, "day")} ago` : ""}</p>{!readOnly && <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => openBooking("exchange", container)}><ArrowRightLeft className="h-4 w-4" /> Book exchange</Button><Button size="sm" variant="outline" onClick={() => openBooking("collection", container)}><Truck className="h-4 w-4" /> Collect</Button></div>}</CardContent></Card>)}{!containers.length && <p className="text-sm text-muted-foreground">No containers are estimated on the selected sites.</p>}</div></section>
      <section>
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><h2 className="text-lg font-semibold">Coming up</h2><div className="flex flex-wrap gap-2"><ChoicePill selected={filter === "all"} onClick={() => updateParams({ filter: null })}>All</ChoicePill><ChoicePill selected={filter === "needs"} onClick={() => updateParams({ filter: "needs" })}>Needs you{needsWasteCount ? ` (${needsWasteCount})` : ""}</ChoicePill><ChoicePill selected={filter === "booked"} onClick={() => updateParams({ filter: "booked" })}>Booked</ChoicePill></div></div>
        <div className="overflow-x-auto rounded-[10px] border bg-card"><Table><TableHeader><TableRow className="portal-table-head"><TableHead>Ref</TableHead><TableHead>Date</TableHead><TableHead>Site</TableHead><TableHead>Container</TableHead><TableHead>Waste</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader><TableBody>
          {filteredJobs.map((job) => <TableRow key={job.id}><TableCell className="font-semibold">{job.job_number}</TableCell><TableCell>{portalDate(job.job_date, true)}<span className="block text-sm text-muted-foreground">time to confirm</span></TableCell><TableCell>{job.site}</TableCell><TableCell>{portalService(job)}</TableCell><TableCell className={portalWaste(job).needsConfirmation ? "text-warning-text" : ""}>{portalWaste(job).name}</TableCell><TableCell><StatusChip tone={portalWaste(job).needsConfirmation ? "warning" : "default"}>{portalWaste(job).needsConfirmation ? "Needs you" : "Booked"}</StatusChip></TableCell><TableCell><Button size="sm" variant="ghost" onClick={() => onAskAbout(`job ${job.job_number}`)}>Ask about this</Button></TableCell></TableRow>)}
          {filteredBookings.map((booking) => { const status = customerBookingStatus(booking.status); return <TableRow key={booking.id}><TableCell className="font-semibold">{booking.booking_reference}</TableCell><TableCell>{portalDate(booking.collection_date, true)}<span className="block text-sm text-muted-foreground">{booking.collection_time_slot || "time to confirm"}</span></TableCell><TableCell>{portalSiteName(booking.site_id, data.selectedSites)}</TableCell><TableCell>{booking.container_type || "Container to confirm"}<span className="block text-sm text-muted-foreground">{SERVICES.find((service) => service.value === booking.service_type)?.label ?? "Service"}</span></TableCell><TableCell className={bookingNeedsWaste(booking) ? "text-warning-text" : ""}>{booking.waste_type || "Waste type to confirm"}</TableCell><TableCell><span className={`inline-flex rounded-full border px-3 py-1 text-sm font-semibold ${bookingStatusClass(status)}`}>{bookingNeedsWaste(booking) ? "Needs you" : status}</span></TableCell><TableCell><div className="flex justify-end gap-1"><Button size="icon" variant="ghost" aria-label={`View booking ${booking.booking_reference}`} onClick={() => setViewBooking(booking)}><Eye className="h-4 w-4" /></Button>{!readOnly && booking.status === "pending" && <><Button size="sm" variant="ghost" onClick={() => updateParams({ book: "1", edit: booking.id })}>Change</Button><Button size="sm" variant="ghost" onClick={() => setCancelBooking(booking)}>Cancel</Button></>}</div></TableCell></TableRow>; })}
          {!filteredJobs.length && !filteredBookings.length && <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">No upcoming services in this view.</TableCell></TableRow>}
        </TableBody></Table></div>
      </section>
      <AlertDialog open={!!cancelBooking} onOpenChange={(open) => !open && setCancelBooking(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Cancel {cancelBooking?.booking_reference}?</AlertDialogTitle><AlertDialogDescription>This pending request will be cancelled. The office can see the change.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep booking</AlertDialogCancel><AlertDialogAction disabled={saving} onClick={(event) => { event.preventDefault(); void confirmCancel(); }}>Cancel booking</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <AlertDialog open={!!viewBooking} onOpenChange={(open) => !open && setViewBooking(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{viewBooking?.booking_reference}</AlertDialogTitle><AlertDialogDescription asChild><div className="space-y-2 text-left"><p>Status: {viewBooking ? customerBookingStatus(viewBooking.status) : ""}</p><p>Site: {portalSiteName(viewBooking?.site_id ?? null, data.selectedSites)}</p><p>Date: {portalDate(viewBooking?.collection_date, true)}</p><p>Container: {viewBooking?.container_type || "Container to confirm"}</p><p>Waste: {viewBooking?.waste_type || "Waste type to confirm"}</p><p>PO number: {viewBooking?.po_number || "Not given"}</p>{viewBooking?.special_instructions && <p>Driver notes: {viewBooking.special_instructions}</p>}</div></AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><Button variant="outline" onClick={() => { if (viewBooking) onAskAbout(`booking ${viewBooking.booking_reference}`); }}>Ask about this</Button><AlertDialogCancel>Close</AlertDialogCancel></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
};
