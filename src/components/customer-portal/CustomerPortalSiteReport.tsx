import { useState, useEffect, useMemo } from "react";
import { jobCharges } from "@/lib/portal-job-charges";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { CalendarIcon, FileDown, Loader2, FileSpreadsheet, Filter, Pencil, Save, X, BellRing } from "lucide-react";
import { format, startOfMonth, endOfMonth, subMonths, subDays } from "date-fns";
import { cn } from "@/lib/utils";
import { jobsWithWeightInTonnes } from "@/lib/weighbridge-source";
import { DateRange } from "react-day-picker";
import * as XLSX from "xlsx";
import { useToast } from "@/hooks/use-toast";
import { ReportingPeriodSelector } from "./ReportingPeriodSelector";
import { CustomerPortalInvoiceSearch } from "./CustomerPortalInvoiceSearch";

type Site = {
  id: string;
  site_name: string;
  data_hub_customer: string | null;
  data_hub_site: string | null;
  data_hub_site_2: string | null;
  data_hub_site_3: string | null;
  data_hub_site_4: string | null;
  data_hub_site_5: string | null;
};

type JobRecord = {
  id: string;
  job_date: string;
  job_number: string;
  container_type: string | null;
  ewc: string | null;
  waste_description: string | null;
  weight_t: number | null;
  vehicle_registration: string | null;
  category: string | null;
  movement_type: string | null;
  site: string | null;
  raw: unknown;
  order_number_override: string | null;
  invoice_number?: string | null;
};

interface CustomerPortalSiteReportProps {
  customerId: string;
  customerName: string;
  accessibleSiteIds?: string[];
  isBroker?: boolean;
}

export function CustomerPortalSiteReport({ customerId, customerName, accessibleSiteIds, isBroker = false }: CustomerPortalSiteReportProps) {
  const { toast } = useToast();
  const [sites, setSites] = useState<Site[]>([]);
  const [brokerCustomerAliases, setBrokerCustomerAliases] = useState<string[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState(() => sessionStorage.getItem("portal-site-report-siteId") || "");
  const [dateRange, setDateRange] = useState<DateRange | undefined>(() => {
    const saved = sessionStorage.getItem("portal-site-report-dateRange");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          from: parsed.from ? new Date(parsed.from) : undefined,
          to: parsed.to ? new Date(parsed.to) : undefined,
        };
      } catch { /* fall through */ }
    }
    // Default to last 30 days
    const now = new Date();
    return {
      from: subDays(now, 30),
      to: now,
    };
  });

  // Persist selections to sessionStorage
  useEffect(() => {
    if (selectedSiteId) sessionStorage.setItem("portal-site-report-siteId", selectedSiteId);
  }, [selectedSiteId]);

  useEffect(() => {
    if (dateRange?.from || dateRange?.to) {
      sessionStorage.setItem("portal-site-report-dateRange", JSON.stringify({
        from: dateRange.from?.toISOString(),
        to: dateRange.to?.toISOString(),
      }));
    }
  }, [dateRange]);
  const [loading, setLoading] = useState(false);
  const [jobRecords, setJobRecords] = useState<JobRecord[]>([]);
  const [palletData, setPalletData] = useState<Record<string, { pet: number; cans: number }>>({});
  const [totalPalletsData, setTotalPalletsData] = useState<Record<string, number>>({});
  const [reportGenerated, setReportGenerated] = useState(false);
  const [podJobs, setPodJobs] = useState<Set<string>>(new Set());
  const [podDownloading, setPodDownloading] = useState<string | null>(null);
  const [wtnJobs, setWtnJobs] = useState<Set<string>>(new Set());
  const [wtnDownloading, setWtnDownloading] = useState<string | null>(null);

  const [selectedWasteTypes, setSelectedWasteTypes] = useState<string[]>([]);
  const [autoLoaded, setAutoLoaded] = useState(false);
  const [invoiceLookup, setInvoiceLookup] = useState<{ number: string; at: number } | null>(null);
  
  // PO editing state
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [editingPOValue, setEditingPOValue] = useState("");
  const [savingPO, setSavingPO] = useState(false);
  const [notificationEmail, setNotificationEmail] = useState<string>("orders@clewsrecycling.co.uk");
  // Batched PO changes awaiting notification
  const [pendingPOChanges, setPendingPOChanges] = useState<
    { jobId: string; siteName: string; jobNumber: string; jobDate: string; oldPONumber: string | null; newPONumber: string }[]
  >([]);
  const [notifyingPO, setNotifyingPO] = useState(false);

  useEffect(() => {
    loadSites();
    loadNotificationEmail();
  }, [customerId, customerName, accessibleSiteIds, isBroker]);

  // Auto-select most active site and generate report on first load
  useEffect(() => {
    if (autoLoaded || sites.length === 0) return;
    // If user already has a saved site selection, use that
    const savedSiteId = sessionStorage.getItem("portal-site-report-siteId");
    if (savedSiteId && sites.some(s => s.id === savedSiteId)) {
      setSelectedSiteId(savedSiteId);
      setAutoLoaded(true);
      return;
    }
    // Otherwise find the most active site by querying recent job counts
    const findMostActiveSite = async () => {
      const now = new Date();
      const thirtyDaysAgo = format(subDays(now, 30), "yyyy-MM-dd");
      const today = format(now, "yyyy-MM-dd");
      
      let bestSiteId = sites[0].id;
      let bestCount = 0;

      // One query for every site instead of a count per site (which timed out).
      const siteNamesBySite = new Map<string, string[]>();
      const allSiteNames = new Set<string>();
      const allCustomers = new Set<string>();

      for (const site of sites) {
        const siteNames = [
          site.data_hub_site,
          site.data_hub_site_2,
          site.data_hub_site_3,
          site.data_hub_site_4,
          site.data_hub_site_5,
        ].filter(Boolean) as string[];
        siteNamesBySite.set(site.id, siteNames);
        siteNames.forEach((n) => allSiteNames.add(n));
        if (site.data_hub_customer) allCustomers.add(site.data_hub_customer);
      }

      if (allSiteNames.size > 0 || allCustomers.size > 0) {
        // Two bounded queries (by site name, by customer) rather than one per
        // site, so customer-only sites are still counted and other customers'
        // jobs on an identically named site are not.
        const baseSelect = () =>
          supabase
            .from("data_hub_jobs")
            .select("site, customer")
            .gte("job_date", thirtyDaysAgo)
            .lte("job_date", today)
            .order("job_date", { ascending: false })
            .limit(5000);

        const [byName, byCustomer] = await Promise.all([
          allSiteNames.size > 0
            ? baseSelect().in("site", Array.from(allSiteNames))
            : Promise.resolve({ data: [] as any[] }),
          allCustomers.size > 0
            ? baseSelect().in("customer", Array.from(allCustomers))
            : Promise.resolve({ data: [] as any[] }),
        ]);

        const nameRows = (byName.data ?? []) as { site: string | null; customer: string | null }[];
        const customerRows = (byCustomer.data ?? []) as { site: string | null; customer: string | null }[];

        for (const site of sites) {
          const siteNames = siteNamesBySite.get(site.id) ?? [];
          let count = 0;
          if (siteNames.length > 0) {
            const names = new Set(siteNames);
            count = nameRows.filter(
              (j) =>
                j.site &&
                names.has(j.site) &&
                (!site.data_hub_customer || j.customer === site.data_hub_customer),
            ).length;
          } else if (site.data_hub_customer) {
            count = customerRows.filter((j) => j.customer === site.data_hub_customer).length;
          }
          if (count > bestCount) {
            bestCount = count;
            bestSiteId = site.id;
          }
        }
      }
      
      
      setSelectedSiteId(bestSiteId);
      setAutoLoaded(true);
    };
    
    findMostActiveSite();
  }, [sites, autoLoaded, isBroker, brokerCustomerAliases]);

  // Auto-generate report once site is auto-selected
  useEffect(() => {
    if (autoLoaded && selectedSiteId && !reportGenerated && dateRange?.from && dateRange?.to) {
      generateReport();
    }
  }, [autoLoaded, selectedSiteId]);

  const loadSites = async () => {
    if (accessibleSiteIds) {
      if (accessibleSiteIds.length > 0) {
        const { data } = await supabase
          .from("customer_sites")
          .select("id, site_name, data_hub_customer, data_hub_site, data_hub_site_2, data_hub_site_3, data_hub_site_4, data_hub_site_5")
          .in("id", accessibleSiteIds)
          .order("site_name");

        setBrokerCustomerAliases([]);
        setSites(data ?? []);
        return;
      }

      setBrokerCustomerAliases([]);
      setSites([]);
      return;
    }

    const { data } = await supabase
      .from("customer_sites")
      .select("id, site_name, data_hub_customer, data_hub_site, data_hub_site_2, data_hub_site_3, data_hub_site_4, data_hub_site_5")
      .eq("customer_id", customerId)
      .order("site_name");

    setBrokerCustomerAliases([]);
    setSites(data ?? []);
  };

  const loadNotificationEmail = async () => {
    const { data } = await supabase
      .from("customers")
      .select("po_notification_email")
      .eq("id", customerId)
      .maybeSingle();
    if (data?.po_notification_email) {
      setNotificationEmail(data.po_notification_email);
    }
  };

  const fetchPalletData = async (jobs: JobRecord[]) => {
    if (!jobs.length) {
      setPalletData({});
      setTotalPalletsData({});
      return;
    }
    const jobNumbers = jobs.map(j => j.job_number).filter(Boolean);
    if (!jobNumbers.length) {
      setPalletData({});
      setTotalPalletsData({});
      return;
    }

    // Load reports store job numbers in the 'notes' field
    const { data: reports } = await supabase
      .from("load_reports")
      .select("id, notes, total_pallets")
      .in("notes", jobNumbers);

    if (!reports || reports.length === 0) {
      setPalletData({});
      setTotalPalletsData({});
      return;
    }

    // Build total pallets map from load reports
    const totalPalletsMap: Record<string, number> = {};
    for (const r of reports) {
      const jobNum = r.notes?.trim();
      if (jobNum && r.total_pallets > 0) {
        totalPalletsMap[jobNum] = (totalPalletsMap[jobNum] || 0) + r.total_pallets;
      }
    }
    setTotalPalletsData(totalPalletsMap);

    const reportIds = reports.map(r => r.id);
    const noteToReportId = new Map(reports.map(r => [r.notes?.trim(), r.id]));

    const { data: lineItems } = await supabase
      .from("load_line_items")
      .select("load_report_id, waste_type, pallet_count")
      .in("load_report_id", reportIds)
      .in("waste_type", ["Pallets of PET", "Pallets of Cans", "Cans"]);

    const reportIdToJobNumber = new Map<string, string>();
    for (const [note, reportId] of noteToReportId) {
      if (note && reportId) reportIdToJobNumber.set(reportId, note);
    }

    const result: Record<string, { pet: number; cans: number }> = {};
    for (const li of lineItems ?? []) {
      const jobNum = reportIdToJobNumber.get(li.load_report_id);
      if (!jobNum) continue;
      if (!result[jobNum]) result[jobNum] = { pet: 0, cans: 0 };
      if (li.waste_type === "Pallets of PET") result[jobNum].pet += li.pallet_count;
      if (li.waste_type === "Cans" || li.waste_type === "Pallets of Cans") result[jobNum].cans += li.pallet_count;
    }
    setPalletData(result);
  };

  const fetchPodAvailability = async (jobs: JobRecord[]) => {
    const jobNumbers = Array.from(
      new Set(jobs.map((j) => j.job_number).filter(Boolean) as string[])
    );
    if (!jobNumbers.length) {
      setPodJobs(new Set());
      return;
    }
    try {
      const { data, error } = await supabase.functions.invoke("pod-lookup", {
        body: { job_numbers: jobNumbers },
      });
      if (error) throw error;
      setPodJobs(new Set<string>((data?.available ?? []).map(String)));
    } catch (e) {
      console.error("POD lookup failed", e);
      setPodJobs(new Set());
    }
  };

  const downloadPod = async (jobNumber: string) => {
    setPodDownloading(jobNumber);
    try {
      const { data, error } = await supabase.functions.invoke("pod-lookup", {
        body: { job_number: jobNumber },
      });
      if (error) throw error;
      if (!data?.url) {
        toast({ title: "No POD found", description: `No proof of delivery for job ${jobNumber}.`, variant: "destructive" });
        return;
      }
      const a = document.createElement("a");
      a.href = data.url;
      a.download = data.file_name ?? `POD-${jobNumber}.pdf`;
      a.target = "_blank";
      a.rel = "noopener";
      a.click();
    } catch (e: any) {
      toast({ title: "Download failed", description: e?.message, variant: "destructive" });
    } finally {
      setPodDownloading(null);
    }
  };

  const fetchWtnAvailability = async (jobs: JobRecord[]) => {
    const jobNumbers = Array.from(new Set(jobs.map((j) => j.job_number).filter(Boolean) as string[]));
    if (!jobNumbers.length) {
      setWtnJobs(new Set());
      return;
    }
    try {
      const { data, error } = await supabase.functions.invoke("wtn-lookup", {
        body: { job_numbers: jobNumbers },
      });
      if (error) throw error;
      setWtnJobs(new Set<string>((data?.available ?? []).map(String)));
    } catch (e) {
      console.error("WTN lookup failed", e);
      setWtnJobs(new Set());
    }
  };

  const downloadWtn = async (jobNumber: string) => {
    setWtnDownloading(jobNumber);
    try {
      const { data, error } = await supabase.functions.invoke("wtn-lookup", {
        body: { job_number: jobNumber },
      });
      if (error) throw error;
      if (!data?.url) {
        toast({ title: "No WTN found", description: `No waste transfer note for job ${jobNumber}.`, variant: "destructive" });
        return;
      }
      const a = document.createElement("a");
      a.href = data.url;
      a.download = data.file_name ?? `WTN-${jobNumber}.pdf`;
      a.target = "_blank";
      a.rel = "noopener";
      a.click();
    } catch (e: any) {
      toast({ title: "Download failed", description: e?.message, variant: "destructive" });
    } finally {
      setWtnDownloading(null);
    }
  };




  const generateReport = async () => {
    if (!selectedSiteId || !dateRange?.from || !dateRange?.to) return;

    setLoading(true);
    setReportGenerated(false);
    setSelectedWasteTypes([]);

    try {
      const site = sites.find((s) => s.id === selectedSiteId);
      if (!site) return;

      const siteNames = [
        site.data_hub_site,
        site.data_hub_site_2,
        site.data_hub_site_3,
        site.data_hub_site_4,
        site.data_hub_site_5,
      ].filter(Boolean) as string[];

      const customerFilters = site.data_hub_customer
        ? [site.data_hub_customer]
        : [];

      if (siteNames.length === 0 && customerFilters.length === 0) {
        setJobRecords([]);
        setReportGenerated(true);
        return;
      }

      const startDate = format(dateRange.from, "yyyy-MM-dd");
      const endDate = format(dateRange.to, "yyyy-MM-dd");

      let query = supabase
        .from("data_hub_jobs")
        .select("id, job_date, job_number, container_type, ewc, waste_description, weight_t, vehicle_registration, category, movement_type, site, raw, order_number_override, source, linked_skip_job, invoice_number")
        .gte("job_date", startDate)
        .lte("job_date", endDate)
        .order("job_date", { ascending: true });

      if (customerFilters.length > 0) query = query.in("customer", customerFilters);

      if (siteNames.length > 0) {
        query = query.in("site", siteNames);
      }

      const { data: jobs, error } = await query;

      if (error) throw error;

      // Drop Midweigh weighbridge tickets that are linked to a Skiptrak job —
      // they are the same movement, so showing both duplicates the record.
      const deduped = jobsWithWeightInTonnes((jobs ?? []).filter((j: any) => {
        if (j.source !== "midweigh") return true;
        return !String(j.linked_skip_job ?? "").trim();
      }));

      setJobRecords(deduped);
      setReportGenerated(true);

      // Fetch PET/Cans pallet counts from load reports
      await fetchPalletData(deduped);

      // Which of these jobs have a Proof of Delivery on file
      await fetchPodAvailability(deduped);
      await fetchWtnAvailability(deduped);

    } catch (error) {
      console.error("Error generating report:", error);
    } finally {
      setLoading(false);
    }
  };

  const uniqueWasteTypes = useMemo(() => {
    const types = new Set<string>();
    jobRecords.forEach((job) => {
      if (job.waste_description) types.add(job.waste_description);
    });
    return Array.from(types).sort();
  }, [jobRecords]);

  const filteredJobRecords = useMemo(() => {
    if (selectedWasteTypes.length === 0) return jobRecords;
    return jobRecords.filter((job) => 
      job.waste_description && selectedWasteTypes.includes(job.waste_description)
    );
  }, [jobRecords, selectedWasteTypes]);

  const getRawNumber = (job: JobRecord, key: string): number | null => {
    const rawObj = job.raw && typeof job.raw === "object" && !Array.isArray(job.raw) ? (job.raw as Record<string, unknown>) : null;
    const val = rawObj?.[key];
    if (typeof val === "number") return val;
    if (typeof val === "string") {
      const parsed = parseFloat(val);
      return isNaN(parsed) ? null : parsed;
    }
    return null;
  };

  const getJobCost = (job: JobRecord): number | null => getRawNumber(job, "Cost");
  const getHaulageCost = (job: JobRecord): number | null => getRawNumber(job, "Haulage Cost");

  const totalWeight = filteredJobRecords.reduce((sum, r) => sum + (r.weight_t || 0), 0);
  const totalCost = filteredJobRecords.reduce((sum, r) => sum + (getJobCost(r) || 0), 0);
  const totalHaulageCost = filteredJobRecords.reduce((sum, r) => sum + (getHaulageCost(r) || 0), 0);
  const totalAddedCost = filteredJobRecords.reduce((sum, r) => sum + (jobCharges(r.raw).added || 0), 0);
  const totalWasteCharge = filteredJobRecords.reduce((sum, r) => sum + (jobCharges(r.raw).waste || 0), 0);
  const selectedSite = sites.find((s) => s.id === selectedSiteId);

  const getOrderNumber = (job: JobRecord): string | null => {
    // Prefer override value if set
    if (job.order_number_override && job.order_number_override.trim()) {
      return job.order_number_override.trim();
    }
    const rawObj = job.raw && typeof job.raw === "object" && !Array.isArray(job.raw) ? (job.raw as Record<string, unknown>) : null;
    const orderNo = rawObj?.["Order No"];
    if (typeof orderNo === "string" && orderNo.trim()) return orderNo.trim();
    if (typeof orderNo === "number") return String(orderNo);
    return null;
  };

  const getOriginalOrderNumber = (job: JobRecord): string | null => {
    const rawObj = job.raw && typeof job.raw === "object" && !Array.isArray(job.raw) ? (job.raw as Record<string, unknown>) : null;
    const orderNo = rawObj?.["Order No"];
    if (typeof orderNo === "string" && orderNo.trim()) return orderNo.trim();
    if (typeof orderNo === "number") return String(orderNo);
    return null;
  };

  const startEditingPO = (job: JobRecord) => {
    setEditingJobId(job.id);
    setEditingPOValue(getOrderNumber(job) || "");
  };

  const cancelEditingPO = () => {
    setEditingJobId(null);
    setEditingPOValue("");
  };

  const savePONumber = async (job: JobRecord) => {
    if (!editingPOValue.trim()) {
      toast({ title: "Error", description: "Please enter a PO number.", variant: "destructive" });
      return;
    }

    setSavingPO(true);
    try {
      const oldPO = getOrderNumber(job);
      const newPO = editingPOValue.trim();

      // Update the database
      const { error: updateError } = await supabase
        .from("data_hub_jobs")
        .update({ order_number_override: newPO })
        .eq("id", job.id);

      if (updateError) throw updateError;

      // Update local state
      setJobRecords((prev) =>
        prev.map((j) =>
          j.id === job.id ? { ...j, order_number_override: newPO } : j
        )
      );

      const jobDateStr = job.job_date ? format(new Date(job.job_date), "dd/MM/yyyy") : "";
      const siteName = selectedSite?.site_name || "";

      // Queue the change for a grouped notification (instead of sending one email per PO)
      let originalOldPO = oldPO;
      setPendingPOChanges((prev) => {
        const entry = {
          jobId: job.id,
          siteName,
          jobNumber: job.job_number,
          jobDate: jobDateStr,
          oldPONumber: oldPO,
          newPONumber: newPO,
        };
        const existingIdx = prev.findIndex((c) => c.jobId === job.id);
        if (existingIdx >= 0) {
          const next = [...prev];
          // Keep the original oldPONumber, update to latest newPONumber
          originalOldPO = next[existingIdx].oldPONumber;
          next[existingIdx] = { ...entry, oldPONumber: next[existingIdx].oldPONumber };
          return next;
        }
        return [...prev, entry];
      });

      // Persist the pending change so the team is still auto-notified after 20 minutes
      // even if the user closes the tab without pressing "Ready to notify".
      try {
        const { data: userData } = await supabase.auth.getUser();
        // Remove any earlier unsent entry for this job, then insert the latest.
        await supabase
          .from("po_pending_changes")
          .delete()
          .eq("job_id", job.id)
          .eq("sent", false);
        await supabase.from("po_pending_changes").insert({
          customer_id: customerId,
          customer_name: customerName,
          user_id: userData.user?.id,
          changed_by: userData.user?.email || "Unknown",
          notification_email: notificationEmail,
          job_id: job.id,
          site_name: siteName,
          job_number: job.job_number,
          job_date: jobDateStr,
          old_po_number: originalOldPO,
          new_po_number: newPO,
          sent: false,
        });
      } catch (persistErr) {
        console.error("Failed to persist pending PO change:", persistErr);
      }

      toast({ title: "Saved", description: "PO number updated. Notify the team when you're done." });
      setEditingJobId(null);
      setEditingPOValue("");
    } catch (error: any) {
      console.error("Error saving PO number:", error);
      toast({ title: "Error", description: error?.message || "Failed to save PO number.", variant: "destructive" });
    } finally {
      setSavingPO(false);
    }
  };

  const notifyPOChanges = async () => {
    if (pendingPOChanges.length === 0) return;
    setNotifyingPO(true);
    try {
      const changedBy = (await supabase.auth.getUser()).data.user?.email || "Unknown";
      const { error: notifyError } = await supabase.functions.invoke("po-change-notification", {
        body: {
          notificationEmail,
          customerName,
          changedBy,
          changes: pendingPOChanges.map(({ siteName, jobNumber, jobDate, oldPONumber, newPONumber }) => ({
            siteName,
            jobNumber,
            jobDate,
            oldPONumber,
            newPONumber,
          })),
        },
      });

      if (notifyError) throw notifyError;

      // Mark the persisted pending changes as sent so they aren't auto-sent again.
      const jobIds = pendingPOChanges.map((c) => c.jobId);
      if (jobIds.length > 0) {
        await supabase
          .from("po_pending_changes")
          .update({ sent: true, sent_at: new Date().toISOString() })
          .in("job_id", jobIds)
          .eq("sent", false);
      }

      toast({
        title: "Notification sent",
        description: `Notified the team of ${pendingPOChanges.length} PO change${pendingPOChanges.length === 1 ? "" : "s"}.`,
      });
      setPendingPOChanges([]);
    } catch (error: any) {
      console.error("Error sending PO notification:", error);
      toast({ title: "Error", description: error?.message || "Failed to send notification.", variant: "destructive" });
    } finally {
      setNotifyingPO(false);
    }
  };

  const clearPOChanges = async () => {
    const jobIds = pendingPOChanges.map((c) => c.jobId);
    setPendingPOChanges([]);
    if (jobIds.length > 0) {
      try {
        await supabase
          .from("po_pending_changes")
          .delete()
          .in("job_id", jobIds)
          .eq("sent", false);
      } catch (err) {
        console.error("Failed to clear pending PO changes:", err);
      }
    }
  };

  const toggleWasteType = (wasteType: string) => {
    setSelectedWasteTypes((prev) =>
      prev.includes(wasteType)
        ? prev.filter((t) => t !== wasteType)
        : [...prev, wasteType]
    );
  };

  const exportToExcel = () => {
    if (!selectedSite || !dateRange?.from || !dateRange?.to) return;

    // Helper to round numbers for Excel (keeps as number type)
    const round2 = (n: number) => Math.round(n * 100) / 100;

    const wb = XLSX.utils.book_new();

    const headerData = [
      ["Site Recycling Report"],
      [],
      ["Customer:", customerName],
      ["Site:", selectedSite.site_name],
      ["Date Range:", `${format(dateRange.from, "dd/MM/yyyy")} - ${format(dateRange.to, "dd/MM/yyyy")}`],
      ["Generated:", format(new Date(), "dd/MM/yyyy HH:mm")],
      [],
      ["Total Jobs:", filteredJobRecords.length],
      ["Total Weight (t):", round2(totalWeight)],
      ["Total Cost (£):", round2(totalCost)],
      ["Total Waste (£):", round2(totalWasteCharge)],
      ["Total Haulage (£):", round2(totalHaulageCost)],
      ["Total Added Cost (£):", round2(totalAddedCost)],
      [],
      [],
    ];

    const hasPallet = Object.keys(palletData).length > 0;
    const hasTotalPallets = Object.keys(totalPalletsData).length > 0;
    const detailHeaders = ["Date", "Order No.", "Job No.", "Invoice No.", "Movement", "Container", "EWC", "Waste Type", "Vehicle", "Weight (t)", "Total (£)", "Waste (£)", "Haulage (£)", "Added Cost (£)", ...(hasTotalPallets ? ["Pallets"] : []), ...(hasPallet ? ["PET Pallets", "Can Pallets"] : [])];
    const detailData = filteredJobRecords.map((job) => [
      job.job_date ? format(new Date(job.job_date), "dd/MM/yyyy") : "",
      getOrderNumber(job) || "",
      job.job_number || "",
      job.invoice_number || "",
      job.movement_type || "",
      job.container_type || "",
      job.ewc || "",
      job.waste_description || "",
      job.vehicle_registration || "",
      job.weight_t != null ? round2(job.weight_t) : "",
      getJobCost(job) != null ? round2(getJobCost(job)!) : "",
      jobCharges(job.raw).waste ?? "",
      getHaulageCost(job) != null ? round2(getHaulageCost(job)!) : "",
      jobCharges(job.raw).added != null ? round2(jobCharges(job.raw).added!) : "",
      ...(hasTotalPallets ? [totalPalletsData[job.job_number] || ""] : []),
      ...(hasPallet ? [palletData[job.job_number]?.pet || "", palletData[job.job_number]?.cans || ""] : []),
    ]);

    const wsData = [...headerData, detailHeaders, ...detailData];
    const ws = XLSX.utils.aoa_to_sheet(wsData);

    ws["!cols"] = [
      { wch: 12 }, { wch: 15 }, { wch: 15 }, { wch: 14 }, { wch: 12 }, { wch: 25 }, { wch: 12 },
      { wch: 30 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 },
      ...(hasTotalPallets ? [{ wch: 10 }] : []),
      ...(hasPallet ? [{ wch: 12 }, { wch: 12 }] : []),
    ];

    XLSX.utils.book_append_sheet(wb, ws, "Site Report");

    const fileName = `${customerName}_${selectedSite.site_name}_${format(dateRange.from, "yyyyMMdd")}-${format(dateRange.to, "yyyyMMdd")}.xlsx`;
    XLSX.writeFile(wb, fileName);
  };

  const wasteSummary = filteredJobRecords.reduce((acc, job) => {
    const desc = job.waste_description || "Unknown";
    if (!acc[desc]) {
      acc[desc] = { count: 0, weight: 0 };
    }
    acc[desc].count += 1;
    acc[desc].weight += job.weight_t || 0;
    return acc;
  }, {} as Record<string, { count: number; weight: number }>);

  const sortedSummary = Object.entries(wasteSummary)
    .map(([desc, data]) => ({ desc, count: data.count, weight: data.weight }))
    .sort((a, b) => b.weight - a.weight);

  return (
    <div className="space-y-6">
      <CustomerPortalInvoiceSearch sites={sites} customerName={customerName} lookup={invoiceLookup} />
      <div className="grid md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Site</Label>
          <Select value={selectedSiteId} onValueChange={setSelectedSiteId}>
            <SelectTrigger>
              <SelectValue placeholder="Select site" />
            </SelectTrigger>
            <SelectContent>
              {sites.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.site_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <ReportingPeriodSelector
            customerId={customerId}
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
          />
        </div>
      </div>

      <div className="flex gap-2 flex-wrap">
        <Button
          onClick={generateReport}
          disabled={!selectedSiteId || !dateRange?.from || !dateRange?.to || loading}
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Generating...
            </>
          ) : (
            <>
              <FileDown className="h-4 w-4 mr-2" />
              Generate Report
            </>
          )}
        </Button>

        {reportGenerated && filteredJobRecords.length > 0 && (
          <Button variant="outline" onClick={exportToExcel}>
            <FileSpreadsheet className="h-4 w-4 mr-2" />
            Export to Excel
          </Button>
        )}
      </div>

      {reportGenerated && (
        <div className="space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h3 className="text-lg font-semibold">
              {selectedSite?.site_name} - {dateRange?.from && dateRange?.to && (
                <>
                  {format(dateRange.from, "dd MMM yyyy")} to {format(dateRange.to, "dd MMM yyyy")}
                </>
              )}
            </h3>
            <div className="flex gap-4 flex-wrap">
              <Badge variant="secondary" className="text-sm">
                {filteredJobRecords.length} jobs
              </Badge>
              <Badge variant="default" className="text-sm">
                {totalWeight.toFixed(2)} tonnes
              </Badge>
              <Badge variant="outline" className="text-sm">
                £{totalCost.toFixed(2)} total
              </Badge>
            </div>
          </div>

          {uniqueWasteTypes.length > 0 && (
            <div className="border rounded-lg p-4">
              <div className="flex items-center gap-2 mb-3">
                <Filter className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium text-sm">Filter by Waste Type</span>
                {selectedWasteTypes.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedWasteTypes([])}
                    className="h-6 px-2 text-xs"
                  >
                    Clear ({selectedWasteTypes.length})
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-3">
                {uniqueWasteTypes.map((wasteType) => (
                  <label
                    key={wasteType}
                    className="flex items-center gap-2 cursor-pointer text-sm"
                  >
                    <Checkbox
                      checked={selectedWasteTypes.includes(wasteType)}
                      onCheckedChange={() => toggleWasteType(wasteType)}
                    />
                    <span>{wasteType}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {sortedSummary.length > 0 && (
            <div className="border rounded-lg overflow-hidden">
              <div className="bg-muted/50 px-4 py-2 font-medium">Summary by Waste Type</div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Waste Type</TableHead>
                    <TableHead className="text-right">Jobs</TableHead>
                    <TableHead className="text-right">Weight (t)</TableHead>
                    <TableHead className="text-right">% of Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedSummary.map((row, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="font-medium">{row.desc}</TableCell>
                      <TableCell className="text-right">{row.count}</TableCell>
                      <TableCell className="text-right">{row.weight.toFixed(2)}</TableCell>
                      <TableCell className="text-right">
                        {totalWeight > 0 ? ((row.weight / totalWeight) * 100).toFixed(1) : 0}%
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/50 font-semibold">
                    <TableCell>Total</TableCell>
                    <TableCell className="text-right">{filteredJobRecords.length}</TableCell>
                    <TableCell className="text-right">{totalWeight.toFixed(2)}</TableCell>
                    <TableCell className="text-right">100%</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          )}

          {pendingPOChanges.length > 0 && (
            <div className="border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
              <div className="flex items-start gap-2">
                <BellRing className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-amber-900 dark:text-amber-200">
                    {pendingPOChanges.length} PO change{pendingPOChanges.length === 1 ? "" : "s"} ready to notify
                  </div>
                  <div className="text-xs text-amber-700 dark:text-amber-300">
                    {pendingPOChanges.map((c) => `${c.jobNumber} → ${c.newPONumber}`).join(", ")}
                  </div>
                  <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                    These will be sent automatically after 20 minutes if you don't notify sooner.
                  </div>
                </div>
              </div>
              <div className="flex gap-2 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={clearPOChanges}
                  disabled={notifyingPO}
                >
                  Clear
                </Button>
                <Button size="sm" onClick={notifyPOChanges} disabled={notifyingPO} className="gap-1.5">
                  {notifyingPO ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
                  Ready to notify of PO changes
                </Button>
              </div>
            </div>
          )}


          {(() => {
            const hasPalletData = Object.keys(palletData).length > 0;
            const hasTotalPallets = Object.keys(totalPalletsData).length > 0;
            return filteredJobRecords.length > 0 ? (
            <div className="border rounded-lg overflow-hidden">
              <div className="bg-muted/50 px-4 py-2 font-medium">Detailed Job Records</div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Order No.</TableHead>
                      <TableHead className="w-10"></TableHead>
                      <TableHead>Job No.</TableHead>
                      <TableHead className="whitespace-nowrap">Invoice No.</TableHead>
                      <TableHead>Movement</TableHead>
                      <TableHead>Container</TableHead>
                      <TableHead>EWC</TableHead>
                      <TableHead>Waste Type</TableHead>
                      <TableHead>Vehicle</TableHead>
                      <TableHead className="text-right">Weight (t)</TableHead>
                      <TableHead className="text-right">Total (£)</TableHead>
                      <TableHead className="text-right">Waste (£)</TableHead>
                      <TableHead className="text-right">Haulage (£)</TableHead>
                      <TableHead className="text-right whitespace-nowrap">Added Cost (£)</TableHead>
                      <TableHead className="text-center whitespace-nowrap">POD</TableHead>
                      <TableHead className="text-center whitespace-nowrap">WTN</TableHead>

                      {hasTotalPallets && <TableHead className="text-right">Pallets</TableHead>}
                      {hasPalletData && <TableHead className="text-right">PET Pallets</TableHead>}
                      {hasPalletData && <TableHead className="text-right">Can Pallets</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredJobRecords.map((job, idx) => {
                      const cost = getJobCost(job);
                      const charges = jobCharges(job.raw);
                      const orderNo = getOrderNumber(job);
                      const originalOrderNo = getOriginalOrderNumber(job);
                      const isEditing = editingJobId === job.id;
                      // PO is considered changed if override exists and differs from original
                      const isPOChanged = job.order_number_override && 
                        job.order_number_override.trim() !== (originalOrderNo || "");
                      return (
                        <TableRow key={idx}>
                          <TableCell>
                            {job.job_date ? format(new Date(job.job_date), "dd/MM/yyyy") : "-"}
                          </TableCell>
                          <TableCell className="font-mono text-sm">
                            {isEditing ? (
                              <Input
                                value={editingPOValue}
                                onChange={(e) => setEditingPOValue(e.target.value)}
                                className="h-8 w-28"
                                placeholder="Enter PO"
                                disabled={savingPO}
                              />
                            ) : (
                              <span className={isPOChanged ? "text-green-600 font-semibold" : ""}>
                                {orderNo || "-"}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            {isEditing ? (
                              <div className="flex gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 w-7 p-0"
                                  onClick={() => savePONumber(job)}
                                  disabled={savingPO}
                                >
                                  {savingPO ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 text-green-600" />}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 w-7 p-0"
                                  onClick={cancelEditingPO}
                                  disabled={savingPO}
                                >
                                  <X className="h-4 w-4 text-destructive" />
                                </Button>
                              </div>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0"
                                onClick={() => startEditingPO(job)}
                                title="Edit PO Number"
                              >
                                <Pencil className="h-3.5 w-3.5 text-muted-foreground hover:text-primary" />
                              </Button>
                            )}
                          </TableCell>
                          <TableCell className="font-mono text-sm">{job.job_number || "-"}</TableCell>
                          <TableCell className="font-mono text-sm">
                            {job.invoice_number ? (
                              <Button
                                variant="link"
                                className="h-auto p-0 font-mono text-sm"
                                title="Show every job on this invoice"
                                onClick={() => setInvoiceLookup({ number: job.invoice_number as string, at: Date.now() })}
                              >
                                {job.invoice_number}
                              </Button>
                            ) : (
                              "-"
                            )}
                          </TableCell>
                          <TableCell>{job.movement_type || "-"}</TableCell>
                          <TableCell>{job.container_type || "-"}</TableCell>
                          <TableCell className="font-mono text-sm">{job.ewc || "-"}</TableCell>
                          <TableCell>{job.waste_description || "-"}</TableCell>
                          <TableCell className="font-mono text-sm">{job.vehicle_registration || "-"}</TableCell>
                          <TableCell className="text-right">
                            {job.weight_t !== null ? job.weight_t.toFixed(2) : "-"}
                          </TableCell>
                          <TableCell className="text-right">
                            {cost !== null ? `£${cost.toFixed(2)}` : "-"}
                          </TableCell>
                          <TableCell className="text-right">
                            {charges.waste !== null ? `£${charges.waste.toFixed(2)}` : "-"}
                          </TableCell>
                          <TableCell className="text-right">
                            {(() => { const hc = getHaulageCost(job); return hc !== null ? `£${hc.toFixed(2)}` : "-"; })()}
                          </TableCell>
                          <TableCell className="text-right">
                            {charges.added !== null ? `£${charges.added.toFixed(2)}` : "-"}
                          </TableCell>
                          <TableCell className="text-center">
                            {job.job_number && podJobs.has(job.job_number) ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0"
                                title="Download Proof of Delivery"
                                disabled={podDownloading === job.job_number}
                                onClick={() => downloadPod(job.job_number)}
                              >
                                {podDownloading === job.job_number ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <FileDown className="h-4 w-4 text-primary" />
                                )}
                              </Button>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            {job.job_number && wtnJobs.has(job.job_number) ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0"
                                title="Download Waste Transfer Note"
                                disabled={wtnDownloading === job.job_number}
                                onClick={() => downloadWtn(job.job_number)}
                              >
                                {wtnDownloading === job.job_number ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <FileDown className="h-4 w-4 text-primary" />
                                )}
                              </Button>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </TableCell>

                          {hasTotalPallets && (
                            <TableCell className="text-right font-medium">
                              {totalPalletsData[job.job_number] || "-"}
                            </TableCell>
                          )}
                          {hasPalletData && (
                            <TableCell className="text-right">
                              {palletData[job.job_number]?.pet || "-"}
                            </TableCell>
                          )}
                          {hasPalletData && (
                            <TableCell className="text-right">
                              {palletData[job.job_number]?.cans || "-"}
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : (
            <p className="text-muted-foreground text-center py-8">
              No job records found for this site and date range.
            </p>
          );
          })()}
        </div>
      )}
    </div>
  );
}
