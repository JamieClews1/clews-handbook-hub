import { useStandingBinRules, withStandingBins } from "@/lib/standing-bins";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, Mail, Settings2, CheckCircle2, Clock, History, FileCheck, Download, Filter, PackageCheck, Database, Package, MessageSquare } from "lucide-react";
import { assignUserColours } from "@/lib/user-colour";
import { format, startOfMonth, subMonths } from "date-fns";
import * as XLSX from "xlsx";
import { useLiveJobsSettings } from "@/hooks/useLiveJobsSettings";
import { computeOverRentalBins, daysOverFreePeriod, type OverRentalBin, type OverRentalJob } from "@/lib/overRental";
import RentalNotes from "./RentalNotes";
import { agreementCoversBin, trackedAgreementBins, agreedRentalRate } from "@/lib/rental-agreements";
import RentalsInfoDialog from "@/components/rentals/RentalsInfoDialog";
import RentalSettingsDialog from "@/components/rentals/RentalSettingsDialog";
import { binWasteTypeLabel, chargesFromLabel, renderChaseTemplate, rentalRateLabel, siteWithPostcode } from "@/lib/rental-chase-email";
import { useLatestDataDate } from "@/hooks/useLatestDataDate";
import { eligibleRentalAssignees } from "@/lib/rental-assignees";
import { loadSeenMap, notesBadgeLabel, unreadNoteCount, type NoteStamp, type SeenMap } from "@/lib/rental-notes-unread";
import { cleanEmail } from "@/lib/email-clean";
import { buildChaseContacts, splitChaseContacts, CHASE_CONTACT_SOURCE_LABEL, type ChaseContact } from "@/lib/rental-chase-contacts";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Users, ChevronsUpDown, Check } from "lucide-react";
import { loadRentalJobPages } from "@/lib/rental-job-loading";
import { RENTAL_JOB_FIELDS, rentalCustomerKey } from "@/lib/rental-open-movements";
import CustomerFilterSelect, { type CustomerOption } from "./CustomerFilterSelect";
import { ALL_RENTAL_FILTERS, customerBinCounts, filterRentalBins } from "@/lib/rental-bin-filters";
import { currentRentalChase, noteBelongsToRental, rentalRefFor } from "@/lib/rental-episode";

type Chase = {
  id: string;
  bin_key: string;
  chase_status: string;
  agreed_to_pay: boolean;
  agreed_amount: number | null;
  agreed_date: string | null;
  assigned_to: string | null;
  notes: string | null;
  collected: boolean;
  collection_ticket: string | null;
  collected_date: string | null;
  own_skip: boolean;
  rental_ref: string | null;
  updated_at: string;
};

type RentalNoteStamp = NoteStamp & { rental_ref: string | null };

type Profile = { id: string; full_name: string | null; email: string | null; user_types: string[] | null; is_archived: boolean | null; left_at: string | null };
type ChaseEmail = { id: string; to_email: string; subject: string | null; created_at: string };
type Agreement = {
  id: string;
  customer: string | null;
  site: string | null;
  container_type: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  rental_mode: string;
};


const STATUS_LABELS: Record<string, string> = {
  not_chased: "Not Chased",
  chased: "Chased",
  awaiting_reply: "Awaiting Reply",
  agreed: "Agreed",
  disputed: "Disputed",
  resolved: "Resolved",
};

const STATUS_VARIANT: Record<string, "secondary" | "default" | "destructive" | "outline"> = {
  not_chased: "secondary",
  chased: "default",
  awaiting_reply: "outline",
  agreed: "default",
  disputed: "destructive",
  resolved: "secondary",
};


export default function RentalsDashboard() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { settings, loading: settingsLoading, updateSetting } = useLiveJobsSettings();

  const [jobs, setJobs] = useState<OverRentalJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState(false);
  const [jobsReload, setJobsReload] = useState(0);
  const standingRules = useStandingBinRules();
  const replayJobs = useMemo(() => withStandingBins(jobs, standingRules), [jobs, standingRules]);
  const [chases, setChases] = useState<Record<string, Chase[]>>({});
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [officeProfiles, setOfficeProfiles] = useState<Profile[]>([]);
  // One distinct colour per office staff member, so no two people share one.
  const staffColours = useMemo(
    () => assignUserColours([...officeProfiles].sort((a, b) => (a.full_name || "").localeCompare(b.full_name || "")).map((p) => p.id)),
    [officeProfiles],
  );
  const [emailMap, setEmailMap] = useState<Record<string, string>>({});
  const [customerIdMap, setCustomerIdMap] = useState<Record<string, string>>({});
  const [chaseContacts, setChaseContacts] = useState<ChaseContact[]>([]);
  const [agreements, setAgreements] = useState<Agreement[]>([]);

  // dialogs
  const [manageBin, setManageBin] = useState<OverRentalBin | null>(null);
  const [emailBin, setEmailBin] = useState<OverRentalBin | null>(null);
  const [collectBin, setCollectBin] = useState<OverRentalBin | null>(null);
  const [agreementBin, setAgreementBin] = useState<OverRentalBin | null>(null);
  const [notesBin, setNotesBin] = useState<OverRentalBin | null>(null);
  const [ownSkipBin, setOwnSkipBin] = useState<OverRentalBin | null>(null);

  // Notes waiting to be read. When each person last opened a bin's notes is kept
  // on their own device; the note timestamps come from the database.
  const [noteStamps, setNoteStamps] = useState<Record<string, RentalNoteStamp[]>>({});
  const [seenMap, setSeenMap] = useState<SeenMap>({});
  const [notesOnly, setNotesOnly] = useState(false);

  useEffect(() => {
    const fetchJobs = async () => {
      setJobsLoading(true);
      setJobsError(false);
      // Use the EXACT same data source and window as the Live Jobs / Over Rental
      // dashboard so the two stay perfectly in sync: last 12 months of skiptrak
      // movements, then computeOverRentalBins (the shared logic Live Jobs also uses).
      const since = format(startOfMonth(subMonths(new Date(), 11)), "yyyy-MM-dd");
      try {
        const all = await loadRentalJobPages((from, to) => supabase
          .from("data_hub_jobs")
          .select(RENTAL_JOB_FIELDS)
          .eq("source", "skiptrak")
          .gte("job_date", since)
          .in("movement_type", ["Deliver", "Exchange", "Collect", "Tip/Return"])
          .order("job_date", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to).returns<OverRentalJob[]>());
        setJobs(all);
      } catch (error) {
        console.error("Failed to load rental jobs", error);
        setJobsError(true);
      } finally {
        setJobsLoading(false);
      }
    };
    fetchJobs();
  }, [jobsReload]);




  const fetchChases = async () => {
    const { data } = await supabase.from("rental_chases").select("*");
    const map: Record<string, Chase[]> = {};
    for (const c of (data ?? []) as Chase[]) (map[c.bin_key] ??= []).push(c);
    setChases(map);
  };

  // When each bin last had a note written, so rows can show what is unread.
  const fetchNoteStamps = async () => {
    const { data } = await supabase
      .from("rental_notes")
      .select("created_at,bin_key,rental_ref")
      .not("bin_key", "is", null)
      .order("created_at", { ascending: true });
    const map: Record<string, RentalNoteStamp[]> = {};
    for (const row of (data ?? []) as { created_at: string; bin_key: string; rental_ref: string | null }[]) {
      (map[row.bin_key] ??= []).push({ created_at: row.created_at, rental_ref: row.rental_ref });
    }
    setNoteStamps(map);
  };

  // Opening a bin's notes marks them read on this device — refresh the counts.
  const refreshNotesRead = () => {
    setSeenMap(loadSeenMap(user?.id));
    void fetchNoteStamps();
  };

  // Notes this person has not opened yet. The older single-field note kept on the
  // chase was always shown inline, so only notes-history entries count here.
  // Only notes for the bin's current rental count — a container back on the list
  // after an exchange or new delivery is a new rental with its own notes.
  const unreadFor = (bin: OverRentalBin) =>
    unreadNoteCount(
      (noteStamps[bin.binKey] ?? []).filter((n) => noteBelongsToRental(n, bin)),
      seenMap[`bin:${bin.binKey}`] ?? null,
    );

  // Chase status, assignee, agreed-to-pay and notes belong to the current rental only.
  const chaseFor = (bin: OverRentalBin) => currentRentalChase(chases[bin.binKey], bin);
  // Collected / Own Skip describe the site's container itself, so any rental's marking counts.
  const isCollected = (bin: OverRentalBin) => !!chases[bin.binKey]?.some((c) => c.collected);
  const isOwnSkip = (bin: OverRentalBin) => !!chases[bin.binKey]?.some((c) => c.own_skip);

  // Quick-assign a chase to a team member straight from the list row.
  const assignChase = async (bin: OverRentalBin, profileId: string | null) => {
    if (profileId && !officeProfiles.some(p => p.id === profileId)) {
      toast({ title: "Only Clews Recycling Office users can be assigned", variant: "destructive" });
      return;
    }
    const id = await ensureChase(bin, user?.id ?? null, chaseFor(bin));
    if (!id) { toast({ title: "Failed to assign", variant: "destructive" }); return; }
    const { error } = await supabase.from("rental_chases").update({ assigned_to: profileId }).eq("id", id);
    if (error) { toast({ title: "Failed to assign", description: error.message, variant: "destructive" }); return; }
    const name = profileId ? (profiles.find((p) => p.id === profileId)?.full_name || "team member") : null;
    toast({ title: name ? `Assigned to ${name}` : "Assignment cleared" });
    fetchChases();
  };

  const fetchAgreements = async () => {
    const { data } = await supabase
      .from("rental_agreements")
      .select("id,customer,site,container_type,start_date,end_date,status,rental_mode")
      .eq("status", "active");
    setAgreements((data ?? []) as Agreement[]);
  };

  // Each person's read point lives on their own device.
  useEffect(() => { setSeenMap(loadSeenMap(user?.id)); }, [user?.id]);

  useEffect(() => {
    fetchChases();
    fetchAgreements();
    void fetchNoteStamps();
    Promise.all([
      supabase.from("profiles").select("id,full_name,email,user_types,is_archived,left_at").order("full_name"),
      supabase.from("user_roles").select("user_id"),
    ]).then(([profileResult, roleResult]) => {
      const all = (profileResult.data ?? []) as Profile[];
      setProfiles(all);
      setOfficeProfiles(eligibleRentalAssignees(all, (roleResult.data ?? []).map(r => r.user_id)));
    });
    void loadCustomerEmails();
  }, []);

  // Customer name -> email and customer id. The most recently added contact wins,
  // so an address saved from a chase email becomes the next default.
  async function loadCustomerEmails() {
    // Page through in 1,000-row steps: the API caps each read, and there are more customers than that.
    const pageAll = async <T,>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) => {
      const rows: T[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await read(from, from + 999);
        if (error || !data) break;
        rows.push(...data);
        if (data.length < 1000) break;
      }
      return rows;
    };
    const [customers, contacts] = await Promise.all([
      pageAll((f, t) => supabase.from("customers").select("id,customer_name,data_hub_customer,po_notification_email,pod_email").order("id").range(f, t)),
      pageAll((f, t) => supabase.from("customer_contacts").select("customer_id,full_name,email,created_at").order("created_at", { ascending: false }).range(f, t)),
    ]);
    const allContacts = buildChaseContacts(customers ?? [], contacts ?? []);
    setChaseContacts(allContacts);
    // Default recipient = the customer's first listed address (newest contact, then PO/POD),
    // never Clews' own mailbox.
    const emailByCustomerId: Record<string, string> = {};
    for (const ct of allContacts) emailByCustomerId[ct.customerId] ??= ct.email;
    const map: Record<string, string> = {};
    const ids: Record<string, string> = {};
    for (const c of customers ?? []) {
      for (const name of [c.customer_name, c.data_hub_customer]) {
        if (!name) continue;
        const key = name.toLowerCase().trim();
        const fuzzy = `~${rentalCustomerKey(name)}`;
        ids[key] = c.id;
        ids[fuzzy] ??= c.id;
        const email = emailByCustomerId[c.id] || "";
        if (email) { map[key] = email; map[fuzzy] ??= email; }
      }
    }
    setEmailMap(map);
    setCustomerIdMap(ids);
  }

  const allBins = useMemo(() => {
    if (settingsLoading) return [];
    // Exclude bins that staff have confirmed as collected (a real collection ticket
    // exists but the raw data couldn't be auto-matched — e.g. blank or mismatched site)
    // and bins where the customer supplies their own skip. Containers with a
    // collection or exchange already booked for today or later are dropped too:
    // the truck is coming, so there is nothing to chase.
    return computeOverRentalBins(replayJobs, settings, undefined, jobs)
      .filter((b) => !isCollected(b) && !isOwnSkip(b));
  }, [replayJobs, jobs, settings, settingsLoading, chases]);

  // Bins the customer has confirmed are their own — pulled off the chase list but
  // kept visible for reference.
  const ownSkipBins = useMemo(() => {
    if (settingsLoading) return [];
    return computeOverRentalBins(replayJobs, settings)
      .filter((b) => isOwnSkip(b) && !isCollected(b));
  }, [replayJobs, jobs, settings, settingsLoading, chases]);

  // Bins covered by an active rental agreement (e.g. open-ended ones) are pulled out
  // of the main Over Rental list — they are no longer being chased — but we still track
  // how long they've been over so they remain visible.
  const coveredBins = useMemo(
    () => trackedAgreementBins(replayJobs, settings).filter((b) => !isCollected(b) && !isOwnSkip(b) && agreements.some((a) => agreementCoversBin(a, b))),
    [replayJobs, settings, chases, agreements],
  );

  const bins = useMemo(
    () => allBins.filter((b) => !agreements.some((a) => agreementCoversBin(a, b))),
    [allBins, agreements],
  );

  // ── Filters: customer, category (Skip/RoRo) then size (container type) ──
  const [categoryFilter, setCategoryFilter] = useState<"all" | "skip" | "roro">("all");
  const [sizeFilter, setSizeFilter] = useState<string>("all");
  const [customerFilter, setCustomerFilter] = useState<string>("all");

  // Customers with at least one over-rental bin, with how many bins each has.
  const customerOptions = useMemo<CustomerOption[]>(() => customerBinCounts(bins), [bins]);

  // Container types ("sizes") available for the chosen category
  const sizeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const b of bins) {
      if (categoryFilter !== "all" && b.category !== categoryFilter) continue;
      if (b.containerType) set.add(b.containerType);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [bins, categoryFilter]);

  const filteredBins = useMemo(() => {
    const matched = filterRentalBins(bins, {
      customer: customerFilter,
      category: categoryFilter,
      size: sizeFilter,
    });
    if (!notesOnly) return matched;
    return matched.filter((b) => unreadFor(b) > 0);
  }, [bins, customerFilter, categoryFilter, sizeFilter, notesOnly, noteStamps, seenMap]);

  // The agreement and own-skip lists below follow the same customer filter, so
  // picking a customer shows everything held for them.
  const visibleCoveredBins = useMemo(
    () => filterRentalBins(coveredBins, { ...ALL_RENTAL_FILTERS, customer: customerFilter }),
    [coveredBins, customerFilter],
  );
  const visibleOwnSkipBins = useMemo(
    () => filterRentalBins(ownSkipBins, { ...ALL_RENTAL_FILTERS, customer: customerFilter }),
    [ownSkipBins, customerFilter],
  );

  // Bins holding notes this person has not opened yet — drives the highlight and
  // the "notes to read" filter.
  const unreadNotesBins = useMemo(
    () => bins.reduce((total, b) => total + (unreadFor(b) > 0 ? 1 : 0), 0),
    [bins, noteStamps, seenMap],
  );

  const stats = useMemo(() => {
    let chased = 0, agreed = 0, unchased = 0;
    for (const b of filteredBins) {
      const c = chaseFor(b);
      if (!c || c.chase_status === "not_chased") unchased++;
      else if (c.agreed_to_pay) agreed++;
      else chased++;
    }
    return { total: filteredBins.length, chased, agreed, unchased };
  }, [filteredBins, chases]);

  // Colour legend: staff users with at least one chase assigned in the current filter.
  const legendUsers = useMemo(() => {
    const map = new Map<string, { id: string; name: string; colour: string }>();
    for (const b of filteredBins) {
      const c = chaseFor(b);
      const p = c?.assigned_to ? profiles.find((x) => x.id === c.assigned_to) : null;
      if (p && !map.has(p.id)) {
        map.set(p.id, { id: p.id, name: p.full_name || p.email || "Staff", colour: staffColours.get(p.id) ?? "#2563eb" });
      }
    }
    return map;
  }, [filteredBins, chases, profiles]);

  const loading = jobsLoading || settingsLoading;

  function downloadExcel() {
    const freeDays = settings.rental_free_days;
    const VAT = 0.2;

    const header = [
      "Customer", "Site", "Type", "Container Type", "On-Site Qty",
      "Days On-Site", "Days Over Free", "Weeks Over (billable)",
      "Weekly Rate (£ ex VAT)", "Est. Charge (£ ex VAT)", "VAT (£)", "Est. Charge (£ inc VAT)",
      "Last Activity", "Last Ticket", "Chase Status", "Agreed To Pay", "Agreed Amount (£)", "Notes",
    ];

    let totalEx = 0, totalVat = 0, totalInc = 0, totalQty = 0;
    const rows = filteredBins.map((b) => {
      const c = chaseFor(b);
      const rate = b.category === "roro" ? settings.rental_roro_rate : settings.rental_skip_rate;
      const qty = b.netOnSite || 0;
      const daysOver = daysOverFreePeriod(b.daysSinceActivity, freeDays);
      const weeksOver = Math.ceil(daysOver / 7);
      const exVat = weeksOver * rate * (qty || 1);
      const vat = exVat * VAT;
      const inc = exVat + vat;
      totalEx += exVat; totalVat += vat; totalInc += inc; totalQty += qty;
      return [
        b.customer, b.site, b.category === "roro" ? "RoRo" : "Skip", b.containerType, qty,
        b.daysSinceActivity ?? "", daysOver, weeksOver,
        Number(rate.toFixed(2)), Number(exVat.toFixed(2)), Number(vat.toFixed(2)), Number(inc.toFixed(2)),
        b.lastActivityDate ? format(new Date(b.lastActivityDate), "dd MMM yyyy") : "",
        b.lastJobNumber ?? "",
        c ? STATUS_LABELS[c.chase_status] ?? c.chase_status : "Not Chased",
        c?.agreed_to_pay ? "Yes" : "No",
        c?.agreed_amount ?? "",
        c?.notes ?? "",
      ];
    });

    const totalsRow = [
      "TOTAL", "", "", "", totalQty, "", "", "", "",
      Number(totalEx.toFixed(2)), Number(totalVat.toFixed(2)), Number(totalInc.toFixed(2)),
      "", "", "", "", "", "",
    ];

    const catLabel = categoryFilter === "all" ? "All types" : categoryFilter === "roro" ? "RoRo" : "Skip";
    const sizeLabel = sizeFilter === "all" ? "All sizes" : sizeFilter;
    const customerLabel = customerFilter === "all" ? "All customers" : customerFilter;
    const aoa = [
      [`Over Rental Report — generated ${format(new Date(), "dd MMM yyyy HH:mm")}`],
      [`Filters: ${customerLabel} · ${catLabel} · ${sizeLabel}   |   Free rental period: ${freeDays} days   |   Rates/week: Skip £${settings.rental_skip_rate.toFixed(2)} + VAT, RoRo £${settings.rental_roro_rate.toFixed(2)} + VAT`],
      [`Bins: ${filteredBins.length}   |   Est. total: £${totalEx.toFixed(2)} ex VAT  /  £${totalInc.toFixed(2)} inc VAT`],
      [],
      header,
      ...rows,
      [],
      totalsRow,
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [
      { wch: 26 }, { wch: 22 }, { wch: 7 }, { wch: 18 }, { wch: 11 },
      { wch: 12 }, { wch: 13 }, { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 11 }, { wch: 20 },
      { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 13 }, { wch: 15 }, { wch: 32 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Over Rental");
    XLSX.writeFile(wb, `Over_Rental_Report_${format(new Date(), "yyyy-MM-dd")}.xlsx`);
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
        </div>
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  }

  if (jobsError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 border border-destructive rounded-lg p-5">
        <AlertTriangle className="h-5 w-5 text-destructive" />
        <div className="flex-1">
          <p className="font-semibold">Rentals could not be loaded</p>
          <p className="text-sm text-muted-foreground">This does not mean your rentals have been cleared. Retry to load the full list.</p>
        </div>
        <Button variant="outline" onClick={() => setJobsReload(value => value + 1)}>Retry</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard icon={AlertTriangle} label="Over Rental" value={stats.total} tone="destructive" />
        <StatCard icon={Clock} label="Not Chased" value={stats.unchased} tone="muted" />
        <StatCard icon={Mail} label="Chasing" value={stats.chased} tone="primary" />
        <StatCard icon={CheckCircle2} label="Agreed To Pay" value={stats.agreed} tone="success" />
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-lg flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Bins Over Free Rental ({filteredBins.length})
            </CardTitle>
            <div className="flex items-center gap-2">
              <RentalSettingsDialog settings={settings} updateSetting={updateSetting} />
              <RentalsInfoDialog settings={settings} binCount={bins.length} updateSetting={updateSetting} />
              <Button variant="outline" size="sm" onClick={downloadExcel} disabled={filteredBins.length === 0}>
                <Download className="h-4 w-4 mr-1" /> Download Report
              </Button>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Every skip/RoRo on-site beyond the {settings.rental_free_days}-day free rental period. Chase customers and track who has agreed to pay.
          </p>
          <LatestDataDate />
          <div className="flex flex-wrap items-center gap-2 pt-3">
            <Filter className="h-4 w-4 text-muted-foreground" />
            <CustomerFilterSelect value={customerFilter} onChange={setCustomerFilter} options={customerOptions} />
            <Select
              value={categoryFilter}
              onValueChange={(v) => { setCategoryFilter(v as "all" | "skip" | "roro"); setSizeFilter("all"); }}
            >
              <SelectTrigger className="w-[150px] h-9">
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="skip">Skip</SelectItem>
                <SelectItem value="roro">RoRo</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sizeFilter} onValueChange={setSizeFilter}>
              <SelectTrigger className="w-[200px] h-9">
                <SelectValue placeholder="Size" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sizes</SelectItem>
                {sizeOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
            {unreadNotesBins > 0 && (
              <Button
                variant={notesOnly ? "default" : "outline"}
                size="sm"
                className="h-9 gap-1.5"
                onClick={() => setNotesOnly((v) => !v)}
                title="Show only bins with notes you have not read yet"
              >
                <MessageSquare className="h-4 w-4" />
                {unreadNotesBins} with notes to read
              </Button>
            )}
            {(customerFilter !== "all" || categoryFilter !== "all" || sizeFilter !== "all" || notesOnly) && (
              <Button variant="ghost" size="sm" onClick={() => { setCustomerFilter("all"); setCategoryFilter("all"); setSizeFilter("all"); setNotesOnly(false); }}>
                Clear
              </Button>
            )}
            {legendUsers.size > 0 && (
              <div className="flex flex-wrap items-center gap-3 w-full">
                <span className="text-xs text-muted-foreground">Colours show who each chase is assigned to:</span>
                {Array.from(legendUsers.values()).map((u) => (
                  <span key={u.id} className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: u.colour }}>
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: u.colour }} />
                    {u.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredBins.length === 0 ? (
            <div className="py-10 text-center text-muted-foreground">
              {bins.length === 0 ? "No bins are currently over the rental free period. 🎉" : "No bins match the selected filters."}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Site</TableHead>
                  <TableHead>Container</TableHead>
                  <TableHead className="text-center">On-Site</TableHead>
                  <TableHead className="text-center">Days Over</TableHead>
                  <TableHead>Last Ticket</TableHead>
                  <TableHead>Chase Status</TableHead>
                  <TableHead>Pay</TableHead>
                  <TableHead>Assigned</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredBins.map((b) => {
                  const c = chaseFor(b);
                  const assignee = c?.assigned_to ? profiles.find((p) => p.id === c.assigned_to) : null;
                  const assigneeColour = assignee ? staffColours.get(assignee.id) ?? null : null;
                  return (
                    <TableRow
                      key={`${b.binKey}::${b.customer}`}
                      className="bg-destructive/5"
                      style={assigneeColour ? { boxShadow: `inset 4px 0 0 ${assigneeColour}` } : undefined}
                    >
                      <TableCell className="font-medium">{b.customer}</TableCell>
                      <TableCell>{b.site}</TableCell>
                      <TableCell><Badge variant="outline" className="text-xs">{b.containerType}</Badge></TableCell>
                      <TableCell className="text-center"><Badge variant="default">{b.netOnSite}</Badge></TableCell>
                      <TableCell className="text-center" title={`${b.daysSinceActivity ?? 0}d since the last movement · ${settings.rental_free_days}d free rental period`}><Badge variant="destructive">{daysOverFreePeriod(b.daysSinceActivity, settings.rental_free_days)}d</Badge></TableCell>
                      <TableCell className="text-xs font-mono text-muted-foreground">{b.lastJobNumber ?? "—"}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANT[c?.chase_status ?? "not_chased"]} className="whitespace-nowrap">
                          {STATUS_LABELS[c?.chase_status ?? "not_chased"]}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {c?.agreed_to_pay
                          ? <Badge className="bg-green-600 hover:bg-green-600">Agreed{c.agreed_amount != null ? ` £${c.agreed_amount}` : ""}</Badge>
                          : <span className="text-muted-foreground text-xs">—</span>}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={c?.assigned_to ?? "unassigned"}
                          onValueChange={(v) => assignChase(b, v === "unassigned" ? null : v)}
                        >
                          <SelectTrigger
                            className="h-8 w-auto min-w-[8rem] border-dashed text-xs font-medium gap-1.5"
                            style={assigneeColour ? { color: assigneeColour, borderColor: assigneeColour } : undefined}
                            title="Assign to a team member"
                          >
                            <SelectValue placeholder="Assign to…" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unassigned">Unassigned</SelectItem>
                            {officeProfiles.map((p) => (
                              <SelectItem key={p.id} value={p.id}>
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: staffColours.get(p.id) ?? "#2563eb" }} />
                                  {p.full_name || p.email}
                                </span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <NotesButton unread={unreadFor(b)} onClick={() => setNotesBin(b)} />
                          <Button variant="outline" size="sm" onClick={() => setEmailBin(b)}>
                            <Mail className="h-4 w-4 mr-1" /> Chase
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setAgreementBin(b)} title="Create rental agreement">
                            <FileCheck className="h-4 w-4 mr-1" /> Agreement
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setCollectBin(b)} title="Mark as collected">
                            <PackageCheck className="h-4 w-4 mr-1" /> Collected
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setOwnSkipBin(b)} title="Customer supplies own skip — clear from list">
                            <Package className="h-4 w-4 mr-1" /> Own Skip
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => setManageBin(b)}>
                            <Settings2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {visibleCoveredBins.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2 text-primary">
              <FileCheck className="h-5 w-5" />
              Under Rental Agreement ({visibleCoveredBins.length})
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              These bins are over the {settings.rental_free_days}-day free period but covered by an active rental agreement, so they are excluded from chasing. Time on site is still tracked below, including No Rental agreements.
            </p>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Site</TableHead>
                  <TableHead>Container</TableHead>
                  <TableHead className="text-center">On-Site</TableHead>
                  <TableHead className="text-center">Days On Site</TableHead>
                  <TableHead>Agreement</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead>Last Ticket</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleCoveredBins.map((b) => (
                  <TableRow key={`${b.binKey}::${b.customer}`} className="bg-primary/5">
                    <TableCell className="font-medium">{b.customer}</TableCell>
                    <TableCell>{b.site}</TableCell>
                    <TableCell><Badge variant="outline" className="text-xs">{b.containerType}</Badge></TableCell>
                    <TableCell className="text-center"><Badge variant="default">{b.netOnSite}</Badge></TableCell>
                    <TableCell className="text-center" title={`${b.daysSinceActivity ?? 0}d since the last movement · ${settings.rental_free_days}d free rental period`}><Badge variant="secondary">{b.daysSinceActivity ?? 0}d</Badge></TableCell>
                    <TableCell><Badge variant="outline">{agreements.find(a => agreementCoversBin(a, b))?.rental_mode === "no_rental" ? "No Rental" : "Rental"}</Badge></TableCell>
                    <TableCell><NotesButton unread={unreadFor(b)} onClick={() => setNotesBin(b)} /></TableCell>
                    <TableCell className="text-xs font-mono text-muted-foreground">{b.lastJobNumber ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {visibleOwnSkipBins.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2 text-muted-foreground">
              <Package className="h-5 w-5" />
              Customer Own Skip ({visibleOwnSkipBins.length})
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              These bins are the customer's own container, so they're excluded from the chase list. Undo to move a bin back into Over Rental.
            </p>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Site</TableHead>
                  <TableHead>Container</TableHead>
                  <TableHead className="text-center">On-Site</TableHead>
                  <TableHead>Last Ticket</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleOwnSkipBins.map((b) => {
                  const c = chases[b.binKey]?.find((row) => row.own_skip);
                  return (
                    <TableRow key={`${b.binKey}::${b.customer}`}>
                      <TableCell className="font-medium">{b.customer}</TableCell>
                      <TableCell>{b.site}</TableCell>
                      <TableCell><Badge variant="outline" className="text-xs">{b.containerType}</Badge></TableCell>
                      <TableCell className="text-center"><Badge variant="secondary">{b.netOnSite}</Badge></TableCell>
                      <TableCell className="text-xs font-mono text-muted-foreground">{b.lastJobNumber ?? "—"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-xs truncate">{c?.notes ?? "—"}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            if (!c) return;
                            const { error } = await supabase.from("rental_chases").update({ own_skip: false }).eq("bin_key", b.binKey).eq("own_skip", true);
                            if (error) { toast({ title: "Failed", description: error.message, variant: "destructive" }); return; }
                            toast({ title: "Moved back to Over Rental" });
                            fetchChases();
                          }}
                        >
                          Undo
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {notesBin && <Dialog open onOpenChange={open => !open && setNotesBin(null)}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle>Rental Notes</DialogTitle><DialogDescription>{notesBin.customer} — {notesBin.site} — {notesBin.containerType}</DialogDescription></DialogHeader><RentalNotes binKey={notesBin.binKey} rental={notesBin} legacyNotes={chaseFor(notesBin)?.notes} userId={user?.id ?? null} onRead={refreshNotesRead} /></DialogContent></Dialog>}

      {manageBin && (
        <ManageDialog
          bin={manageBin}
          chase={chaseFor(manageBin)}
          profiles={officeProfiles}
          userId={user?.id ?? null}
          onRead={refreshNotesRead}
          onClose={() => setManageBin(null)}
          onSaved={() => { setManageBin(null); fetchChases(); fetchAgreements(); }}
          toast={toast}
        />
      )}

      {emailBin && (
        <EmailDialog
          bin={emailBin}
          chase={chaseFor(emailBin)}
          defaultEmail={emailMap[emailBin.customer.toLowerCase().trim()] ?? emailMap[`~${rentalCustomerKey(emailBin.customer)}`] ?? ""}
          customerId={customerIdMap[emailBin.customer.toLowerCase().trim()] ?? customerIdMap[`~${rentalCustomerKey(emailBin.customer)}`]}
          contacts={chaseContacts}
          freeDays={settings.rental_free_days}
          draftBody={renderChaseTemplate(
            settings.rental_chase_email_template,
            emailBin,
            settings.rental_free_days,
            rentalRateLabel(emailBin, settings.rental_skip_rate, settings.rental_roro_rate),
            chargesFromLabel(),
          )}
          userId={user?.id ?? null}
          onClose={() => setEmailBin(null)}
          onSent={() => { setEmailBin(null); fetchChases(); void loadCustomerEmails(); }}
          toast={toast}
        />
      )}

      {collectBin && (
        <CollectDialog
          bin={collectBin}
          chase={chaseFor(collectBin)}
          userId={user?.id ?? null}
          onClose={() => setCollectBin(null)}
          onSaved={() => { setCollectBin(null); fetchChases(); }}
          toast={toast}
        />
      )}

      {agreementBin && (
        <AgreementDialog
          bin={agreementBin}
          chase={chaseFor(agreementBin)}
          userId={user?.id ?? null}
          onClose={() => setAgreementBin(null)}
          onSaved={() => { setAgreementBin(null); fetchAgreements(); }}
          toast={toast}
        />
      )}

      {ownSkipBin && (
        <OwnSkipDialog
          bin={ownSkipBin}
          chase={chaseFor(ownSkipBin)}
          userId={user?.id ?? null}
          onClose={() => setOwnSkipBin(null)}
          onSaved={() => { setOwnSkipBin(null); fetchChases(); }}
          toast={toast}
        />
      )}
    </div>
  );
}

function LatestDataDate() {
  const latestDate = useLatestDataDate();
  if (!latestDate) return null;
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Database className="h-3.5 w-3.5" />
      Data current to <span className="font-medium text-foreground">{latestDate}</span>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, tone }: { icon: any; label: string; value: number; tone: "destructive" | "muted" | "primary" | "success" }) {
  const color = tone === "destructive" ? "text-destructive" : tone === "success" ? "text-green-600" : tone === "primary" ? "text-primary" : "text-muted-foreground";
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className={`text-sm font-medium flex items-center gap-2 ${color}`}>
          <Icon className="h-4 w-4" /> {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className={`text-3xl font-bold ${color}`}>{value}</p>
      </CardContent>
    </Card>
  );
}

// The Notes entry point on a bin's row: plain while everything there has been
// read, highlighted with a count while notes are still waiting.
function NotesButton({ unread, onClick }: { unread: number; onClick: () => void }) {
  if (!unread) return <Button variant="ghost" size="sm" onClick={onClick}>Notes</Button>;
  return (
    <Button
      variant="outline"
      size="sm"
      className="gap-1.5 border-primary/60 bg-primary/10 font-semibold"
      onClick={onClick}
      title={`${unread} note${unread > 1 ? "s" : ""} to read`}
    >
      <MessageSquare className="h-4 w-4 text-primary" /> Notes
      <Badge className="px-1.5 py-0 text-[10px]">{notesBadgeLabel(unread)}</Badge>
    </Button>
  );
}

// Finds or starts the chase for the bin's CURRENT rental. A chase from an earlier
// rental of the same site/container is left alone, so a container that comes back
// round starts as Not Chased. A pre-tracking chase still in date is pinned to this rental.
async function ensureChase(bin: OverRentalBin, userId: string | null, current?: Chase): Promise<string | null> {
  const ref = rentalRefFor(bin);
  if (current) {
    if (current.rental_ref !== ref) {
      const { error } = await supabase.from("rental_chases").update({ rental_ref: ref }).eq("id", current.id);
      if (error) { console.error(error); return null; }
    }
    return current.id;
  }
  const { data: existing } = await supabase.from("rental_chases").select("id").eq("bin_key", bin.binKey).eq("rental_ref", ref).maybeSingle();
  if (existing) return existing.id;
  const { data, error } = await supabase.from("rental_chases").insert({
    bin_key: bin.binKey,
    rental_ref: ref,
    customer: bin.customer,
    site: bin.site,
    category: bin.category,
    container_type: bin.containerType,
    created_by: userId,
  }).select("id").single();
  if (error) { console.error(error); return null; }
  return data.id;
}

function AgreementDialog({ bin, chase, userId, onClose, onSaved, toast }: {
  bin: OverRentalBin; chase?: Chase; userId: string | null;
  onClose: () => void; onSaved: () => void; toast: ReturnType<typeof useToast>["toast"];
}) {
  const [agreedRate, setAgreedRate] = useState(chase?.agreed_amount != null ? String(chase.agreed_amount) : "");
  const [rentalMode, setRentalMode] = useState("charged");
  const [ratePeriod, setRatePeriod] = useState("week");
  const [startDate, setStartDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState("");
  const [notes, setNotes] = useState(chase?.notes ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from("rental_agreements").insert({
      customer: bin.customer,
      site: bin.site || null,
      container_type: bin.containerType || null,
      agreed_rate: agreedRentalRate(rentalMode, agreedRate ? Number(agreedRate) : null),
      rental_mode: rentalMode,
      rate_period: ratePeriod,
      start_date: startDate || null,
      end_date: endDate || null,
      status: "active",
      notes: notes.trim() || null,
      source: "over_rental",
      chase_id: chase?.id ?? null,
      created_by: userId,
    });
    setSaving(false);
    if (error) {
      toast({ title: "Failed to create agreement", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Rental agreement created", description: `${bin.customer} — ${bin.containerType}` });
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileCheck className="h-5 w-5 text-primary" /> Create Rental Agreement
          </DialogTitle>
          <DialogDescription>
            {bin.customer} — {bin.site || "No site"} — {bin.containerType}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4 py-2">
          <div className="col-span-2 space-y-1.5"><Label>Rental Option</Label><Select value={rentalMode} onValueChange={setRentalMode}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="charged">Rental</SelectItem><SelectItem value="no_rental">No Rental</SelectItem></SelectContent></Select></div>
          <div className="space-y-1.5">
            <Label>Agreed Rate (£)</Label>
            <Input type="number" step="0.01" disabled={rentalMode === "no_rental"} value={rentalMode === "no_rental" ? "0" : agreedRate} onChange={(e) => setAgreedRate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Per</Label>
            <Select value={ratePeriod} onValueChange={setRatePeriod}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="day">Day</SelectItem>
                <SelectItem value="week">Week</SelectItem>
                <SelectItem value="month">Month</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Start Date</Label>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>End Date</Label>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label>Notes</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Create Agreement"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type CollectCandidate = { job_number: string; job_date: string | null; site: string | null; container_type: string | null };

function CollectDialog({ bin, chase, userId, onClose, onSaved, toast }: {
  bin: OverRentalBin; chase?: Chase; userId: string | null;
  onClose: () => void; onSaved: () => void; toast: ReturnType<typeof useToast>["toast"];
}) {
  const [ticket, setTicket] = useState(chase?.collection_ticket ?? "");
  const [date, setDate] = useState(chase?.collected_date ?? "");
  const [notes, setNotes] = useState(chase?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [candidates, setCandidates] = useState<CollectCandidate[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);

  // Find Skiptrak collection tickets that plausibly match this bin. Collections are
  // often logged with a blank or differently-spelled site, so we match on customer OR
  // site and (loosely) container type, newest first. Picking a ticket auto-fills the date.
  useEffect(() => {
    (async () => {
      setLoadingTickets(true);
      const { data } = await supabase
        .from("data_hub_jobs")
        .select("job_number,job_date,site,container_type,customer")
        .eq("source", "skiptrak")
        .eq("movement_type", "Collect")
        .or(`customer.ilike.${bin.customer},site.ilike.${bin.site}`)
        .order("job_date", { ascending: false })
        .limit(50);
      const rows = (data ?? []) as (CollectCandidate & { customer: string | null })[];
      // Prefer same container type, but keep all as fallback.
      const sameType = rows.filter((r) => (r.container_type ?? "").toLowerCase().trim() === bin.containerType.toLowerCase().trim());
      const list = (sameType.length ? sameType : rows).map(({ job_number, job_date, site, container_type }) => ({ job_number, job_date, site, container_type }));
      setCandidates(list);
      // Auto-select the most recent matching collection if nothing recorded yet.
      if (!chase?.collection_ticket && list.length) {
        setTicket(list[0].job_number);
        setDate(list[0].job_date ?? "");
      } else if (!chase?.collected_date && chase?.collection_ticket) {
        const found = list.find((l) => l.job_number === chase.collection_ticket);
        if (found?.job_date) setDate(found.job_date);
      }
      setLoadingTickets(false);
    })();
  }, [bin.customer, bin.site, bin.containerType, chase?.collection_ticket, chase?.collected_date]);

  const onPickTicket = (jobNumber: string) => {
    setTicket(jobNumber);
    const found = candidates.find((c) => c.job_number === jobNumber);
    if (found?.job_date) setDate(found.job_date);
  };

  const save = async () => {
    setSaving(true);
    const id = await ensureChase(bin, userId, chase);
    if (!id) { setSaving(false); toast({ title: "Failed to save", variant: "destructive" }); return; }
    const { error } = await supabase.from("rental_chases").update({
      collected: true,
      collection_ticket: ticket.trim() || null,
      collected_date: date || null,
      chase_status: "resolved",
      notes: notes.trim() || null,
    }).eq("id", id);
    setSaving(false);
    if (error) { toast({ title: "Failed to save", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Marked as collected", description: "Removed from the over-rental list." });
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Mark as Collected</DialogTitle>
          <DialogDescription>{bin.customer} — {bin.site} ({bin.containerType})</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <p className="text-sm text-muted-foreground">
            Pick the Skiptrak collection ticket — the collection date is filled in automatically from that ticket. The bin will drop off the over-rental list.
          </p>
          <div className="space-y-1.5">
            <Label>Skiptrak Collection Ticket</Label>
            {loadingTickets ? (
              <Skeleton className="h-10 w-full" />
            ) : candidates.length > 0 ? (
              <Select value={ticket} onValueChange={onPickTicket}>
                <SelectTrigger><SelectValue placeholder="Select a collection ticket" /></SelectTrigger>
                <SelectContent>
                  {candidates.map((c) => (
                    <SelectItem key={c.job_number} value={c.job_number}>
                      #{c.job_number} · {c.job_date ? format(new Date(c.job_date), "dd MMM yyyy") : "no date"}
                      {c.container_type ? ` · ${c.container_type}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <p className="text-xs text-muted-foreground">No matching Skiptrak collection ticket found — enter one manually below.</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Ticket / Job No.</Label>
              <Input value={ticket} onChange={(e) => setTicket(e.target.value)} placeholder="e.g. 44222" />
            </div>
            <div className="space-y-1.5">
              <Label>Collection Date</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Notes (optional)</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>
            <PackageCheck className="h-4 w-4 mr-1" /> {saving ? "Saving…" : "Confirm Collected"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ManageDialog({ bin, chase, profiles, userId, onRead, onClose, onSaved, toast }: {
  bin: OverRentalBin; chase?: Chase; profiles: Profile[]; userId: string | null;
  onRead?: () => void;
  onClose: () => void; onSaved: () => void; toast: ReturnType<typeof useToast>["toast"];
}) {
  const [status, setStatus] = useState(chase?.chase_status ?? "not_chased");
  const [agreed, setAgreed] = useState(chase?.agreed_to_pay ?? false);
  const [amount, setAmount] = useState(chase?.agreed_amount != null ? String(chase.agreed_amount) : "");
  const [agreedDate, setAgreedDate] = useState(chase?.agreed_date ?? "");
  const [assignedTo, setAssignedTo] = useState(chase?.assigned_to ?? "unassigned");
  const [notes, setNotes] = useState(chase?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<ChaseEmail[]>([]);

  useEffect(() => {
    if (chase?.id) {
      supabase.from("rental_chase_emails").select("id,to_email,subject,created_at").eq("chase_id", chase.id).order("created_at", { ascending: false })
        .then(({ data }) => setHistory((data ?? []) as ChaseEmail[]));
    }
  }, [chase?.id]);

  const save = async () => {
    setSaving(true);
    const id = await ensureChase(bin, userId, chase);
    if (!id) { setSaving(false); toast({ title: "Failed to save", variant: "destructive" }); return; }
    const { error } = await supabase.from("rental_chases").update({
      chase_status: status,
      agreed_to_pay: agreed,
      agreed_amount: amount ? Number(amount) : null,
      agreed_date: agreedDate || null,
      assigned_to: assignedTo === "unassigned" ? null : assignedTo,
      notes: notes.trim() || null,
    }).eq("id", id);
    setSaving(false);
    if (error) { toast({ title: "Failed to save", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Chase updated" });
    onSaved();
  };

  const promoteToAgreement = async () => {
    const { error } = await supabase.from("rental_agreements").insert({
      customer: bin.customer,
      site: bin.site,
      container_type: bin.containerType,
      agreed_rate: amount ? Number(amount) : null,
      start_date: agreedDate || null,
      status: "active",
      source: "promoted",
      chase_id: chase?.id ?? null,
      created_by: userId,
    });
    if (error) { toast({ title: "Failed to create agreement", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Rental agreement created", description: "Added to Confirmed Rental Agreements." });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Manage Rental Chase</DialogTitle>
          <DialogDescription>{bin.customer} — {bin.site} ({bin.containerType})</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Chase Status</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(STATUS_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <Label className="text-sm">Agreed to pay</Label>
              <p className="text-xs text-muted-foreground">Customer has accepted rental charges</p>
            </div>
            <Switch checked={agreed} onCheckedChange={setAgreed} />
          </div>

          {agreed && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Agreed Amount (£)</Label>
                <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Agreed Date</Label>
                <Input type="date" value={agreedDate} onChange={(e) => setAgreedDate(e.target.value)} />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Assigned To</Label>
            <Select value={assignedTo} onValueChange={setAssignedTo}>
              <SelectTrigger><SelectValue placeholder="Unassigned" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="unassigned">Unassigned</SelectItem>
                {profiles.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name || p.email}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Notes</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
          </div>

          <RentalNotes binKey={bin.binKey} rental={bin} legacyNotes={chase?.notes} userId={userId} onRead={onRead} />

          {agreed && (
            <Button variant="outline" className="w-full" onClick={promoteToAgreement}>
              <FileCheck className="h-4 w-4 mr-2" /> Create Confirmed Rental Agreement
            </Button>
          )}

          {history.length > 0 && (
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5"><History className="h-4 w-4" /> Chase Email History</Label>
              <div className="space-y-1 text-xs">
                {history.map((h) => (
                  <div key={h.id} className="flex justify-between rounded border p-2">
                    <span className="truncate">{h.subject || "(no subject)"} → {h.to_email}</span>
                    <span className="text-muted-foreground whitespace-nowrap ml-2">{format(new Date(h.created_at), "dd MMM yyyy")}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EmailDialog({ bin, chase, defaultEmail, customerId, contacts, freeDays, draftBody, userId, onClose, onSent, toast }: {
  bin: OverRentalBin; chase?: Chase; defaultEmail: string; customerId?: string; contacts: ChaseContact[]; freeDays: number; draftBody: string; userId: string | null;
  onClose: () => void; onSent: () => void; toast: ReturnType<typeof useToast>["toast"];
}) {
  const [to, setTo] = useState(defaultEmail);
  const [contactsOpen, setContactsOpen] = useState(false);
  const { forCustomer, others } = useMemo(() => splitChaseContacts(contacts, customerId), [contacts, customerId]);
  const [subject, setSubject] = useState(`Container rental notice — ${siteWithPostcode(bin)}`);
  const [body, setBody] = useState(draftBody);
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!to.trim()) { toast({ title: "Recipient email required", variant: "destructive" }); return; }
    setSending(true);
    try {
      const { error } = await supabase.functions.invoke("send-rental-chase-email", {
        body: { to: to.trim(), subject, body, customer: bin.customer, site: bin.site },
      });
      if (error) throw error;

      const chaseId = await ensureChase(bin, userId, chase);
      if (chaseId) {
        await supabase.from("rental_chase_emails").insert({
          chase_id: chaseId, to_email: to.trim(), subject, body, sent_by: userId,
        });
        // Move to "chased" unless already further along
        if (!chase || chase.chase_status === "not_chased") {
          await supabase.from("rental_chases").update({ chase_status: "chased" }).eq("id", chaseId);
        }
      }
      // Record the sent chase on the container's notes so the history shows what was said and when.
      // The author/date are stamped server-side; a failure here must not undo the sent email.
      const sentAt = new Date().toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" });
      const { error: noteError } = await supabase.from("rental_notes").insert({
        bin_key: bin.binKey,
        rental_ref: rentalRefFor(bin),
        agreement_id: null,
        body: `Chase email sent ${sentAt} to ${to.trim()}\nSubject: ${subject}\n\n${body}`,
      });
      // A changed address is kept on the customer's profile as a contact, so it is
      // offered next time. Saving it must never undo a sent email, so failures only warn.
      let savedNote = "";
      const sentTo = cleanEmail(to);
      if (customerId && sentTo) {
        const { data: existing } = await supabase.from("customer_contacts").select("id").eq("customer_id", customerId).ilike("email", sentTo).limit(1);
        if (!existing?.length) {
          const { error: contactError } = await supabase.from("customer_contacts").insert({ customer_id: customerId, full_name: sentTo.split("@")[0], email: sentTo });
          savedNote = contactError ? " — couldn't save the address to the customer" : " — address saved to the customer's contacts in Customer Setup";
        }
      } else if (!customerId && sentTo) {
        savedNote = " — no matching customer profile to save the address to";
      }
      if (noteError) savedNote += " — couldn't add the note to the container";
      toast({ title: "Chase email sent", description: `Sent to ${to.trim()}${savedNote}` });
      onSent();
    } catch (e: any) {
      toast({ title: "Failed to send", description: e?.message ?? "Unknown error", variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Chase Rental by Email</DialogTitle>
          <DialogDescription>{bin.customer} — {bin.site} ({bin.containerType}) · holding {binWasteTypeLabel(bin)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>To</Label>
            <Popover modal open={contactsOpen} onOpenChange={setContactsOpen}>
              <PopoverAnchor asChild>
                <div className="flex gap-2">
                  <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="customer@example.com" />
                  <PopoverTrigger asChild>
                    <Button type="button" variant="outline" className="shrink-0" aria-label="Choose a contact">
                      <Users className="h-4 w-4 mr-1" /> Contacts ({forCustomer.length})
                      <ChevronsUpDown className="h-3.5 w-3.5 ml-1 opacity-60" />
                    </Button>
                  </PopoverTrigger>
                </div>
              </PopoverAnchor>
              <PopoverContent align="start" className="p-0 w-[var(--radix-popover-trigger-width)]">
                <Command>
                  <CommandInput placeholder="Search name, email or customer…" />
                  <CommandList className="max-h-80">
                    <CommandEmpty>No matching contacts.</CommandEmpty>
                    <CommandGroup heading={`${bin.customer} (${forCustomer.length})`}>
                      {forCustomer.length === 0 && (
                        <div className="px-2 py-1.5 text-xs text-muted-foreground">No saved addresses for this customer.</div>
                      )}
                      {forCustomer.map((c) => (
                        <CommandItem
                          key={`own|${c.email}`}
                          value={`own ${c.name} ${c.email} ${c.customerName}`}
                          onSelect={() => { setTo(c.email); setContactsOpen(false); }}
                        >
                          <Check className={`h-4 w-4 mr-2 ${cleanEmail(to) === c.email ? "opacity-100" : "opacity-0"}`} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm">{c.name || c.email}</div>
                            {c.name && <div className="truncate text-xs text-muted-foreground">{c.email}</div>}
                          </div>
                          <span className="ml-2 text-xs text-muted-foreground whitespace-nowrap">{CHASE_CONTACT_SOURCE_LABEL[c.source]}</span>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                    {others.length > 0 && (
                      <CommandGroup heading={`Other customers (${others.length})`}>
                        {others.map((c) => (
                          <CommandItem
                            key={`${c.customerId}|${c.email}`}
                            value={`${c.customerId} ${c.name} ${c.email} ${c.customerName}`}
                            onSelect={() => { setTo(c.email); setContactsOpen(false); }}
                          >
                            <Check className={`h-4 w-4 mr-2 ${cleanEmail(to) === c.email ? "opacity-100" : "opacity-0"}`} />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm">{c.name ? `${c.name} · ${c.email}` : c.email}</div>
                              <div className="truncate text-xs text-muted-foreground">{c.customerName}</div>
                            </div>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    )}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {!defaultEmail && <p className="text-xs text-muted-foreground">No saved contact email found — pick one from Contacts or type it above.</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Subject</Label>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Message</Label>
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={12} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={send} disabled={sending}>
            <Mail className="h-4 w-4 mr-1" /> {sending ? "Sending…" : "Send Email"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OwnSkipDialog({ bin, chase, userId, onClose, onSaved, toast }: {
  bin: OverRentalBin; chase?: Chase; userId: string | null;
  onClose: () => void; onSaved: () => void; toast: ReturnType<typeof useToast>["toast"];
}) {
  const [notes, setNotes] = useState(chase?.notes ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const id = await ensureChase(bin, userId, chase);
    if (!id) { setSaving(false); toast({ title: "Failed to save", variant: "destructive" }); return; }
    const { error } = await supabase.from("rental_chases").update({
      own_skip: true,
      chase_status: "resolved",
      notes: notes.trim() || null,
    }).eq("id", id);
    setSaving(false);
    if (error) { toast({ title: "Failed to save", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Marked as own skip", description: "Cleared from the over-rental list." });
    onSaved();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Customer Owns This Skip</DialogTitle>
          <DialogDescription>{bin.customer} — {bin.site} ({bin.containerType})</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <p className="text-sm text-muted-foreground">
            Marks this container as the customer's own skip. It will be removed from the over-rental
            chase list and shown separately under "Customer Own Skip".
          </p>
          <div className="space-y-1.5">
            <Label>Notes (optional)</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="e.g. Customer owns the 12yd — we just tip and return." />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>
            <Package className="h-4 w-4 mr-1" /> {saving ? "Saving…" : "Confirm Own Skip"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
