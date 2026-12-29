import { WeighOneYard } from "@/components/weighone/WeighOneYard";
import { BanksmanTicketReport, type LinkedBanksmanJob } from "@/components/weighone/BanksmanTicketReport";
import { useBanksmanJobs } from "@/components/banksman/useBanksmanJobs";
import { useTippingSites } from "@/hooks/useTippingSites";
import { useVerifiedTippingSites, type VerifiedTippingSite } from "@/hooks/useVerifiedTippingSites";
import { TippingSiteQuickDialog } from "@/components/weighone/TippingSiteQuickDialog";
import { RouteOneArrivalPicker, type ArrivingJob } from "@/components/weighone/RouteOneArrivalPicker";
import { CONTAINER_GROUPS, bookingContainerLabel } from "@/lib/container-taxonomy";
import { WASTE_OUT_CONTAINERS, recogniseContainer } from "@/lib/weighone-waste-out";
import { INBOUND_CONTAINER_GROUPS, isPickedContainer } from "@/lib/weighone-container-groups";

import { ContainerAccordion } from "@/components/weighone/ContainerAccordion";
import { WasteOutProductPicker, type WasteOutProductOption } from "@/components/weighone/WasteOutProductPicker";
import { WasteInTypePicker } from "@/components/weighone/WasteInTypePicker";
import { findSameWasteStream, formatEwc } from "@/lib/waste-streams";
import { WasteStreamPicker } from "@/components/route-one/WasteStreamPicker";
import { WasteRefFor } from "@/components/waste/WasteRefChip";
import { BanksmanAlertsPanel } from "@/components/banksman/BanksmanAlertsPanel";
import { BanksmanSettings } from "@/components/banksman/BanksmanSettings";
import { CombinedTicketList } from "@/components/weighone/CombinedTicketList";
import { Link, useSearchParams } from "react-router-dom";
import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { formatKgAsTonnes, formatTonnes } from "@/lib/weight-format";
import { Download, Copy, Scale, Activity, Truck, Plus, Printer, Search, ArrowDownUp, Clock, CheckCircle2, XCircle, Weight, FileText, Trash2, PoundSterling, Settings, Database, HardHat, Users, Pencil, Maximize2, Minimize2, AlertTriangle as AlertTriangleIcon } from "lucide-react";
import { WeighOneCMS } from "@/components/weighone/WeighOneCMS";
import MidweighHistory from "@/components/weighone/MidweighHistory";
import { WeighbridgeRatesSettings, useWeighbridgeRates, resolveRate } from "@/components/weighone/WeighbridgeRatesSettings";
import { BanksmanAppGuide } from "@/components/apps/BanksmanAppGuide";
import { YardStaffSettings } from "@/components/route-one/YardStaffSettings";
import { WtnTemplateEditor, useWtnTemplate } from "@/components/weighone/WtnTemplateEditor";
import { StagedAttachmentPicker, WeighbridgeAttachments, uploadWeighbridgeAttachments, type StagedAttachment } from "@/components/weighone/WeighbridgeAttachments";
import { DEFAULT_WTN_TEMPLATE, WTN_COMPANY_DETAILS, renderWtnSheet } from "@/lib/wtn-ticket-template";
import { wtnHtmlToPdf, downloadBlob } from "@/lib/wtn-ticket-pdf";
import { wasteOutProducerSignature } from "@/lib/waste-out-signatures";
import { signaturePrintMarkup, signoffAt } from "@/lib/weighone-signature-times";
import { routeOneSkipDetails, importedSkipWaste, routeOneSkipProducer } from "@/lib/routeone-skip-ticket";
import { effectiveMinWeightKg, hasWeighbridgePricing, minimumChargeFor, weightChargeFor } from "@/lib/weighone-pricing-policy";
import { format, formatDistanceToNow } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import { SignatureField } from "@/components/SignatureField";
import { WeighOnePaymentPanel, PaymentFields } from "@/components/weighone/WeighOnePaymentPanel";
import { paymentFromStored, paymentPatch, paymentProblem, ticketPaymentLabel, type PaymentInput } from "@/lib/weighone-payment";
import { invoiceFromSource } from "@/components/finance/ReadyToInvoiceTab";
import { WasteClassificationFields, asClassification, type WasteClassification } from "@/components/dwt/WasteClassificationFields";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { TicketCertificateButton } from "@/components/certificates/TicketCertificateButton";
import type { CertificateTicket } from "@/lib/certificate-of-destruction";
import { londonCalendarKey } from "@/lib/ui-calendar";
import { buttonVariants } from "@/components/ui/button";
import { useTestModeActive, TestModeSettingsCard, TestBadge, TestModeBanner, isTestRecord } from "@/lib/test-mode";
import { planTicketDeletion, ticketDeletionUnlinks, type TicketDeletionLinks } from "@/lib/weighone-ticket-delete";

type WeighbridgeStatus = "first_weigh" | "completed" | "voided";

const PHYSICAL_FORMS = ["Solid", "Liquid", "Sludge", "Powder", "Gas", "Mixed"];
const MEANS_OF_TRANSPORT = ["Road", "Rail", "Sea", "Air", "Inland Waterway"];

/** Job types as set up in Skiptrak */
const JOB_TYPES = [
  { value: "waste_in", label: "Waste IN" },
  { value: "waste_out", label: "Waste OUT" },
  { value: "skip", label: "Skip" },
] as const;

const jobTypeLabel = (v: string | null | undefined) =>
  JOB_TYPES.find((j) => j.value === v)?.label ?? "-";



/** Our own vehicles are Clews Recycling — carrier defaults for Skip jobs */
const OWN_CARRIER_NAME = "Clews Recycling Limited";



interface WeighbridgeTransaction {
  id: string;
  ticket_number: string;
  vehicle_reg: string;
  customer: string | null;
  site: string | null;
  driver_name: string | null;
  waste_description: string | null;
  ewc_code: string | null;
  waste_classification: unknown;
  container_type: string | null;
  vehicle_type: string | null;
  operator_signature: string | null;
  operator_signoff_at?: string | null;
  driver_signature: string | null;
  driver_signoff_at?: string | null;
  disposer_signature?: string | null;
  disposer_name?: string | null;
  disposer_signoff_at?: string | null;
  gross_weight_kg: number | null;
  tare_weight_kg: number | null;
  net_weight_kg: number | null;
  waste_type_id: string | null;
  price_per_tonne: number | null;
  weight_charge: number | null;
  additional_items_total: number | null;
  total_price: number | null;
  status: WeighbridgeStatus;
  first_weigh_at: string | null;
  second_weigh_at: string | null;
  operator_id: string | null;
  operator_name: string | null;
  notes: string | null;
  carrier_registration: string | null;
  carrier_name: string | null;
  physical_form: string | null;
  means_of_transport: string | null;
  rate_group_id: string | null;
  min_charge: number | null;
  job_type: string | null;
  linked_job_number: string | null;
  linked_job_source: string | null;
  linked_job_date: string | null;
  is_test: boolean | null;
  producer_sic?: string | null;
  receiving_sic?: string | null;
  broker_name?: string | null;
  broker_address?: string | null;
  broker_sic?: string | null;



  created_at: string;
  updated_at: string;
}

interface WasteType {
  id: string;
  waste_type: string;
  ewc_code: string | null;
  price_per_tonne: number;
  min_charge: number | null;
  min_weight_exempt?: boolean | null;
  /** Per-waste-type minimum weight (kg); null/undefined = use the site default. */
  min_weight_kg?: number | null;
  is_active: boolean;
  display_order: number;
}

interface AdditionalItem {
  id: string;
  transaction_id: string;
  description: string;
  cost: number;
  display_order: number;
}

const STATUS_CONFIG: Record<WeighbridgeStatus, { label: string; color: string; icon: React.ElementType }> = {
  first_weigh: { label: "First Weigh", color: "bg-amber-500/15 text-amber-700 border-amber-500/40", icon: Clock },
  completed: { label: "Completed", color: "bg-emerald-500/15 text-emerald-700 border-emerald-500/40", icon: CheckCircle2 },
  voided: { label: "Voided", color: "bg-red-500/15 text-red-700 border-red-500/40", icon: XCircle },
};

const WeighOnePage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const tablet = searchParams.get("tablet") === "1";
  const setTablet = (enabled: boolean) => {
    localStorage.setItem("weighone-tablet-view", enabled ? "1" : "0");
    const next = new URLSearchParams(searchParams);
    if (enabled) next.set("tablet", "1"); else next.delete("tablet");
    setSearchParams(next);
  };
  useEffect(() => {
    if (searchParams.has("tablet")) return;
    const saved = localStorage.getItem("weighone-tablet-view");
    const installed = window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator && navigator.standalone === true);
    if (saved === "1" || (saved !== "0" && installed)) {
      const next = new URLSearchParams(searchParams);
      next.set("tablet", "1");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const previousHref = link?.getAttribute("href");
    const previousTitle = document.title;
    const apple = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    const previousApple = apple?.getAttribute("content");
    link?.setAttribute("href", "/manifest-weighone.webmanifest");
    document.title = "WasteOne WeighOne";
    apple?.setAttribute("content", "WeighOne");
    return () => {
      if (previousHref) link?.setAttribute("href", previousHref);
      document.title = previousTitle;
      if (previousApple) apple?.setAttribute("content", previousApple);
    };
  }, []);
  const queryClient = useQueryClient();
  const [fullScreen, setFullScreen] = useState(false);
  useEffect(() => {
    const handleExit = () => { if (!document.fullscreenElement) setFullScreen(false); };
    const handleKey = (event: KeyboardEvent) => { if (event.key === "Escape") setFullScreen(false); };
    document.addEventListener("fullscreenchange", handleExit);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("fullscreenchange", handleExit);
      document.removeEventListener("keydown", handleKey);
    };
  }, []);
  const toggleFullScreen = async () => {
    if (fullScreen) {
      setFullScreen(false);
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    } else {
      setFullScreen(true);
      await document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };
  const { jobs: banksmanJobs, reload: reloadBanksmanJobs } = useBanksmanJobs();
  const [newDialogOpen, setNewDialogOpen] = useState(false);
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const [secondWeighDialogOpen, setSecondWeighDialogOpen] = useState(false);
  const [completedTicket, setCompletedTicket] = useState<{ ticket: WeighbridgeTransaction; items: AdditionalItem[] } | null>(null);
  const [downloadingTicket, setDownloadingTicket] = useState(false);
  const [ticketDialogOpen, setTicketDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WeighbridgeTransaction | null>(null);
  const [deleteLinks, setDeleteLinks] = useState<TicketDeletionLinks | null>(null);
  const [deleteLinksUnknown, setDeleteLinksUnknown] = useState(false);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [tab, setTab] = useState(() => { const q = new URLSearchParams(window.location.search).get("tab"); return q === "alerts" || q === "banksman" ? q : "yard"; });
  const [showTareNow, setShowTareNow] = useState(false);
  const [showOtherContainer, setShowOtherContainer] = useState(false);
  const [wasteTypesDialogOpen, setWasteTypesDialogOpen] = useState(false);
  const [cmsDialogOpen, setCmsDialogOpen] = useState(false);
  const [ratesDialogOpen, setRatesDialogOpen] = useState(false);
  const [wtnDialogOpen, setWtnDialogOpen] = useState(false);
  const { data: wtnTemplate } = useWtnTemplate();
  const [editingTicket, setEditingTicket] = useState<WeighbridgeTransaction | null>(null);
  const logRowTimer = useRef<number | null>(null);

  const [selectedTransaction, setSelectedTransaction] = useState<WeighbridgeTransaction | null>(null);
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [skipDriver, setSkipDriver] = useState<string>("");
  const { user } = useAuth();
  const testMode = useTestModeActive();
  const [operatorSignature, setOperatorSignature] = useState<string | null>(null);
  const [driverSignature, setDriverSignature] = useState<string | null>(null);
  const [disposerSignature, setDisposerSignature] = useState<string | null>(null);
  const [disposerName, setDisposerName] = useState("");
  const [formPayment, setFormPayment] = useState<PaymentInput>(paymentFromStored(null));
  /** Waste OUT on a Clews vehicle → also raise the matching Route One job */
  const [createRouteOneJob, setCreateRouteOneJob] = useState(true);


  const emptyForm = {
    vehicle_reg: "",
    customer: "",
    site: "",
    driver_name: "",
    waste_type_id: "",
    waste_description: "",
    ewc_code: "",
    container_type: "",
    vehicle_type: "",
    gross_weight_kg: "",
    operator_name: "",
    notes: "",
    carrier_registration: "",
    carrier_name: "",
    physical_form: "Solid",
    means_of_transport: "Road",
    rate_group_id: "",
    job_type: "waste_in",
    linked_job_number: "",
    linked_job_source: "",
    linked_job_date: "",
    tare_weight_kg: "",
    producer_sic: "",
    receiving_sic: "",
    use_broker: false,
    broker_name: "",
    broker_address: "",
    broker_sic: "",
  };


  // New transaction form
  const [formData, setFormData] = useState(emptyForm);
  const [arrivingJob, setArrivingJob] = useState<ArrivingJob | null>(null);
  const isWasteOut = formData.job_type === "waste_out";
  const hasPricing = hasWeighbridgePricing(formData.job_type);
  const [containerGroupOpen, setContainerGroupOpen] = useState<string | null>(null);
  useEffect(() => {
    if (formData.vehicle_type) setContainerGroupOpen(formData.vehicle_type);
  }, [formData.vehicle_type]);
  const [outProductId, setOutProductId] = useState("");
  const { data: outgoingSites = [] } = useTippingSites();
  const { data: verifiedSites = [] } = useVerifiedTippingSites();
  const [siteDialogOpen, setSiteDialogOpen] = useState(false);
  const [siteDialogSite, setSiteDialogSite] = useState<VerifiedTippingSite | null>(null);
  /** Prefill the weigh-in from a RouteOne job so nothing is retyped. */
  const applyRouteOneJob = (job: ArrivingJob) => {
    setArrivingJob(job);
    const details = routeOneSkipDetails(job);
    const wt = findSameWasteStream(activeWasteTypes, w => ({ name: w.waste_type, ewc: w.ewc_code }), job.waste_type, job.ewc_code, { source: "route_one" });
    setFormData(p => ({
      ...p,
      job_type: job.job_type === "waste_out_skip" ? "waste_out" : "skip",
      linked_job_number: job.job_number ?? "",
      linked_job_source: "routeone",
      linked_job_date: job.scheduled_date,
      customer: job.customer_name || p.customer,
      site: job.job_type === "waste_out_skip" ? (job.site_name || p.site) : details.site,
      waste_description: details.waste_description,
      driver_name: job.driver_name || p.driver_name,
      vehicle_reg: (job.vehicle_reg || p.vehicle_reg || "").toUpperCase(),
      container_type: bookingContainerLabel(job.container_type, job.container_size) || p.container_type,
      waste_type_id: wt?.id ?? "",
      ewc_code: details.ewc_code || wt?.ewc_code || "",
      notes: job.po_number && !p.notes ? `PO ${job.po_number}` : p.notes,
      carrier_name: p.carrier_name || OWN_CARRIER_NAME,
      carrier_registration: p.carrier_registration || ownCarrierLicence,
    }));
  };
  const [classification, setClassification] = useState<WasteClassification>({});


  // Additional items for new transaction
  const [newAdditionalItems, setNewAdditionalItems] = useState<{ description: string; cost: string; qty: string }[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [vehicleSearch, setVehicleSearch] = useState("");
  // Second weigh form
  const [secondWeighKg, setSecondWeighKg] = useState("");

  // Waste types settings form
  const [newWasteType, setNewWasteType] = useState({ waste_type: "", ewc_code: "", price_per_tonne: "" });

  // Rate groups, per-group prices and additional-item templates
  const { rateGroups, ratePrices, itemTemplates, minChargeWeightKg } = useWeighbridgeRates();
  const defaultRateGroup = rateGroups.find((g) => g.is_default) ?? rateGroups[0];


  // Fetch transactions
  const { data: transactions = [], isLoading } = useQuery({
    queryKey: ["weighbridge-transactions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("weighbridge_transactions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data as WeighbridgeTransaction[];
    },
  });

  // Fetch waste types
  const { data: wasteTypes = [] } = useQuery({
    queryKey: ["weighbridge-waste-types"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("weighbridge_waste_types")
        .select("*")
        .order("display_order", { ascending: true });
      if (error) throw error;
      return data as WasteType[];
    },
  });

  // Fetch Midweigh customers
  const { data: midweighCustomers = [] } = useQuery({
    queryKey: ["weighbridge-customers"],
    queryFn: () =>
      fetchAllRows<{ id: string; customer_name: string }>(
        "weighbridge_customers",
        "id, customer_name",
        "customer_name",
        (q) => q.eq("is_active", true),
      ),
  });

  // Our own waste carriers licence (used for Clews vehicles on Skip jobs)
  const { data: ownCarrierLicence = "" } = useQuery({
    queryKey: ["weighone-own-carrier-licence"],
    queryFn: async () => {
      const { data } = await supabase
        .from("company_profile")
        .select("waste_carriers_licence_number")
        .limit(1)
        .maybeSingle();
      return data?.waste_carriers_licence_number ?? "";
    },
  });

  // Our registered SIC code (company_profile) for the Clews side of each ticket
  const { data: ownSic = "" } = useQuery({
    queryKey: ["weighone-own-sic"],
    queryFn: async () => {
      const { data } = await supabase.from("company_profile").select("sic_code").limit(1).maybeSingle();
      return data?.sic_code ?? "";
    },
  });
  // Brokers: Duty of Care broker sites + suppliers flagged as waste brokers in Customer Setup
  const { data: supplierBrokers = [] } = useQuery({
    queryKey: ["weighone-supplier-brokers"],
    queryFn: async () => {
      const { data } = await supabase
        .from("customers")
        .select("id, customer_name, sic_code, customer_finance_details(billing_address_line1, billing_address_line2, billing_city, billing_postcode)")
        .eq("is_waste_broker", true)
        .order("customer_name");
      return (data ?? []).map((c: any) => {
        const f = Array.isArray(c.customer_finance_details) ? c.customer_finance_details[0] : c.customer_finance_details;
        return {
          id: `cust-${c.id}`,
          name: c.customer_name as string,
          address: f ? [f.billing_address_line1, f.billing_address_line2, f.billing_city, f.billing_postcode].filter(Boolean).join(", ") : "",
          sic: (c.sic_code as string | null) ?? "",
        };
      });
    },
  });
  const brokerSites = useMemo(() => {
    const list = verifiedSites.filter((v) => v.site_class === "broker").map((b) => ({
      id: b.id,
      name: b.operator_name || b.site_name,
      address: [b.address, b.postcode && !(b.address ?? "").includes(b.postcode) ? b.postcode : ""].filter(Boolean).join(", "),
      sic: b.sic_code || "",
    }));
    const seen = new Set(list.map((b) => b.name.trim().toLowerCase()));
    for (const b of supplierBrokers) if (!seen.has(b.name.trim().toLowerCase())) list.push(b);
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [verifiedSites, supplierBrokers]);
  const findVerifiedSite = (name: string) => verifiedSites.find((v) => v.site_name.trim().toLowerCase() === (name || "").trim().toLowerCase());

  // Registered company name — Waste Out always leaves from our own site
  const { data: ownCompanyName = "Clews Recycling" } = useQuery({
    queryKey: ["weighone-own-company-name"],
    queryFn: async () => {
      const { data } = await supabase.from("company_profile").select("company_name").limit(1).maybeSingle();
      return data?.company_name || "Clews Recycling";
    },
  });

  // Waste Out products managed in Duty of Care → Waste Types
  const { data: wasteOutProducts = [] } = useQuery({
    queryKey: ["waste_products", "active"],
    queryFn: async () => {
      const { data, error } = await supabase.from("waste_products").select("id, recorded_name, display_name, ewc_code, status").neq("status", "retired").order("ewc_code").order("display_name");
      if (error) throw error;
      return (data ?? []) as WasteOutProductOption[];
    },
  });

  // Hauliers saved in Duty of Care (Haulage class) with their carrier registrations
  const haulierKey = formData.carrier_name.trim();
  const { data: haulierDrivers = [] } = useQuery({
    queryKey: ["weighone-haulier-drivers", haulierKey.toLowerCase()],
    enabled: haulierKey.length > 1,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("weighbridge_transactions")
        .select("driver_name").ilike("carrier_name", haulierKey)
        .not("driver_name", "is", null).order("created_at", { ascending: false }).limit(500);
      if (error) throw error;
      const seen = new Map<string, string>();
      for (const r of data ?? []) {
        const n = String(r.driver_name ?? "").trim();
        if (n && !seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n);
      }
      return [...seen.values()].sort((a, b) => a.localeCompare(b));
    },
  });

  // Saved driver lists from WeighOne Settings (vehicles by reg, customers by name)
  const regKey = formData.vehicle_reg.replace(/\s+/g, "").toUpperCase();
  const customerKey = formData.customer.trim().toLowerCase();
  const { data: savedDrivers = [] } = useQuery({
    queryKey: ["weighone-saved-drivers", regKey, customerKey],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const names = new Map<string, string>();
      const add = (list: unknown) => {
        for (const n of Array.isArray(list) ? list : []) {
          const s = String(n).trim();
          if (s && !names.has(s.toLowerCase())) names.set(s.toLowerCase(), s);
        }
      };
      if (regKey.length > 3) {
        const { data } = await supabase.from("weighbridge_vehicles").select("drivers")
          .or(`registration.ilike.%${regKey}%`).limit(5);
        for (const r of data ?? []) add((r as { drivers?: string[] }).drivers);
      }
      if (names.size === 0 && customerKey.length > 1) {
        const { data } = await supabase.from("weighbridge_customers").select("drivers")
          .ilike("customer_name", customerKey).limit(5);
        for (const r of data ?? []) add((r as { drivers?: string[] }).drivers);
      }
      return [...names.values()].sort((a, b) => a.localeCompare(b));
    },
  });

  // Licence expiry check for the entered carrier registration (from Customer Setup › Duty Of Care)
  const regNo = formData.carrier_registration.trim().toUpperCase();
  const { data: licenceRows = [] } = useQuery({
    queryKey: ["weighone-licence-expiry", regNo],
    enabled: regNo.length > 3,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase.from("customers")
        .select("waste_carrier_licence_expiry").ilike("waste_carrier_licence", regNo).limit(5);
      return data ?? [];
    },
  });
  const licenceFlag = (() => {
    if (regNo.length <= 3 || regNo === (ownCarrierLicence || "").toUpperCase()) return null;
    const dates = licenceRows.map(r => r.waste_carrier_licence_expiry).filter(Boolean) as string[];
    if (!dates.length) return { bad: true, text: "⚠ No licence expiry date on record — check before accepting" };
    const latest = dates.sort().at(-1)!;
    const today = new Date().toISOString().slice(0, 10);
    if (latest < today) return { bad: true, text: `⚠ Licence expired on ${latest.split("-").reverse().join("/")}` };
    return { bad: false, text: `Licence valid until ${latest.split("-").reverse().join("/")}` };
  })();

  // Saved drivers first, then names seen on past tickets for this haulier
  const driverSuggestions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const d of [...savedDrivers, ...haulierDrivers]) {
      if (!seen.has(d.toLowerCase())) seen.set(d.toLowerCase(), d);
    }
    return [...seen.values()];
  }, [savedDrivers, haulierDrivers]);

  const { data: knownHauliers = [] } = useQuery({
    queryKey: ["weighone-known-hauliers"],
    queryFn: async () => {
      const { data } = await supabase.from("verified_tipping_sites").select("site_name, operator_name, registration_number, site_class").eq("site_class", "haulage");
      const rows = (data ?? []) as { site_name: string | null; operator_name: string | null; registration_number: string | null }[];
      const list = rows.map(r => ({ name: (r.operator_name || r.site_name || "").trim(), registration: r.registration_number || "" })).filter(h => h.name);
      // Suppliers flagged as hauliers in Customer Setup
      const { data: supplierHauliers } = await supabase.from("customers").select("customer_name, waste_carrier_licence").eq("is_haulier", true);
      for (const s of (supplierHauliers ?? []) as { customer_name: string | null; waste_carrier_licence: string | null }[]) {
        const name = (s.customer_name || "").trim();
        if (name && !list.some(h => h.name.toLowerCase() === name.toLowerCase())) {
          list.push({ name, registration: s.waste_carrier_licence || "" });
        }
      }
      list.sort((a, b) => a.name.localeCompare(b.name));
      return [{ name: OWN_CARRIER_NAME, registration: "" }, ...list];
    },
  });

  // Today's Skiptrak jobs (our own vehicles) for linking Skip tickets
  const todayIso = new Date().toISOString().slice(0, 10);
  const { data: skiptrakJobs = [] } = useQuery({
    queryKey: ["weighone-skiptrak-jobs", todayIso],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("data_hub_jobs")
        .select("job_number, job_date, customer, site, postcode, driver, vehicle_registration, container_type, waste_description, ewc, movement_type")
        .eq("source", "skiptrak")
        .eq("job_date", todayIso)
        .order("job_number", { ascending: true });
      if (error) throw error;
      return (data ?? []) as {
        job_number: string; job_date: string; customer: string | null; site: string | null;
        driver: string | null; vehicle_registration: string | null; container_type: string | null;
        waste_description: string | null; ewc: string | null; postcode: string | null; movement_type: string | null;
      }[];
    },
  });

  const skipDrivers = Array.from(
    new Set(skiptrakJobs.map((j) => (j.driver || "").trim()).filter(Boolean)),
  ).sort();

  const driverJobs = skiptrakJobs.filter(
    (j) => !skipDriver || (j.driver || "").trim() === skipDriver,
  );

  /** Prefill the weigh-in form from a Skiptrak job */
  const applySkiptrakJob = (jobNumber: string) => {
    const job = skiptrakJobs.find((j) => j.job_number === jobNumber);
    if (!job) return;
    const waste = importedSkipWaste(job);
    const wt = findSameWasteStream(activeWasteTypes, w => ({ name: w.waste_type, ewc: w.ewc_code }), waste.waste_description, waste.ewc_code, { source: "skiptrak" });
    setFormData((p) => ({
      ...p,
      ...waste,
      waste_type_id: wt?.id ?? "",
      linked_job_number: job.job_number,
      linked_job_source: "skiptrak",
      linked_job_date: job.job_date,
      customer: job.customer || p.customer,
      site: [job.site, job.postcode && !(job.site ?? "").includes(job.postcode) ? job.postcode : ""].filter(Boolean).join(", ") || p.site,
      driver_name: job.driver || p.driver_name,
      vehicle_reg: (job.vehicle_registration || p.vehicle_reg || "").toUpperCase(),
      container_type: job.container_type || p.container_type,
      carrier_name: p.carrier_name || OWN_CARRIER_NAME,
      carrier_registration: p.carrier_registration || ownCarrierLicence,
    }));
  };

  // Fetch Midweigh vehicles

  const { data: midweighVehicles = [] } = useQuery({
    queryKey: ["weighbridge-vehicles"],
    queryFn: () =>
      fetchAllRows<{ id: string; vehicle_reg: string }>(
        "weighbridge_vehicles",
        "id, vehicle_reg",
        "vehicle_reg",
        (q) => q.eq("is_active", true),
      ),
  });

  /** Our own Route One fleet — used to spot Clews vehicles on Waste OUT loads */
  const { data: ownFleetRegs = [] } = useQuery({
    queryKey: ["weighone-own-fleet"],
    queryFn: async () => {
      const { data, error } = await supabase.from("route_one_vehicles").select("registration");
      if (error) throw error;
      return ((data as { registration: string | null }[]) ?? [])
        .map((v) => (v.registration ?? "").replace(/\s+/g, "").toUpperCase())
        .filter(Boolean);
    },
  });

  const isOwnVehicle = (reg: string, carrier: string) =>
    ownFleetRegs.includes((reg || "").replace(/\s+/g, "").toUpperCase()) ||
    (carrier || "").toLowerCase().includes("clews");

  // Logged-in user — always the operator on the ticket
  const { data: myProfile } = useQuery({
    queryKey: ["weighone-my-profile", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, email, signature_image")
        .eq("id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data as { id: string; full_name: string | null; email: string; signature_image: string | null } | null;
    },
  });

  const operatorName = myProfile?.full_name || myProfile?.email || user?.email || "";

  // Vehicle / container types seen in the Midweigh Data Hub
  const { data: midweighTypes = [] } = useQuery({
    queryKey: ["midweigh-container-types"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_midweigh_container_types");
      if (error) throw error;
      return (data ?? []) as { container_type: string; vehicle_type: string }[];
    },
    staleTime: 1000 * 60 * 60,
  });

  // Last Midweigh upload (Data Uploads log) for the header sync label
  const { data: lastMidweighUploadAt } = useQuery({
    queryKey: ["weighone-last-midweigh-upload"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("data_upload_log")
        .select("uploaded_at")
        .eq("source", "midweigh")
        .order("uploaded_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data as { uploaded_at: string } | null)?.uploaded_at ?? null;
    },
    staleTime: 1000 * 60 * 5,
  });

  const containerTypeOptions = Array.from(
    new Set(CONTAINER_GROUPS.flatMap(g => g.sizes.map(s => `${g.label} · ${s.label}`))),
  ).sort((a, b) => a.localeCompare(b));

  const vehicleTypeOptions = Array.from(
    new Set(midweighTypes.map((t) => t.vehicle_type).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));

  /** Suggest the vehicle type that goes with a container type from Midweigh */
  const vehicleTypeForContainer = (container: string) =>
    CONTAINER_GROUPS.find(g => container.startsWith(`${g.label} · `))?.value ?? midweighTypes.find((t) => t.container_type === container)?.vehicle_type ?? "";

  // Fetch additional items for selected transaction
  const { data: selectedAdditionalItems = [] } = useQuery({
    queryKey: ["weighbridge-additional-items", selectedTransaction?.id],
    queryFn: async () => {
      if (!selectedTransaction) return [];
      const { data, error } = await supabase
        .from("weighbridge_additional_items")
        .select("*")
        .eq("transaction_id", selectedTransaction.id)
        .order("display_order", { ascending: true });
      if (error) throw error;
      return data as AdditionalItem[];
    },
    enabled: !!selectedTransaction,
  });

  // Realtime subscription
  useEffect(() => {
    const channel = supabase
      .channel("weighbridge-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "weighbridge_transactions" }, () => {
        queryClient.invalidateQueries({ queryKey: ["weighbridge-transactions"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  // Generate ticket number
  const generateTicket = async (): Promise<string> => {
    const { data, error } = await supabase.rpc("generate_ticket_number");
    if (error) throw error;
    return data as string;
  };

  // Get selected waste type info
  const activeWasteTypes = wasteTypes.filter(wt => wt.is_active);
  const selectedWasteType = activeWasteTypes.find(wt => wt.id === formData.waste_type_id);

  const effectiveRateGroupId = (groupId: string) => groupId || defaultRateGroup?.id || null;

  /** Effective price + min charge for a waste type under the chosen rate group */
  const rateFor = (wasteTypeId: string, rateGroupId: string) => {
    const wt = wasteTypes.find((w) => w.id === wasteTypeId);
    const r = resolveRate(
      wt ? { price_per_tonne: wt.price_per_tonne, min_charge: wt.min_charge } : undefined,
      ratePrices,
      wasteTypeId,
      effectiveRateGroupId(rateGroupId),
    );
    // Free-of-charge types are legitimately £0; anything else unpriced shows a warning instead of £0.00.
    const foc = /\bfoc\b/i.test(wt?.waste_type ?? "");
    if (!(r.isSet || foc)) return null;
    const exempt = !!wt?.min_weight_exempt;
    return {
      price_per_tonne: r.price_per_tonne,
      min_charge: minimumChargeFor({ pricePerTonne: r.price_per_tonne, exempt, ownMinCharge: r.min_charge, minWeightKg: minChargeWeightKg, typeMinWeightKg: wt?.min_weight_kg }),
      min_weight_exempt: exempt,
      /** The weight this type is actually charged at: its own value, else the site default. */
      min_weight_kg: effectiveMinWeightKg(wt?.min_weight_kg, minChargeWeightKg),
    };
  };

  /** Waste types that have a price in the chosen rate group, so the picker keeps priced duplicates. */
  const pricedWasteTypeIds = useMemo(() => {
    const groupId = effectiveRateGroupId(formData.rate_group_id);
    return new Set(ratePrices.filter((p) => p.rate_group_id === groupId).map((p) => p.waste_type_id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratePrices, formData.rate_group_id, defaultRateGroup?.id]);

  const chargeFor = weightChargeFor;

  const selectedRate = hasPricing && formData.waste_type_id
    ? rateFor(formData.waste_type_id, formData.rate_group_id)
    : null;

  /** Net weight preview when an optional second (tare) weight is entered on the new weigh-in */
  const netPreviewKg = (() => {
    const g = parseFloat(formData.gross_weight_kg);
    const t = parseFloat(formData.tare_weight_kg);
    return isNaN(g) || isNaN(t) ? null : Math.abs(g - t);
  })();


  /** Auto-recognise customer/carrier details from the Data Hub + saved customer record */
  const applyCustomerDefaults = async (customerName: string) => {
    if (!customerName) return;
    const { data } = await supabase
      .from("weighbridge_customers")
      .select("rate_group_id, carrier_name, carrier_registration")
      .ilike("customer_name", customerName)
      .maybeSingle();
    const { data: doc } = await supabase
      .from("customers")
      .select("waste_carrier_licence, sic_code")
      .ilike("customer_name", customerName)
      .limit(1)
      .maybeSingle();
    if (!data && !doc) return;
    setFormData((p) => ({
      ...p,
      rate_group_id: data?.rate_group_id ?? p.rate_group_id,
      carrier_name: data?.carrier_name || p.carrier_name,
      carrier_registration: data?.carrier_registration || doc?.waste_carrier_licence || p.carrier_registration,
      producer_sic: doc?.sic_code || p.producer_sic,
    }));
  };

  /** Look up the most recent Data Hub job for a vehicle to pre-fill customer/driver/carrier */
  const autoRecogniseVehicle = async (reg: string) => {
    const clean = reg.trim().toUpperCase();
    if (clean.length < 4) return;

    const { data: hub } = await supabase
      .from("data_hub_jobs")
      .select("customer, site, driver, raw")
      .eq("source", "midweigh")
      .ilike("vehicle_registration", clean)
      .order("job_date", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data: lastTx } = await supabase
      .from("weighbridge_transactions")
      .select("customer, driver_name, carrier_name, carrier_registration, rate_group_id")
      .eq("vehicle_reg", clean)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // Recognise the truck (e.g. FG61SYV → Artic walking floor) from its previous tickets
    const [{ data: hubTypes }, { data: txTypes }] = await Promise.all([
      supabase.from("data_hub_jobs").select("container_type").eq("source", "midweigh").ilike("vehicle_registration", clean).order("job_date", { ascending: false }).limit(200),
      supabase.from("weighbridge_transactions").select("container_type").eq("vehicle_reg", clean).order("created_at", { ascending: false }).limit(50),
    ]);
    const truck = recogniseContainer([...(txTypes ?? []), ...(hubTypes ?? [])].map(r => r.container_type));
    if (truck) setFormData(p => p.container_type ? p : { ...p, container_type: truck.container, vehicle_type: truck.vehicle });

    const customer = lastTx?.customer || hub?.customer || "";
    if (!customer && !lastTx) return;
    const out = formData.job_type === "waste_out";

    setFormData((p) => ({
      ...p,
      customer: out ? p.customer : (p.customer || customer || ""),
      site: out ? p.site : (p.site || hub?.site || ""),
      driver_name: p.driver_name || lastTx?.driver_name || hub?.driver || "",
      carrier_name: p.carrier_name || lastTx?.carrier_name || (out ? "" : customer) || "",
      carrier_registration: p.carrier_registration || lastTx?.carrier_registration || "",
      rate_group_id: out ? p.rate_group_id : (p.rate_group_id || lastTx?.rate_group_id || ""),
    }));

    if (customer && !out) applyCustomerDefaults(customer);
  };

  /** Haulier → carrier registration from Duty of Care hauliers, past tickets, or our own licence */
  const applyHaulier = async (name: string) => {
    const n = name.trim();
    if (!n) return;
    const known = knownHauliers.find(h => h.name.toLowerCase() === n.toLowerCase());
    let reg = known?.registration || (/clews/i.test(n) ? ownCarrierLicence : "");
    if (!reg) {
      const { data } = await supabase.from("weighbridge_transactions").select("carrier_registration").ilike("carrier_name", n).not("carrier_registration", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
      reg = data?.carrier_registration ?? "";
    }
    if (reg) setFormData(p => ({ ...p, carrier_registration: reg }));
  };


  // Create first weigh
  const createMutation = useMutation({
    mutationFn: async (_opts?: { keepOpen?: boolean }): Promise<string | null> => {
      const editing = editingTicket;
      const ticket = editing ? editing.ticket_number ?? "" : await generateTicket();
      const grossKg = parseFloat(formData.gross_weight_kg);
      const outProduct = isWasteOut ? wasteOutProducts.find(x => x.id === outProductId) : undefined;
      const wasteType = isWasteOut
        ? (outProduct ? { waste_type: outProduct.display_name, ewc_code: formData.ewc_code || outProduct.ewc_code } : undefined)
        : activeWasteTypes.find(wt => wt.id === formData.waste_type_id);

      const tableRate = hasPricing && formData.waste_type_id ? rateFor(formData.waste_type_id, formData.rate_group_id) : null;
      // A RouteOne job's booked £/t wins over the weighbridge rate table. Waste Out carries no rates.
      const rate = !hasPricing ? null : arrivingJob?.charge_per_tonne != null
        ? {
            price_per_tonne: Number(arrivingJob.charge_per_tonne),
            // The booked £/t also sets the minimum, unless this waste keeps its own £ minimum (soil/hardcore).
            min_charge: minimumChargeFor({
              pricePerTonne: Number(arrivingJob.charge_per_tonne),
              exempt: !!tableRate?.min_weight_exempt,
              ownMinCharge: tableRate?.min_charge ?? 0,
              minWeightKg: minChargeWeightKg,
              typeMinWeightKg: tableRate?.min_weight_kg,
            }),
          }
        : tableRate;

      // Optional second (tare) weight captured at the same time
      const tareRaw = (formData.tare_weight_kg ?? "").trim();
      const tareKg = tareRaw === "" ? NaN : parseFloat(tareRaw);
      const hasTare = !isNaN(tareKg) && !isNaN(grossKg);
      if (hasTare && (grossKg <= 0 || tareKg <= 0)) throw new Error("Both weights must be above zero");
      const netKg = hasTare ? Math.abs(grossKg - tareKg) : null;
      const itemsTotal = newAdditionalItems
        .filter((i) => i.description && i.cost)
        .reduce((sum, i) => sum + (parseFloat(i.cost) || 0) * Math.max(1, parseInt(i.qty || "1", 10) || 1), 0);
      const weightCharge = hasPricing && hasTare
        ? chargeFor(netKg as number, rate?.price_per_tonne ?? 0, rate?.min_charge ?? 0)
        : null;

      if (hasPricing) {
        const payProblem = paymentProblem(formPayment);
        if (payProblem) throw new Error(payProblem);
      }

      const nextStatus: WeighbridgeStatus = editing?.status === "voided"
        ? "voided"
        : (hasTare ? "completed" : "first_weigh");

      const payload = {
        vehicle_reg: formData.vehicle_reg.toUpperCase(),
        customer: isWasteOut ? (ownCompanyName || null) : (formData.customer || null),
        site: formData.site || null,
        driver_name: formData.driver_name || null,
        waste_description: (!isWasteOut && formData.waste_description) || wasteType?.waste_type || null,
        ewc_code: formData.ewc_code || wasteType?.ewc_code || null,
        waste_classification: classification,
        container_type: formData.container_type || null,
        vehicle_type: formData.vehicle_type || null,
        operator_signature: operatorSignature,
        operator_signoff_at: signoffAt(operatorSignature, { image: editing?.operator_signature, at: editing?.operator_signoff_at }),
        driver_signature: driverSignature,
        driver_signoff_at: signoffAt(driverSignature, { image: editing?.driver_signature, at: editing?.driver_signoff_at }),
        disposer_signature: isWasteOut ? disposerSignature : null,
        disposer_name: isWasteOut ? disposerName.trim() || null : null,
        disposer_signoff_at: isWasteOut && disposerSignature ? editing?.disposer_signoff_at ?? new Date().toISOString() : null,
        gross_weight_kg: isNaN(grossKg) ? null : grossKg,
        waste_type_id: isWasteOut ? null : (formData.waste_type_id || null),
        price_per_tonne: rate?.price_per_tonne ?? null,
        min_charge: rate?.min_charge ?? null,
        rate_group_id: hasPricing ? effectiveRateGroupId(formData.rate_group_id) : null,
        operator_name: operatorName || formData.operator_name || null,
        notes: formData.notes || null,
        carrier_registration: formData.carrier_registration || null,
        carrier_name: formData.carrier_name || null,
        physical_form: formData.physical_form || null,
        means_of_transport: formData.means_of_transport || "Road",
        job_type: formData.job_type || null,
        linked_job_number: formData.linked_job_number || null,
        linked_job_source: formData.linked_job_number ? (formData.linked_job_source || "skiptrak") : null,
        linked_job_date: formData.linked_job_date || null,
        tare_weight_kg: hasTare ? tareKg : null,
        producer_sic: (formData.producer_sic || (isWasteOut ? ownSic : "")).trim() || null,
        receiving_sic: (formData.receiving_sic || (isWasteOut ? findVerifiedSite(formData.site)?.sic_code ?? "" : ownSic)).trim() || null,
        broker_name: formData.use_broker ? (formData.broker_name.trim() || null) : null,
        broker_address: formData.use_broker ? (formData.broker_address.trim() || null) : null,
        broker_sic: formData.use_broker ? (formData.broker_sic.trim() || null) : null,
        net_weight_kg: netKg,
        weight_charge: weightCharge,
        total_price: hasPricing && hasTare ? (weightCharge ?? 0) + itemsTotal : null,
        second_weigh_at: hasTare ? editing?.second_weigh_at ?? new Date().toISOString() : null,
        status: nextStatus,
        ...(hasPricing ? paymentPatch(formPayment, editing as any) : {}),
      };

      let txData: { id: string } | null = null;
      if (editing) {
        const { error } = await supabase.from("weighbridge_transactions").update(payload).eq("id", editing.id);
        if (error) throw error;
        await supabase.from("weighbridge_additional_items").delete().eq("transaction_id", editing.id);
        txData = { id: editing.id };
      } else {
        const { data, error } = await supabase.from("weighbridge_transactions")
          .insert({ ...payload, ticket_number: ticket, operator_id: user?.id ?? null, is_test: testMode })
          .select("id").single();
        if (error) throw error;
        txData = data;
      }

      // Insert additional items (quantity aware)
      const validItems = newAdditionalItems.filter(item => item.description && item.cost);
      if (txData && (validItems.length > 0 || editing)) {
        if (validItems.length > 0) {
          const { error: itemsError } = await supabase.from("weighbridge_additional_items").insert(
            validItems.map((item, idx) => {
              const qty = Math.max(1, parseInt(item.qty || "1", 10) || 1);
              return {
                transaction_id: txData.id,
                description: qty > 1 ? `${qty} × ${item.description}` : item.description,
                cost: (parseFloat(item.cost) || 0) * qty,
                display_order: idx,
              };
            })
          );
          if (itemsError) throw itemsError;
        }

        // Keep the chargeable-items total in step with what is on the form
        const additionalTotal = validItems.reduce(
          (sum, i) => sum + (parseFloat(i.cost) || 0) * Math.max(1, parseInt(i.qty || "1", 10) || 1),
          0,
        );
        await supabase.from("weighbridge_transactions")
          .update({ additional_items_total: additionalTotal })
          .eq("id", txData.id);
      }

      // Link the ticket to its RouteOne job (a job can have several tickets)
      if (txData && arrivingJob) {
        const { error: linkErr } = await supabase.from("route_one_job_weighings").insert({ job_id: arrivingJob.id, weighbridge_transaction_id: txData.id });
        if (linkErr) toast.error("Ticket saved but not linked to the RouteOne job: " + linkErr.message);
        else if (hasTare) await supabase.from("route_one_jobs").update({ weighed_at: new Date().toISOString() }).eq("id", arrivingJob.id);
      }

      if (stagedAttachments.length > 0 && txData) {
        try {
          await uploadWeighbridgeAttachments(txData.id, stagedAttachments, operatorName || formData.operator_name || null);
        } catch (e) {
          toast.error("Transaction saved but attachments failed: " + (e as Error).message);
        }
      }

      /* Waste OUT on one of our own vehicles → raise the matching Route One job */
      if (
        txData &&
        !editing &&
        formData.job_type === "waste_out" &&
        createRouteOneJob &&
        !arrivingJob &&
        isOwnVehicle(formData.vehicle_reg, formData.carrier_name)
      ) {
        const { error: roError } = await supabase.from("route_one_jobs").insert({
          is_test: testMode,
          customer_name: formData.customer || OWN_CARRIER_NAME,
          site_name: formData.site || null,
          job_type: "waste_out_skip",
          is_live: true,
          status: hasTare ? "completed" : "unassigned",
          scheduled_date: new Date().toISOString().slice(0, 10),
          completed_at: hasTare ? new Date().toISOString() : null,
          container_type: formData.container_type || null,
          waste_type: wasteType?.waste_type || null,
          ewc_code: wasteType?.ewc_code || formData.ewc_code || null,
          waste_classification: classification,
          vehicle_reg: formData.vehicle_reg.toUpperCase() || null,
          carrier_name: formData.carrier_name || OWN_CARRIER_NAME,
          weighbridge_transaction_id: txData.id,
          weighbridge_ticket_number: ticket,
          ...wasteOutProducerSignature({ operator_signature: operatorSignature, operator_name: payload.operator_name, operator_signoff_at: payload.operator_signoff_at, first_weigh_at: new Date().toISOString() }),
          driver_signature: driverSignature,
          driver_signoff_name: formData.driver_name || null,
          disposer_signature: payload.disposer_signature,
          disposer_name: payload.disposer_name,
          disposer_signoff_at: payload.disposer_signoff_at,
          outbound_weight_t: netKg != null ? Math.round((netKg / 1000) * 100) / 100 : null,
          destination_name: formData.site || null,
          disposal_site: formData.site || null,
          notes: `Auto-created from WeighOne ticket ${ticket}`,
          created_by: user?.id ?? null,
        });
        if (roError) {
          toast.error("Ticket saved but Route One job failed: " + roError.message);
        } else {
          toast.success("Route One waste-out job created");
        }
      }
      return txData?.id ?? null;
    },

    onSuccess: async (savedId, opts) => {
      toast.success(editingTicket
        ? "Ticket saved"
        : formData.tare_weight_kg.trim() ? "Transaction completed (both weights recorded)" : "First weigh recorded");
      queryClient.invalidateQueries({ queryKey: ["weighbridge-additional-items"] });
      queryClient.invalidateQueries({ queryKey: ["weighbridge-transactions"] });
      if (opts?.keepOpen && savedId) {
        // Stay on the form as the saved ticket so it can be printed, downloaded or duplicated.
        const { data } = await supabase.from("weighbridge_transactions").select("*").eq("id", savedId).single();
        if (data) { setEditingTicket(data as WeighbridgeTransaction); setStagedAttachments([]); return; }
      }
      setNewDialogOpen(false);
      resetForm();
    },
    onError: (e) => toast.error("Failed: " + e.message),
  });

  // Complete second weigh
  const secondWeighMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTransaction) throw new Error("No transaction selected");
      const tareKg = parseFloat(secondWeighKg);
      if (isNaN(tareKg)) throw new Error("Invalid tare weight");
      const grossKg = selectedTransaction.gross_weight_kg ?? 0;
      if (grossKg <= 0) throw new Error("This ticket has no first weight — edit the ticket to add it");
      if (tareKg <= 0) throw new Error("Enter a weight above zero");
      const netKg = Math.abs(grossKg - tareKg);
      const ppt = selectedTransaction.price_per_tonne ?? 0;
      const weightCharge = hasWeighbridgePricing(selectedTransaction.job_type) ? chargeFor(netKg, ppt, selectedTransaction.min_charge ?? 0) : null;
      const additionalTotal = selectedTransaction.additional_items_total ?? 0;
      const totalPrice = weightCharge === null ? null : weightCharge + additionalTotal;

      const { data: completedRow, error } = await supabase
        .from("weighbridge_transactions")
        .update({
          tare_weight_kg: tareKg,
          net_weight_kg: netKg,
          weight_charge: weightCharge,
          total_price: totalPrice,
          status: "completed" as WeighbridgeStatus,
          second_weigh_at: new Date().toISOString(),
        })
        .eq("id", selectedTransaction.id)
        .select("*")
        .single();
      if (error) throw error;

      // Keep any auto-created Route One waste-out job in step with the final weight
      await supabase
        .from("route_one_jobs")
        .update({
          outbound_weight_t: Math.round((netKg / 1000) * 100) / 100,
          status: "completed",
          completed_at: new Date().toISOString(),
        })
        .eq("weighbridge_transaction_id", selectedTransaction.id)
        .eq("job_type", "waste_out_skip");

      // Linked RouteOne collection: mark as weighed (never overwrite the driver's completion)
      const { data: links } = await supabase.from("route_one_job_weighings").select("job_id").eq("weighbridge_transaction_id", selectedTransaction.id);
      const jobIds = (links ?? []).map(l => l.job_id);
      if (jobIds.length) await supabase.from("route_one_jobs").update({ weighed_at: new Date().toISOString() }).in("id", jobIds);
      return completedRow as WeighbridgeTransaction;
    },
    onSuccess: (row) => {
      toast.success("Transaction completed");
      setCompletedTicket({ ticket: row, items: selectedAdditionalItems });
      setSecondWeighDialogOpen(false);
      setSecondWeighKg("");
      setSelectedTransaction(null);
    },
    onError: (e) => toast.error("Failed: " + e.message),
  });

  // Void transaction
  const voidMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("weighbridge_transactions")
        .update({ status: "voided" as WeighbridgeStatus })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => toast.success("Transaction voided"),
    onError: (e) => toast.error("Failed: " + e.message),
  });

  // Ask for a double check before deleting a ticket: show what it is and what it is linked to
  const openDeleteTicket = async (t: WeighbridgeTransaction) => {
    setDeleteTarget(t);
    setDeleteConfirmed(false);
    setDeleteLinks(null);
    setDeleteLinksUnknown(false);
    try {
      const [routeJob, banksmanJob, invoice, invoiceLines] = await Promise.all([
        supabase.from("route_one_jobs").select("job_number, job_type").eq("weighbridge_transaction_id", t.id).maybeSingle(),
        supabase.from("banksman_jobs").select("job_number").eq("weighbridge_transaction_id", t.id).maybeSingle(),
        supabase.from("invoices").select("invoice_number").eq("source_transaction_id", t.id),
        supabase.from("invoice_line_items").select("invoices(invoice_number)").eq("source_transaction_id", t.id),
      ]);
      if (routeJob.error || banksmanJob.error || invoice.error || invoiceLines.error) throw new Error("linked records could not be read");
      const invoiceNumbers = Array.from(new Set([
        ...(invoice.data ?? []).map((r: any) => r.invoice_number),
        ...(invoiceLines.data ?? []).map((r: any) => r.invoices?.invoice_number),
      ].filter(Boolean) as string[]));
      setDeleteLinks({
        routeOneJobNumber: (routeJob.data as any)?.job_number ?? null,
        routeOneJobFromTicket: t.job_type === "waste_out" && (routeJob.data as any)?.job_type === "waste_out_skip",
        banksmanJobNumber: (banksmanJob.data as any)?.job_number ?? null,
        invoiceNumbers,
      });
    } catch {
      setDeleteLinks({});
      setDeleteLinksUnknown(true);
    }
  };

  const closeDeleteTicket = () => {
    setDeleteTarget(null);
    setDeleteLinks(null);
    setDeleteConfirmed(false);
    setDeleteLinksUnknown(false);
  };

  const deletePlan = deleteTarget ? planTicketDeletion(deleteLinks ?? {}) : null;

  // Delete a ticket, detaching any Route One job / Banksman report first so neither keeps a dead link
  const deleteTicketMutation = useMutation({
    mutationFn: async ({ id, links }: { id: string; links: TicketDeletionLinks }) => {
      const unlink = ticketDeletionUnlinks(links);
      if (unlink.deleteRouteOneJob) {
        const { error } = await supabase.from("route_one_jobs").delete().eq("weighbridge_transaction_id", id).eq("job_type", "waste_out_skip");
        if (error) throw error;
      } else if (unlink.routeOneJob) {
        const { error } = await supabase
          .from("route_one_jobs")
          .update({ weighbridge_transaction_id: null, weighbridge_ticket_number: null })
          .eq("weighbridge_transaction_id", id);
        if (error) throw error;
      }
      if (unlink.banksmanJob) {
        const { error } = await supabase
          .from("banksman_jobs")
          .update({ weighbridge_transaction_id: null })
          .eq("weighbridge_transaction_id", id);
        if (error) throw error;
      }
      await supabase.from("weighbridge_additional_items").delete().eq("transaction_id", id);
      const { error } = await supabase.from("weighbridge_transactions").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`Ticket ${deleteTarget?.ticket_number} deleted`);
      closeDeleteTicket();
      queryClient.invalidateQueries({ queryKey: ["weighbridge-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["weighone-combined-tickets"] });
      queryClient.invalidateQueries({ queryKey: ["route-one-jobs"] });
      reloadBanksmanJobs();
    },
    onError: (e) => toast.error("Failed: " + e.message),
  });

  /** Chargeable items are stored with the quantity folded into the label ("3 × Skip hire") */
  const splitStoredItem = (description: string, cost: number | string | null) => {
    const m = /^(\d+)\s+×\s+(.*)$/.exec(description);
    const qty = m ? Math.max(1, parseInt(m[1], 10)) : 1;
    return { description: m ? m[2] : description, cost: String((Number(cost) || 0) / qty), qty: String(qty) };
  };

  /** Open the full ticket form with an existing ticket's details */
  const openEdit = async (t: WeighbridgeTransaction) => {
    resetForm();
    const isOut = (t.job_type ?? "") === "waste_out";
    const product = isOut
      ? wasteOutProducts.find(p => (p.display_name || "").toLowerCase() === (t.waste_description || "").toLowerCase())
        ?? wasteOutProducts.find(p => (p.ewc_code || "") === (t.ewc_code || ""))
      : undefined;
    setFormData({
      vehicle_reg: t.vehicle_reg ?? "",
      customer: t.customer ?? "",
      site: t.site ?? "",
      driver_name: t.driver_name ?? "",
      waste_type_id: isOut ? "" : (t.waste_type_id ?? ""),
      waste_description: t.waste_description ?? "",
      ewc_code: t.ewc_code ?? "",
      container_type: t.container_type ?? "",
      vehicle_type: t.vehicle_type ?? "",
      gross_weight_kg: t.gross_weight_kg != null ? String(t.gross_weight_kg) : "",
      operator_name: t.operator_name ?? "",
      notes: t.notes ?? "",
      carrier_registration: t.carrier_registration ?? "",
      carrier_name: t.carrier_name ?? "",
      physical_form: t.physical_form ?? "Solid",
      means_of_transport: t.means_of_transport ?? "Road",
      rate_group_id: t.rate_group_id ?? "",
      job_type: t.job_type ?? "waste_in",
      linked_job_number: t.linked_job_number ?? "",
      linked_job_source: t.linked_job_source ?? "",
      linked_job_date: t.linked_job_date ?? "",
      tare_weight_kg: t.tare_weight_kg != null ? String(t.tare_weight_kg) : "",
      producer_sic: t.producer_sic ?? "",
      receiving_sic: t.receiving_sic ?? "",
      use_broker: !!t.broker_name,
      broker_name: t.broker_name ?? "",
      broker_address: t.broker_address ?? "",
      broker_sic: t.broker_sic ?? "",
    });
    setOutProductId(product?.id ?? "");
    setClassification(asClassification(t.waste_classification));
    setOperatorSignature(t.operator_signature ?? null);
    setDriverSignature(t.driver_signature ?? null);
    setDisposerSignature(t.disposer_signature ?? null);
    setDisposerName(t.disposer_name ?? "");
    setFormPayment(paymentFromStored(t as any));
    setShowTareNow(t.tare_weight_kg != null);
    setEditingTicket(t);
    setNewDialogOpen(true);
    const { data } = await supabase
      .from("weighbridge_additional_items")
      .select("description, cost")
      .eq("transaction_id", t.id)
      .order("display_order", { ascending: true });
    setNewAdditionalItems((data ?? []).map(i => splitStoredItem(i.description ?? "", i.cost)));
  };



  /** Open a new ticket prefilled from an existing one; weights, signatures and job links start blank. */
  const duplicateTicket = async (t: WeighbridgeTransaction) => {
    setTicketDialogOpen(false);
    await openEdit(t);
    setEditingTicket(null);
    setArrivingJob(null);
    setFormData((p) => ({ ...p, gross_weight_kg: "", tare_weight_kg: "", linked_job_number: "", linked_job_source: "", linked_job_date: "" }));
    setOperatorSignature(null);
    setDriverSignature(null);
    setDisposerSignature(null);
    setDisposerName("");
    setFormPayment(paymentFromStored(null));
    setShowTareNow(false);
    toast.success(`New ticket copied from ${t.ticket_number} — enter the weights and save`);
  };

  /** Save the form, then return the saved ticket, so a PDF/print always matches what is on screen. */
  const saveFormForPrint = async (): Promise<WeighbridgeTransaction> => {
    const savedId = await createMutation.mutateAsync({ keepOpen: true });
    if (!savedId) throw new Error("Save the ticket before printing");
    const { data, error } = await supabase.from("weighbridge_transactions").select("*").eq("id", savedId).single();
    if (error || !data) throw new Error("Could not read the saved ticket");
    return data as WeighbridgeTransaction;
  };

  /** Chargeable items currently in the form, shaped for the ticket template */
  const formItemsForPrint = (): AdditionalItem[] => newAdditionalItems
    .filter((i) => i.description.trim())
    .map((i, idx) => {
      const qty = Math.max(1, parseInt(i.qty, 10) || 1);
      return { id: String(idx), transaction_id: editingTicket?.id ?? "", description: qty > 1 ? `${qty} × ${i.description}` : i.description, cost: (parseFloat(i.cost) || 0) * qty, display_order: idx };
    });

  // Add waste type
  const addWasteTypeMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("weighbridge_waste_types").insert({
        waste_type: newWasteType.waste_type,
        ewc_code: newWasteType.ewc_code || null,
        price_per_tonne: parseFloat(newWasteType.price_per_tonne) || 0,
        display_order: wasteTypes.length,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Waste type added");
      setNewWasteType({ waste_type: "", ewc_code: "", price_per_tonne: "" });
      queryClient.invalidateQueries({ queryKey: ["weighbridge-waste-types"] });
    },
    onError: (e) => toast.error("Failed: " + e.message),
  });

  // Delete waste type
  const deleteWasteTypeMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("weighbridge_waste_types").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["weighbridge-waste-types"] });
      toast.success("Waste type removed");
    },
  });

  // Update waste type price
  const updateWasteTypeMutation = useMutation({
    mutationFn: async ({ id, price_per_tonne }: { id: string; price_per_tonne: number }) => {
      const { error } = await supabase.from("weighbridge_waste_types").update({ price_per_tonne }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["weighbridge-waste-types"] });
    },
  });

  const resetForm = () => {
    setArrivingJob(null);
    setFormData({ ...emptyForm });
    setClassification({});
    setOperatorSignature(null);
    setDriverSignature(null);
    setDisposerSignature(null);
    setDisposerName("");
    setFormPayment(paymentFromStored(null));
    setStagedAttachments([]);
    setSkipDriver("");
    setOutProductId("");
    setNewAdditionalItems([]);
    setEditingTicket(null);
    setShowTareNow(false);
  };

  /** Open the new-ticket form pre-set to the chosen job type */
  const startNewTicket = (type: "waste_in" | "waste_out" | "skip") => {
    resetForm();
    setFormData((p) => ({
      ...p,
      job_type: type,
      ...(type === "skip"
        ? { carrier_name: OWN_CARRIER_NAME, carrier_registration: ownCarrierLicence }
        : {}),
      ...(type === "waste_out"
        ? { customer: ownCompanyName, site: "", rate_group_id: "", waste_type_id: "" }
        : {}),
    }));
    setTypePickerOpen(false);
    setNewDialogOpen(true);
  };

  // Filter transactions
  const filtered = transactions.filter((t) => {
    const matchesSearch =
      !searchTerm ||
      t.ticket_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.vehicle_reg.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (t.customer ?? "").toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === "all" || t.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const pendingTransactions = transactions.filter((t) => t.status === "first_weigh");
  const todayCompleted = transactions.filter(
    (t) => t.status === "completed" && t.second_weigh_at && format(new Date(t.second_weigh_at), "yyyy-MM-dd") === format(new Date(), "yyyy-MM-dd")
  );
  const todayTotalTonnes = todayCompleted.reduce((sum, t) => sum + (t.net_weight_kg ?? 0) / 1000, 0);
  const todayTotalRevenue = todayCompleted.reduce((sum, t) => sum + (t.total_price ?? 0), 0);

  const fmtWeight = (kg: number | null) => formatKgAsTonnes(kg, "-");
  const fmtPrice = (val: number | null) => val != null ? `£${val.toFixed(2)}` : "-";

  /** Print the A4 waste transfer note (customer copy top, Clews copy bottom). */
  // Producer on the left, receiving site on the right. Waste In / Skip always deliver to Clews;
  // Waste Out is produced by Clews and received at the chosen destination.
  const ticketParties = (t: WeighbridgeTransaction) => {
    const clewsName = WTN_COMPANY_DETAILS.company_name;
    const clewsAddress = WTN_COMPANY_DETAILS.company_address;
    const brokerVars = {
      broker_name: t.broker_name ?? "",
      broker_address: t.broker_address ?? "",
      broker_sic: t.broker_sic ?? "",
    };
    if (t.job_type === "waste_out") {
      const label = (t.site ?? "").trim();
      const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const match = label
        ? verifiedSites.find((v) => {
            const names = [v.site_name, v.operator_name ? `${v.operator_name} ${v.site_name}` : ""].filter(Boolean).map(norm);
            return names.includes(norm(label));
          }) ?? verifiedSites.find((v) => norm(label).includes(norm(v.site_name)))
        : undefined;
      const address = match ? [match.address, match.postcode && !(match.address ?? "").includes(match.postcode) ? match.postcode : ""].filter(Boolean).join(", ") : "";
      return {
        producer_name: clewsName,
        producer_address: clewsAddress,
        receiving_name: match ? (match.operator_name ? `${match.operator_name} – ${match.site_name}` : match.site_name) : label,
        receiving_address: address,
        producer_sic: t.producer_sic || ownSic || "",
        receiving_sic: t.receiving_sic || match?.sic_code || "",
        ...brokerVars,
      };
    }
    return {
      producer_name: t.customer ?? "",
      producer_address: t.site ?? "",
      receiving_name: clewsName,
      receiving_address: clewsAddress,
      producer_sic: t.producer_sic ?? "",
      receiving_sic: t.receiving_sic || ownSic || "",
      ...brokerVars,
    };
  };

  const buildTicketHtml = async (t: WeighbridgeTransaction, additionalItems: AdditionalItem[] = [], includePrices = false) => {
    let producer = routeOneSkipProducer(null);
    if (t.job_type === "skip") {
      const { data: links, error: linkError } = await supabase.from("route_one_job_weighings")
        .select("job_id").eq("weighbridge_transaction_id", t.id);
      if (linkError) throw new Error("Could not read the linked Route One producer signature. Please try again.");
      const jobIds = [...new Set((links ?? []).map(link => link.job_id))];
      if (jobIds.length > 1) throw new Error("This ticket links to more than one Route One job. Please check the producer before printing.");
      if (jobIds.length === 1 || (t.linked_job_number && ["routeone", "skiptrak"].includes(t.linked_job_source ?? ""))) {
        const query = supabase.from("route_one_jobs").select("customer_signature, customer_signoff_name, customer_signoff_at");
        const { data, error } = await (jobIds[0] ? query.eq("id", jobIds[0]) : query.eq("job_number", t.linked_job_number ?? "")).maybeSingle();
        if (error) throw new Error("Could not read the linked Route One producer signature. Please try again.");
        producer = routeOneSkipProducer(data);
      }
    }
    const kg = (v: number | null) => (v != null ? Math.round(v).toLocaleString() : "");
    const when = t.first_weigh_at ? new Date(t.first_weigh_at) : null;
    const vars = {
      ticket_number: t.ticket_number,
      date: when ? format(when, "dd/MM/yyyy") : "",
      time: when ? format(when, "HH:mm") : "",
      customer_order_no: t.linked_job_number ?? "",
      account: t.linked_job_source ?? "",
      direction: t.job_type === "waste_out" ? "OUTWARD" : "INWARD",
      vehicle_reg: t.vehicle_reg ?? "",
      driver_name: t.driver_name ?? "",
      carrier_name: t.carrier_name ?? "",
      carrier_registration: t.carrier_registration ?? "",
      customer: t.customer ?? "",
      site: t.site ?? "",
      waste_description: t.waste_description ?? "",
      ewc_code: t.ewc_code ?? "",
      container_type: t.container_type ?? "",
      physical_form: t.physical_form ?? "",
      means_of_transport: t.means_of_transport ?? "Road",
      gross_weight: kg(t.gross_weight_kg),
      gross_time: t.first_weigh_at ? format(new Date(t.first_weigh_at), "HH:mm:ss") : "",
      tare_weight: kg(t.tare_weight_kg),
      tare_time: t.second_weigh_at ? format(new Date(t.second_weigh_at), "HH:mm:ss") : "",
      net_weight: kg(t.net_weight_kg),
      net_tonnes: t.net_weight_kg != null ? (t.net_weight_kg / 1000).toFixed(2) : "",
      price_per_tonne: t.price_per_tonne != null ? `£${t.price_per_tonne.toFixed(2)}` : "",
      total_price: fmtPrice(t.total_price),
      vat_amount: t.total_price != null ? fmtPrice(Math.round(t.total_price * 20) / 100) : "",
      total_inc_vat: t.total_price != null ? fmtPrice(Math.round(t.total_price * 120) / 100) : "",
      payment: ticketPaymentLabel(t as any),
      additional_items: additionalItems.map((i) => `${i.description} £${i.cost.toFixed(2)}`).join(" · "),
      operator_name: t.operator_name ?? "",
      vehicle_type: t.vehicle_type ?? "",
      producer_signature: signaturePrintMarkup(producer.image, producer.at, "Producer signature"),
      producer_signoff_name: producer.name,
      operator_signature: signaturePrintMarkup(t.operator_signature, t.operator_signoff_at ?? t.first_weigh_at, "Weighbridge signature"),
      driver_signature: signaturePrintMarkup(t.driver_signature, t.driver_signoff_at, "Driver signature"),
      disposer_signature: signaturePrintMarkup(t.disposer_signature, t.disposer_signoff_at, "Disposal site signature"),
      disposer_name: t.disposer_name ?? "",
      notes: t.notes ?? "",
      ...WTN_COMPANY_DETAILS,
      ...ticketParties(t),
    };
    return renderWtnSheet(wtnTemplate?.html || DEFAULT_WTN_TEMPLATE, vars, `WTN ${t.ticket_number}`, { includePrices: includePrices && hasWeighbridgePricing(t.job_type), testMode: t.is_test === true });
  };

  /** Certificate of destruction details for a weighbridge ticket. */
  const certificateTicketFor = (t: WeighbridgeTransaction): CertificateTicket => ({
    ticketNumber: t.ticket_number != null ? String(t.ticket_number) : null,
    date: londonCalendarKey(new Date(t.second_weigh_at || t.first_weigh_at || t.created_at)),
    customerName: t.customer,
    siteName: t.site,
    wasteDescription: t.waste_description,
    ewc: t.ewc_code,
    weightTonnes: t.net_weight_kg != null ? t.net_weight_kg / 1000 : null,
  });

  const printTicket = async (
    ticket: WeighbridgeTransaction | (() => Promise<WeighbridgeTransaction>),
    additionalItems: AdditionalItem[] = [],
    includePrices = false,
  ) => {
    // Open the window straight away (before any saving) so browsers don't block it.
    const win = window.open("", "_blank", "width=900,height=1100");
    if (!win) return;
    try {
      const t = typeof ticket === "function" ? await ticket() : ticket;
      win.document.write(await buildTicketHtml(t, additionalItems, includePrices));
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 300);
    } catch (e) {
      win.close();
      toast.error((e as Error).message);
    }
  };

  const downloadTicket = async (t: WeighbridgeTransaction, additionalItems: AdditionalItem[] = [], includePrices = false) => {
    try {
      const blob = await wtnHtmlToPdf(await buildTicketHtml(t, additionalItems, includePrices));
      downloadBlob(blob, `Ticket-${t.ticket_number}.pdf`);
    } catch (e) {
      toast.error("Could not create the PDF: " + (e as Error).message);
    }
  };

  // Compute preview pricing for second weigh dialog
  const secondWeighNetKg = selectedTransaction && secondWeighKg && !isNaN(parseFloat(secondWeighKg))
    ? Math.abs((selectedTransaction.gross_weight_kg ?? 0) - parseFloat(secondWeighKg))
    : null;
  const secondWeighNetTonnes = secondWeighNetKg != null ? secondWeighNetKg / 1000 : null;
  const secondWeighWeightCharge = secondWeighNetTonnes != null && selectedTransaction?.price_per_tonne
    ? secondWeighNetTonnes * selectedTransaction.price_per_tonne
    : null;
  const secondWeighTotal = secondWeighWeightCharge != null
    ? secondWeighWeightCharge + (selectedTransaction?.additional_items_total ?? 0)
    : null;

  const londonKey = (d: string | Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(d));
  const todayKey = londonKey(new Date());
  const todayTickets = transactions.filter(t => t.created_at && londonKey(t.created_at) === todayKey);
  const awaitingSecondWeigh = pendingTransactions.filter(t => (banksmanJobs as LinkedBanksmanJob[]).some(j => j.weighbridge_transaction_id === t.id && j.status === "completed")).length;
  const alertCount = banksmanJobs.filter(j => j.alert_status === "urgent" || (j.has_contamination && j.status !== "completed")).length;
  const londonLongLabel = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long" }).format(new Date()).replace(",", "");
  const londonTodayLabel = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short",
  }).format(new Date()).replace(",", "");

  const midweighSyncedLabel = lastMidweighUploadAt
    ? formatDistanceToNow(new Date(lastMidweighUploadAt), { addSuffix: true })
    : null;

  return (
    <div className={tablet ? "p-3 sm:p-4 w-full max-w-none min-h-dvh space-y-4" : fullScreen ? "fixed inset-0 z-40 overflow-y-auto bg-background p-4 md:p-6 space-y-6" : "p-4 md:p-6 max-w-screen-2xl mx-auto space-y-6"}>
      {/* Header */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          <h1 className="text-[28px] leading-9 font-bold text-foreground">WeighOne</h1>
          <div role="tablist" aria-label="WeighOne views" className="inline-flex rounded-lg bg-muted p-1">
            {([["yard", "Yard"], ["tickets", "Tickets"], ["log", "Transaction log"], ...(tablet ? [] : [["midweigh", "Midweigh data"]])] as [string, string][]).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)} className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${tab === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>{l}</button>
            ))}
          </div>
        </div>
        <div className="flex-1 flex justify-center items-center gap-3">
          <span className="whitespace-nowrap text-sm font-semibold text-foreground">{londonLongLabel}</span>
          <Button variant="outline" size="sm" onClick={() => setTab("yard")}>Today</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" className={tablet ? "h-12 gap-2" : "gap-2"} onClick={() => setTab("tickets")}>
            <Search className="h-4 w-4" /> Search
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" aria-label="More options" className={tablet ? "h-12 px-3" : "px-3"}>•••</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => setTablet(!tablet)}>
                {tablet ? "Exit tablet mode" : "Tablet mode"}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={toggleFullScreen}>
                {fullScreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                {fullScreen ? "Exit full screen" : "Full screen"}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTab("alerts")}>
                <AlertTriangleIcon className="h-4 w-4" /> Live alerts
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setCmsDialogOpen(true)}>
                <Database className="h-4 w-4" /> Vehicles & Customers
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setWasteTypesDialogOpen(true)}>
                <Settings className="h-4 w-4" /> Waste Types
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setRatesDialogOpen(true)}>
                <PoundSterling className="h-4 w-4" /> Prices & Rates
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setWtnDialogOpen(true)}>
                <FileText className="h-4 w-4" /> WTN Design
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setTab("banksman")}><HardHat className="h-4 w-4" />Banksman setup</DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/help?guide=weighone-tablet">Install WeighOne</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button className={tablet ? "h-12 gap-2" : "gap-2"} onClick={() => setTypePickerOpen(true)}>
            <Plus className="h-4 w-4" /> New Ticket
          </Button>
          <Dialog open={typePickerOpen} onOpenChange={setTypePickerOpen}>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>New Ticket — what is arriving?</DialogTitle>
              </DialogHeader>
              <div className="grid gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => startNewTicket("waste_in")}
                  className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card p-5 text-center transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowDownUp className="h-8 w-8 text-primary" />
                  <span className="text-sm font-semibold">Waste in</span>
                  <span className="text-xs text-muted-foreground">Incoming load from a customer</span>
                </button>
                <button
                  type="button"
                  onClick={() => startNewTicket("waste_out")}
                  className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card p-5 text-center transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Truck className="h-8 w-8 text-primary" />
                  <span className="text-sm font-semibold">Waste out</span>
                  <span className="text-xs text-muted-foreground">Outgoing load to a tipping site</span>
                </button>
                <button
                  type="button"
                  onClick={() => startNewTicket("skip")}
                  className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card p-5 text-center transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Scale className="h-8 w-8 text-primary" />
                  <span className="text-sm font-semibold">Skip job</span>
                  <span className="text-xs text-muted-foreground">Clews skip, RoRo or artic job</span>
                </button>
              </div>
            </DialogContent>
          </Dialog>
          <Dialog open={newDialogOpen} onOpenChange={(open) => { setNewDialogOpen(open); if (!open) resetForm(); }}>
            <DialogContent className="weigh-in-dialog max-w-[1318px] w-[calc(100vw-48px)] h-[min(728px,calc(100dvh-40px))] rounded-2xl p-0 gap-0 flex flex-col overflow-hidden bg-background">
              <DialogHeader className="px-4 py-3 border-b border-border shrink-0 bg-card pr-12">
                <div className="flex flex-wrap items-center gap-3"><DialogTitle className="flex items-center gap-2 text-base font-semibold">{editingTicket ? `Edit Ticket ${editingTicket.ticket_number}` : "New Ticket"}{(testMode || (editingTicket && isTestRecord(editingTicket))) && <TestBadge />}</DialogTitle><Tabs value={formData.job_type} onValueChange={(val) => {
                            setFormData((p) => ({
                              ...p,
                              job_type: val,
                              ...(val === "skip"
                                ? {
                                    carrier_name: p.carrier_name || OWN_CARRIER_NAME,
                                    carrier_registration: p.carrier_registration || ownCarrierLicence,
                                  }
                                : { linked_job_number: "", linked_job_source: "", linked_job_date: "" }),
                            }));
                            if (val !== "skip") setSkipDriver("");
                            if (val === "waste_out") setFormData(p => ({ ...p, customer: ownCompanyName, site: "", rate_group_id: "", waste_type_id: "" }));
                            else if (formData.job_type === "waste_out") setFormData(p => ({ ...p, customer: "" }));
                          }}> <TabsList className="h-9">{JOB_TYPES.map(j => <TabsTrigger key={j.value} value={j.value} className="text-xs">{j.label === "Waste IN" ? "Waste in" : j.label === "Waste OUT" ? "Waste out" : j.label}</TabsTrigger>)}</TabsList></Tabs><div className="flex-1 min-w-64">                      {formData.job_type !== "waste_out" && <RouteOneArrivalPicker
                        compact
                        selected={arrivingJob}
                        vehicleReg={formData.vehicle_reg}
                        onPick={applyRouteOneJob}
                        onClear={() => { setArrivingJob(null); setFormData(p => ({ ...p, linked_job_number: "", linked_job_source: "", linked_job_date: "" })); }}
                      />}
                      {formData.job_type === "waste_out" && isOwnVehicle(formData.vehicle_reg, formData.carrier_name) && (
                        <label className="flex items-start gap-2 rounded-md border border-foreground/15 bg-muted/40 p-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 accent-primary"
                            checked={createRouteOneJob}
                            onChange={(e) => setCreateRouteOneJob(e.target.checked)}
                          />
                          <span className="text-xs">
                            <span className="font-medium">Create matching Route One job</span>
                            <span className="block text-muted-foreground">
                              Clews vehicle detected — a Waste Out Skip job will be raised in Route One and linked to this ticket.
                            </span>
                          </span>
                        </label>
                      )}

                      {formData.job_type === "skip" && !arrivingJob && (
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <Label className="text-xs">Clews Driver</Label>
                            <Select value={skipDriver} onValueChange={setSkipDriver}>
                              <SelectTrigger className="h-9"><SelectValue placeholder="Select driver..." /></SelectTrigger>
                              <SelectContent>
                                {skipDrivers.map((d) => (
                                  <SelectItem key={d} value={d}>{d}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-xs">Skiptrak Job (today)</Label>
                            <Select value={formData.linked_job_number} onValueChange={applySkiptrakJob}>
                              <SelectTrigger className="h-9"><SelectValue placeholder="Select job..." /></SelectTrigger>
                              <SelectContent>
                                {driverJobs.map((j) => (
                                  <SelectItem key={j.job_number} value={j.job_number}>
                                    {j.job_number} — {j.customer || "?"} / {j.site || "?"}
                                  </SelectItem>
                                ))}
                                {driverJobs.length === 0 && (
                                  <div className="px-3 py-2 text-sm text-muted-foreground">No Skiptrak jobs today</div>
                                )}
                              </SelectContent>
                            </Select>
                          </div>
                          {formData.linked_job_number && (
                            <p className="col-span-2 text-xs text-muted-foreground">
                          Linked to Skiptrak job {formData.linked_job_number} — Clews Recycling vehicle, carrier details auto-filled.
                            </p>
                          )}
                        </div>
                      )}
</div></div>
              </DialogHeader>
              {(testMode || (editingTicket && isTestRecord(editingTicket))) && <div className="shrink-0 px-3 pt-3"><TestModeBanner /></div>}
              <div className="flex-1 min-h-0 overflow-y-auto p-3"><div className="grid gap-3 lg:grid-cols-3 items-stretch"><div className="weigh-in-column">

                    <div className="weigh-in-panel">
                      <div className="weigh-in-section-heading">
                        <span className="text-sm font-semibold text-foreground">1 · Vehicle & weight</span>
                      </div>
                      <div className="p-3 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5 col-span-2">
                          <Label className="text-xs">Vehicle reg *</Label>
                          <div className="relative">
                            <Input
                              aria-label="Vehicle registration" className="h-[42px] uppercase font-mono text-xl font-bold !bg-warning-subtle border-warning/40 text-foreground"
                              placeholder="Search or type reg..."
                              value={formData.vehicle_reg}
                              onChange={(e) => {
                                setFormData((p) => ({ ...p, vehicle_reg: e.target.value }));
                                setVehicleSearch(e.target.value);
                              }}
                              onFocus={() => setVehicleSearch(formData.vehicle_reg)}
                              onBlur={(e) => {
                                setTimeout(() => setVehicleSearch(""), 200);
                                autoRecogniseVehicle(e.target.value);
                              }}
                            />
                            {vehicleSearch && formData.vehicle_reg && (
                              <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-popover border border-border rounded-md shadow-lg max-h-48 overflow-y-auto">
                                {midweighVehicles
                                  .filter(v => v.vehicle_reg.toLowerCase().includes(formData.vehicle_reg.toLowerCase()))
                                  .slice(0, 20)
                                  .map(v => (
                                    <button
                                      key={v.id}
                                      type="button"
                                      className="w-full text-left px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        setFormData(p => ({ ...p, vehicle_reg: v.vehicle_reg }));
                                        setVehicleSearch("");
                                        autoRecogniseVehicle(v.vehicle_reg);
                                      }}
                                    >
                                      {v.vehicle_reg}
                                    </button>
                                  ))}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="col-span-2 rounded-lg bg-sidebar p-3 text-sidebar-foreground space-y-2">
                          <div className="flex justify-between text-xs"><Label htmlFor="new-gross">Gross weight</Label><span className="opacity-70">{formData.gross_weight_kg ? "Manual entry" : "Awaiting weight"}</span></div>
                          <div className="flex items-baseline gap-2"><Input id="new-gross" aria-label="Gross weight (kg)" className="h-14 border-0 bg-transparent px-0 text-4xl font-bold font-mono text-sidebar-accent-foreground focus-visible:ring-0" type="number" placeholder="0" value={formData.gross_weight_kg} onChange={(e) => setFormData((p) => ({ ...p, gross_weight_kg: e.target.value }))} /><span className="text-base opacity-70">kg</span></div>
                          <div className="grid grid-cols-[1fr_auto] gap-2">
                            <Button type="button" disabled title="No scale connected">Capture from scale</Button>
                            <Button type="button" variant="secondary" onClick={() => document.getElementById("new-gross")?.focus()}>Enter manually</Button>
                          </div>
                        </div>
                        <div className="col-span-2 rounded-md border border-dashed border-border px-3 py-2 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs"><span><strong className="text-foreground">Tare</strong> <span className="text-muted-foreground">· weigh out on exit</span></span><label className="flex items-center gap-2"><span className="text-muted-foreground">Enter now</span><Switch checked={showTareNow} onCheckedChange={(v) => { setShowTareNow(v); if (!v) setFormData(p => ({ ...p, tare_weight_kg: "" })); }} /></label></div>
                          {showTareNow && <>
                          <Input
                            className="h-9 font-mono"
                            type="number"
                            placeholder="Tare kg"
                            value={formData.tare_weight_kg}
                            onChange={(e) => setFormData((p) => ({ ...p, tare_weight_kg: e.target.value }))}
                          />
                          {netPreviewKg !== null && (
                            <p className="text-xs text-muted-foreground">
                              Net <span className="font-semibold text-foreground">{(netPreviewKg / 1000).toFixed(2)} t</span>
                              {selectedRate && (
                                <> · Weight charge <span className="font-semibold text-foreground">£{chargeFor(netPreviewKg, selectedRate.price_per_tonne, selectedRate.min_charge).toFixed(2)}</span></>
                              )}
                              {" "}— ticket will complete immediately.
                            </p>
                          )}
                          </>}
                        </div>
                        <div className="col-span-2 space-y-1.5">
                          <Label className="text-xs">Container{formData.vehicle_type ? <span className="ml-2 font-normal text-muted-foreground">Recognised: {formData.vehicle_type}</span> : null}</Label>
                          <ContainerAccordion
                            groups={isWasteOut ? WASTE_OUT_CONTAINERS : INBOUND_CONTAINER_GROUPS}
                            value={formData.container_type}
                            openGroup={containerGroupOpen}
                            onOpenGroup={setContainerGroupOpen}
                            onSelect={(option, vehicle) => { setShowOtherContainer(false); setFormData(p => ({ ...p, container_type: option, vehicle_type: vehicle })); }}
                            other={isWasteOut ? undefined : {
                              open: showOtherContainer || (!!formData.container_type && !isPickedContainer(formData.container_type)),
                              onOpen: () => setShowOtherContainer(v => !v),
                              label: "Other vehicle type",
                              children: <>
                                <Input
                                  className="h-9"
                                  list="midweigh-container-types"
                                  placeholder="Container type"
                                  value={formData.container_type}
                                  onChange={(e) => {
                                    const container = e.target.value;
                                    setFormData((p) => ({ ...p, container_type: container, vehicle_type: vehicleTypeForContainer(container) || p.vehicle_type }));
                                  }}
                                />
                                <datalist id="midweigh-container-types">
                                  {containerTypeOptions.map((c) => <option key={c} value={c} />)}
                                </datalist>
                              </>,
                            }}
                          />
                        </div>
                      </div>
                      </div>
                    </div>
                  </div>

                  {/* Column 2 — Customer & waste */}
                  <div className="weigh-in-column">
                    <div className="weigh-in-panel">
                      <div className="weigh-in-section-heading">
                        <span className="text-sm font-semibold text-foreground">2 · Customer & waste</span>
                      </div>
                      <div className="p-3 space-y-3">
                      {!isWasteOut && <div className="text-xs font-semibold text-foreground">Waste producer · Customer site</div>}
                      <div className="grid grid-cols-2 gap-3">
                        {isWasteOut ? (
                          <div className="space-y-1.5">
                            <Label className="text-xs">Outgoing site</Label>
                            <Input className="h-9 bg-muted" readOnly value={ownCompanyName} title="Waste Out always leaves from the registered company site" />
                          </div>
                        ) : (
                        <div className="space-y-1.5">
                          <Label className="text-xs">Customer</Label>
                          <div className="relative">
                            <Input
                              className="h-9"
                              placeholder="Search customer..."
                              value={formData.customer}
                              onChange={(e) => {
                                setFormData((p) => ({ ...p, customer: e.target.value }));
                                setCustomerSearch(e.target.value);
                              }}
                              onFocus={() => setCustomerSearch(formData.customer)}
                              onBlur={(e) => {
                                setTimeout(() => setCustomerSearch(""), 200);
                                applyCustomerDefaults(e.target.value);
                              }}
                            />
                            {customerSearch && formData.customer && (
                              <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-popover border border-border rounded-md shadow-lg max-h-48 overflow-y-auto">
                                {midweighCustomers
                                  .filter(c => c.customer_name.toLowerCase().includes(formData.customer.toLowerCase()))
                                  .slice(0, 20)
                                  .map(c => (
                                    <button
                                      key={c.id}
                                      type="button"
                                      className="w-full text-left px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        setFormData(p => ({ ...p, customer: c.customer_name }));
                                        setCustomerSearch("");
                                        applyCustomerDefaults(c.customer_name);
                                      }}
                                    >
                                      {c.customer_name}
                                    </button>
                                  ))}
                              </div>
                            )}
                          </div>
                        </div>
                        )}
                        <div className="space-y-1.5">
                          <Label className="text-xs">{isWasteOut ? "Destination (tipping site)" : "Customer site address"}</Label>
                          {isWasteOut ? <Input className="h-9" list="waste-out-destinations" placeholder="Search Duty of Care tipping sites..." value={formData.site} onChange={(e) => setFormData((p) => ({ ...p, site: e.target.value }))} /> : <Textarea aria-label="Customer site address" className="min-h-16 text-sm" placeholder="Site name, full address and postcode" value={formData.site} onChange={(e) => setFormData((p) => ({ ...p, site: e.target.value }))} />}
                          {isWasteOut && <datalist id="waste-out-destinations">{outgoingSites.map(o => <option key={o.site_name} value={o.site_name} />)}</datalist>}
                          {isWasteOut && (() => {
                            const sel = verifiedSites.find(v => v.site_name.trim().toLowerCase() === formData.site.trim().toLowerCase());
                            return (
                              <>
                                {sel && (
                                  <div className="rounded-md border bg-muted/40 px-2 py-1.5 text-xs">
                                    {sel.operator_name && <div className="font-medium">{sel.operator_name}</div>}
                                    <div className="text-muted-foreground">{[sel.address, sel.postcode].filter(Boolean).join(", ") || "No address saved"}</div>
                                    {sel.registration_number && <div className="font-mono text-muted-foreground">Permit {sel.registration_number}</div>}
                                  </div>
                                )}
                                <div className="flex gap-3">
                                  <button type="button" className="text-xs text-primary hover:underline" onClick={() => { setSiteDialogSite(null); setSiteDialogOpen(true); }}>+ New</button>
                                  {sel && <button type="button" className="text-xs text-primary hover:underline" onClick={() => { setSiteDialogSite(sel); setSiteDialogOpen(true); }}>Edit site</button>}
                                </div>
                                <TippingSiteQuickDialog open={siteDialogOpen} onOpenChange={setSiteDialogOpen} site={siteDialogSite} initialName={sel ? "" : formData.site} onSaved={(name) => setFormData(p => ({ ...p, site: name }))} />
                              </>
                            );
                          })()}
                        </div>
                        <>
                          <div className={cn("space-y-1.5", !isWasteOut && "col-span-2")}>
                            <Label className="text-xs">Producer SIC</Label>
                            <Input className="h-9 font-mono" placeholder={isWasteOut ? (ownSic || "e.g. 38110") : "From Customer Setup"} value={formData.producer_sic} onChange={(e) => setFormData((p) => ({ ...p, producer_sic: e.target.value }))} />
                          </div>
                          {isWasteOut && <div className="space-y-1.5">
                            <Label className="text-xs">{isWasteOut ? "Disposal site SIC" : "Receiving site SIC"}</Label>
                            <Input className="h-9 font-mono" placeholder={isWasteOut ? (findVerifiedSite(formData.site)?.sic_code || "e.g. 38210") : (ownSic || "e.g. 38110")} value={formData.receiving_sic} onChange={(e) => setFormData((p) => ({ ...p, receiving_sic: e.target.value }))} />
                          </div>}
                        </>
                        {!isWasteOut && <div className="col-span-2 border-y border-border bg-muted/30 px-3 py-3 space-y-2" aria-label="Receiving site">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground">Receiving site</span>
                            <span className="text-xs text-muted-foreground">Home site</span>
                          </div>
                          <div className="text-sm font-semibold text-foreground">{WTN_COMPANY_DETAILS.company_name}</div>
                          <div className="text-xs text-muted-foreground leading-relaxed">{WTN_COMPANY_DETAILS.company_address}</div>
                          <div className="flex items-center justify-between gap-3 pt-1">
                            <Label htmlFor="receiving-home-sic" className="text-xs shrink-0">Receiving site SIC</Label>
                            <Input id="receiving-home-sic" className="h-8 w-28 font-mono text-xs" placeholder={ownSic || "SIC code"} value={formData.receiving_sic || ownSic} onChange={(e) => setFormData((p) => ({ ...p, receiving_sic: e.target.value }))} />
                          </div>
                        </div>}
                        <div className="col-span-2 rounded-md border bg-muted/30 p-3 space-y-3">
                          <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                            <input type="checkbox" className="h-4 w-4 accent-primary" checked={formData.use_broker} onChange={(e) => setFormData((p) => ({ ...p, use_broker: e.target.checked }))} />
                            A waste broker is used
                          </label>
                          {formData.use_broker && (
                            <div className="grid grid-cols-2 gap-3">
                              <Input className="col-span-2 h-9" list="weighone-brokers" placeholder="Broker company name" value={formData.broker_name} onChange={(e) => {
                                const name = e.target.value;
                                const b = brokerSites.find((v) => v.name.trim().toLowerCase() === name.trim().toLowerCase());
                                setFormData((p) => ({ ...p, broker_name: name, ...(b ? { broker_address: b.address || p.broker_address, broker_sic: b.sic || p.broker_sic } : {}) }));
                              }} />
                              <datalist id="weighone-brokers">{brokerSites.map((b) => <option key={b.id} value={b.name} />)}</datalist>
                              <Input className="h-9" placeholder="Broker address" value={formData.broker_address} onChange={(e) => setFormData((p) => ({ ...p, broker_address: e.target.value }))} />
                              <Input className="h-9 font-mono" placeholder="Broker SIC code" value={formData.broker_sic} onChange={(e) => setFormData((p) => ({ ...p, broker_sic: e.target.value }))} />
                            </div>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Haulier</Label>
                          <Input className="h-9" list="weighone-hauliers" placeholder="Carrier / haulier" value={formData.carrier_name} onChange={(e) => setFormData((p) => ({ ...p, carrier_name: e.target.value }))} onBlur={(e) => applyHaulier(e.target.value)} />
                          <datalist id="weighone-hauliers">{knownHauliers.map(h => <option key={h.name} value={h.name} />)}</datalist>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Driver</Label>
                          <Input className="h-9" list="weighone-haulier-drivers" placeholder={driverSuggestions.length ? `${driverSuggestions.length} saved drivers` : "Driver name"} value={formData.driver_name} onChange={(e) => setFormData((p) => ({ ...p, driver_name: e.target.value }))} />
                          <datalist id="weighone-haulier-drivers">{driverSuggestions.map(d => <option key={d} value={d} />)}</datalist>
                        </div>
                        <div className="space-y-1.5 col-span-2">
                          <Label className="text-xs">Carrier registration</Label>
                          <Input className="h-9 font-mono" placeholder="Filled from the haulier, e.g. CBDU203180" value={formData.carrier_registration} onChange={(e) => setFormData((p) => ({ ...p, carrier_registration: e.target.value.toUpperCase() }))} />
                          {licenceFlag && (
                            <p className={`text-xs font-medium ${licenceFlag.bad ? "text-destructive" : "text-muted-foreground"}`}>{licenceFlag.text}</p>
                          )}
                        </div>
                      </div>
                      </div>
                    </div>

                    <div className="weigh-in-panel">
                      <div className="weigh-in-section-heading">
                        
                      </div>
                      <div className="p-3 space-y-3">
                      {isWasteOut ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between"><Label className="text-xs">Waste type (Duty of Care products)</Label><a href="/duty-of-care" target="_blank" rel="noreferrer" className="text-xs text-primary underline-offset-2 hover:underline">Manage</a></div>
                          <WasteOutProductPicker
                            products={wasteOutProducts}
                            value={outProductId}
                            onChange={(id, pr) => { setOutProductId(id); setFormData(p => ({ ...p, ewc_code: pr.ewc_code })); }}
                          />
                          <p className="text-xs text-muted-foreground">No rates apply to Waste Out tickets.</p>
                        </div>
                      ) : (
                      <div className="grid grid-cols-2 gap-3">
                        <div className={cn("space-y-1.5", !hasPricing && "col-span-2")}>
                          <Label className="text-xs">Waste Type</Label>
                          <WasteInTypePicker
                            types={activeWasteTypes}
                            pricedIds={pricedWasteTypeIds}
                            value={formData.waste_type_id ?? ""}
                            bookedWaste={formData.waste_description && !formData.waste_type_id ? formData.waste_description : null}
                            onChange={(id, wt) => setFormData((p) => ({
                              ...p,
                              waste_type_id: id,
                              waste_description: wt?.waste_type ?? p.waste_description,
                              ewc_code: wt?.ewc_code ?? p.ewc_code,
                            }))}
                          />
                        </div>
                        {hasPricing && <div className="space-y-1.5">
                          <Label className="text-xs">Rate Group</Label>
                          <Select
                            value={formData.rate_group_id || defaultRateGroup?.id || ""}
                            onValueChange={(val) => setFormData((p) => ({ ...p, rate_group_id: val }))}
                          >
                            <SelectTrigger className="h-9"><SelectValue placeholder="Trade Rates" /></SelectTrigger>
                            <SelectContent>
                              {rateGroups.map((g) => (
                                <SelectItem key={g.id} value={g.id}>{g.name}{g.is_default ? " (default)" : ""}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>}
                      </div>
                      )}
                      <details className="rounded-md bg-muted px-3 py-2 text-xs">
                        <summary className="cursor-pointer flex justify-between gap-2"><span>EWC <strong className="font-mono">{formData.ewc_code || selectedWasteType?.ewc_code || "—"}</strong></span><span className="text-primary">Override</span></summary>
                        <Input aria-label="EWC override" className="mt-2 h-9 font-mono" value={formData.ewc_code} placeholder={selectedWasteType?.ewc_code || "EWC code"} onChange={e => setFormData(p => ({ ...p, ewc_code: e.target.value }))} />
                      </details>
                      {hasPricing && (() => {
                        const extras = newAdditionalItems.reduce((s, i) => s + (parseFloat(i.cost) || 0) * Math.max(1, parseInt(i.qty || "1", 10) || 1), 0);
                        const weightCharge = selectedRate && netPreviewKg !== null ? chargeFor(netPreviewKg, selectedRate.price_per_tonne, selectedRate.min_charge) : null;
                        return (
                          <div className="rounded-md border p-3 space-y-1.5 text-xs">
                            <div className="flex items-center gap-2 font-semibold text-sm"><PoundSterling className="h-4 w-4 text-primary" /> Customer pricing</div>
                            {!selectedWasteType ? (
                              <p className="text-muted-foreground">Pick a waste type to see the customer's rate.</p>
                            ) : !selectedRate ? (
                              <p className="text-destructive">No rate set for this waste type in this rate group — add it in Prices &amp; Rates.</p>
                            ) : (
                              <>
                                <div className="flex justify-between"><span className="text-muted-foreground">Per tonne</span><span className="font-bold tabular-nums">£{selectedRate.price_per_tonne.toFixed(2)}</span></div>
                                {selectedRate.min_charge > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Minimum charge{!selectedRate.min_weight_exempt && ` (${selectedRate.min_weight_kg} kg)`}</span><span className="tabular-nums">£{selectedRate.min_charge.toFixed(2)}</span></div>}
                                <div className="flex justify-between"><span className="text-muted-foreground">Weight charge</span><span className="tabular-nums">{weightCharge !== null ? `£${weightCharge.toFixed(2)}` : "Worked out on weigh out"}</span></div>
                              </>
                            )}
                            {extras > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Additional items</span><span className="tabular-nums">£{extras.toFixed(2)}</span></div>}
                            {(weightCharge !== null || extras > 0) && (() => {
                              const exVat = (weightCharge ?? 0) + extras;
                              const vatAmount = Math.round(exVat * 20) / 100;
                              return (
                                <>
                                  <div className="flex justify-between border-t pt-1.5 font-semibold"><span>Estimated total (ex VAT)</span><span className="tabular-nums">£{exVat.toFixed(2)}</span></div>
                                  <div className="flex justify-between"><span className="text-muted-foreground">VAT @ 20%</span><span className="tabular-nums">£{vatAmount.toFixed(2)}</span></div>
                                  <div className="flex justify-between border-t pt-1.5 font-semibold"><span>Total including VAT</span><span className="tabular-nums">£{(exVat + vatAmount).toFixed(2)}</span></div>
                                </>
                              );
                            })()}
                          </div>
                        );
                      })()}
                      {hasPricing && (
                        <div className="rounded-md border p-3 text-sm">
                          <PaymentFields
                            id={editingTicket?.id ?? "new"}
                            value={formPayment}
                            onChange={setFormPayment}
                            amountDue={(() => {
                              const extras = newAdditionalItems.reduce((s, i) => s + (parseFloat(i.cost) || 0) * Math.max(1, parseInt(i.qty || "1", 10) || 1), 0);
                              const wc = selectedRate && netPreviewKg !== null ? chargeFor(netPreviewKg, selectedRate.price_per_tonne, selectedRate.min_charge) : null;
                              return wc === null && extras === 0 ? null : Math.round(((wc ?? 0) + extras) * 120) / 100;
                            })()}
                          />
                          <p className="mt-2 text-xs text-muted-foreground">Saved with the ticket and printed on it.</p>
                        </div>
                      )}
                      </div>
                    </div>

                    <div className="weigh-in-panel">
                      <div className="weigh-in-section-heading">
                        
                      </div>
                      <div className="p-3 space-y-1.5">
                        <Textarea className="min-h-[44px] resize-none" aria-label="Ticket notes" placeholder="Add a note for this ticket…" value={formData.notes} onChange={(e) => setFormData((p) => ({ ...p, notes: e.target.value }))} />
                      </div>
                    </div>
                  </div>

                  {/* Column 3 — DWT + additional items */}
                  <div className="weigh-in-column">
                    <div className="weigh-in-panel">
                      <div className="weigh-in-section-heading">
                        <span className="text-sm font-semibold text-foreground">3 · Digital waste tracking</span>
                      </div>
                      <div className="p-3 space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5 col-span-2">
                          <Label className="text-xs">Physical Form</Label>
                          <Tabs value={formData.physical_form} onValueChange={val => setFormData(p => ({ ...p, physical_form: val }))}><TabsList className="h-auto flex flex-wrap justify-start">{PHYSICAL_FORMS.filter(f => f !== "Powder" || formData.physical_form === "Powder").map(f => <TabsTrigger value={f} key={f} className="text-xs px-2 py-1">{f}</TabsTrigger>)}</TabsList></Tabs>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Means of Transport</Label>
                          <Select value={formData.means_of_transport} onValueChange={(val) => setFormData((p) => ({ ...p, means_of_transport: val }))}>
                            <SelectTrigger className="h-9"><SelectValue placeholder="Select..." /></SelectTrigger>
                            <SelectContent>
                              {MEANS_OF_TRANSPORT.map((f) => (<SelectItem key={f} value={f}>{f}</SelectItem>))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <WasteClassificationFields value={classification} onChange={setClassification} ewcCode={formData.ewc_code || selectedWasteType?.ewc_code || ""} compact streamlined />
                      </div>
                    </div>

                    {/* Additional Items */}
                    {formData.job_type !== "skip" && <div className="weigh-in-panel">
                      <div className="weigh-in-section-heading flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">Additional Items</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="gap-1 h-7 text-xs"
                          onClick={() => setNewAdditionalItems([...newAdditionalItems, { description: "", cost: "", qty: "1" }])}
                        >
                          <Plus className="h-3 w-3" /> Add Item
                        </Button>
                      </div>
                      <div className="p-3 space-y-3">
                      {itemTemplates.filter((t) => t.is_active).length > 0 && (
                        <Select
                          value=""
                          onValueChange={(id) => {
                            const tpl = itemTemplates.find((t) => t.id === id);
                            if (!tpl) return;
                            setNewAdditionalItems((prev) => {
                              const existing = prev.findIndex((i) => i.description === tpl.name);
                              if (existing >= 0) {
                                const next = [...prev];
                                const q = Math.max(1, parseInt(next[existing].qty || "1", 10) || 1) + 1;
                                next[existing] = { ...next[existing], qty: String(q) };
                                return next;
                              }
                              return [...prev, { description: tpl.name, cost: String(tpl.cost), qty: "1" }];
                            });
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Add from templates..." />
                          </SelectTrigger>
                          <SelectContent>
                            {itemTemplates.filter((t) => t.is_active).map((t) => (
                              <SelectItem key={t.id} value={t.id}>{t.name} — £{t.cost.toFixed(2)}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      {newAdditionalItems.length > 0 && (
                        <div className="grid grid-cols-[1fr_4.5rem_5.5rem_5rem_2rem] items-center gap-2 text-xs font-semibold text-muted-foreground">
                          <span>Item</span><span className="text-center">Qty</span><span className="text-right">Unit £</span><span className="text-right">Line £</span><span />
                        </div>
                      )}
                      {newAdditionalItems.map((item, idx) => {
                        const qty = Math.max(1, parseInt(item.qty || "1", 10) || 1);
                        const line = (parseFloat(item.cost) || 0) * qty;
                        const patch = (p: Partial<typeof item>) =>
                          setNewAdditionalItems(newAdditionalItems.map((it, i) => (i === idx ? { ...it, ...p } : it)));
                        return (
                          <div key={idx} className="grid grid-cols-[1fr_4.5rem_5.5rem_5rem_2rem] items-center gap-2">
                            <Input
                              className="h-9"
                              placeholder="Description"
                              value={item.description}
                              onChange={(e) => patch({ description: e.target.value })}
                            />
                            <div className="flex items-center rounded-md border border-input h-9">
                              <button
                                type="button"
                                className="px-2 text-muted-foreground hover:text-foreground"
                                onClick={() => patch({ qty: String(Math.max(1, qty - 1)) })}
                              >
                                −
                              </button>
                              <input
                                className="w-full min-w-0 bg-transparent text-center text-sm outline-none"
                                inputMode="numeric"
                                value={item.qty}
                                onChange={(e) => patch({ qty: e.target.value.replace(/\D/g, "") })}
                                onBlur={() => patch({ qty: String(qty) })}
                              />
                              <button
                                type="button"
                                className="px-2 text-muted-foreground hover:text-foreground"
                                onClick={() => patch({ qty: String(qty + 1) })}
                              >
                                +
                              </button>
                            </div>
                            <div className="relative">
                              <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs">£</span>
                              <Input
                                type="number"
                                placeholder="0.00"
                                value={item.cost}
                                onChange={(e) => patch({ cost: e.target.value })}
                                className="pl-5 h-9 text-right"
                              />
                            </div>
                            <span className="text-sm text-right font-medium tabular-nums">£{line.toFixed(2)}</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive shrink-0"
                              onClick={() => setNewAdditionalItems(newAdditionalItems.filter((_, i) => i !== idx))}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        );
                      })}
                      {newAdditionalItems.length > 0 && (
                        <div className="text-sm text-right text-muted-foreground">
                          Additional total: <span className="font-bold text-foreground">
                            £{newAdditionalItems.reduce((sum, i) => sum + (parseFloat(i.cost) || 0) * Math.max(1, parseInt(i.qty || "1", 10) || 1), 0).toFixed(2)}
                          </span>
                        </div>
                      )}
                      </div>
                    </div>

                    }
                    {/* Documents & Photos */}
                    <div className="weigh-in-panel">
                      <div className="weigh-in-section-heading">
                        <span className="text-sm font-semibold text-foreground">Documents & Photos</span>
                      </div>
                      <div className="p-3">
                        <StagedAttachmentPicker compact value={stagedAttachments} onChange={setStagedAttachments} />
                      </div>
                    </div>
                  </div>
</div></div>
              <div className="shrink-0 border-t border-border px-4 py-3 flex flex-wrap items-center gap-3 bg-card">
                <div className="flex gap-4 text-xs mr-2"><div className="text-muted-foreground">Gross<strong className="block text-foreground font-mono">{formData.gross_weight_kg ? `${Number(formData.gross_weight_kg).toLocaleString()} kg` : "—"}</strong></div><div className="text-muted-foreground">Tare<strong className="block text-foreground font-mono">{formData.tare_weight_kg ? `${Number(formData.tare_weight_kg).toLocaleString()} kg` : "On exit"}</strong></div><div className="text-muted-foreground">Net<strong className="block text-foreground font-mono">{netPreviewKg !== null ? `${netPreviewKg.toLocaleString()} kg` : "—"}</strong></div></div>
                                          <SignatureField compact
                            label={`${isWasteOut ? "Producer" : "Operator"} · ${operatorName}`}
                            value={operatorSignature}
                            onChange={setOperatorSignature}
                            hint={myProfile?.signature_image && !operatorSignature ? "Tap to sign, or use your saved signature" : undefined}
                          />
                          <SignatureField compact
                            label="Driver signature"
                            value={driverSignature}
                            onChange={setDriverSignature}
                          />
                          {myProfile?.signature_image && !operatorSignature && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="col-span-2 h-7 text-xs"
                              onClick={() => setOperatorSignature(myProfile.signature_image)}
                            >
                              Use my saved signature
                            </Button>
                          )}
                          {isWasteOut && <><Input aria-label="Disposal site signatory name" placeholder="Disposal site signatory" value={disposerName} onChange={(e) => setDisposerName(e.target.value)} className="w-44" /><SignatureField compact label="Disposal site signature" value={disposerSignature} onChange={setDisposerSignature} /></>}

                <div className="ml-auto flex items-center gap-3">{editingTicket && (<><Button variant="outline" size="sm" className="gap-1.5" title="Save and download the ticket as PDF" disabled={createMutation.isPending} onClick={async () => { const items = formItemsForPrint(); try { const t = await saveFormForPrint(); await downloadTicket(t, items, hasWeighbridgePricing(t.job_type)); } catch { /* save errors are already shown */ } }}><Download className="h-4 w-4" /> PDF</Button><Button variant="outline" size="sm" className="gap-1.5" title="Save and print the ticket" disabled={createMutation.isPending} onClick={() => printTicket(saveFormForPrint, formItemsForPrint(), hasWeighbridgePricing(editingTicket.job_type))}><Printer className="h-4 w-4" /> Print</Button><Button variant="outline" size="sm" className="gap-1.5" title="Start a new ticket with these details" onClick={() => duplicateTicket(editingTicket)}><Copy className="h-4 w-4" /> Duplicate</Button></>)}<Button variant="outline" onClick={() => { setNewDialogOpen(false); resetForm(); }}>{editingTicket ? "Close" : "Cancel"}</Button><Button variant="outline" onClick={() => createMutation.mutate({ keepOpen: true })} disabled={!formData.vehicle_reg || createMutation.isPending}>Save</Button><Button onClick={() => createMutation.mutate(undefined)} disabled={!formData.vehicle_reg || createMutation.isPending}>{createMutation.isPending ? (editingTicket ? "Saving…" : "Recording…") : editingTicket ? "Save & close" : netPreviewKg !== null ? "Record & complete" : "Record first weigh"}</Button></div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-label="Today at the weighbridge">
          {[
            { label: "In yard", value: String(pendingTransactions.length), icon: Truck, tone: "text-primary", alert: false },
            { label: "Awaiting 2nd weigh", value: String(awaitingSecondWeigh), icon: Clock, tone: "text-warning-text", alert: false },
            { label: "Tickets today", value: String(todayTickets.length), icon: FileText, tone: "text-muted-foreground", alert: false },
            { label: "Net today", value: `${formatTonnes(todayTotalTonnes)} t`, icon: Weight, tone: "text-muted-foreground", alert: false },
            { label: "Banksman alerts", value: String(alertCount), icon: AlertTriangleIcon, tone: alertCount > 0 ? "text-destructive" : "text-muted-foreground", alert: alertCount > 0 },
          ].map((stat) => (
            <div key={stat.label} className={`flex flex-col justify-between rounded-lg border bg-card px-4 py-3 ${stat.alert ? "border-destructive border-l-4 bg-destructive-subtle" : "border-border"}`}>
              <div className={`flex items-center gap-1.5 text-sm font-semibold ${stat.tone}`}><stat.icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="leading-tight">{stat.label}</span></div>
              <div className="mt-1 text-[28px] font-bold leading-9 tabular-nums text-foreground">{stat.value}</div>
            </div>
          ))}
        </div>
        {midweighSyncedLabel && <p className="flex items-center justify-end gap-1.5 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-primary" aria-hidden="true" />Midweigh synced {midweighSyncedLabel}</p>}
      </div>

      {/* Second Weigh Dialog */}
      <Dialog open={secondWeighDialogOpen} onOpenChange={setSecondWeighDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Second Weigh — {selectedTransaction?.ticket_number}</DialogTitle>
          </DialogHeader>
          {selectedTransaction && (
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div><span className="text-muted-foreground">Vehicle:</span> <span className="reg-plate">{selectedTransaction.vehicle_reg}</span></div>
                <div><span className="text-muted-foreground">Customer:</span> {selectedTransaction.customer ?? "-"}</div>
                <div><span className="text-muted-foreground">Waste:</span> {selectedTransaction.waste_description ?? "-"}</div>
                {hasWeighbridgePricing(selectedTransaction.job_type) && <div><span className="text-muted-foreground">Price/t:</span> {selectedTransaction.price_per_tonne != null ? `£${selectedTransaction.price_per_tonne.toFixed(2)}` : "-"}</div>}
              </div>

              {/* Weight display */}
              <BanksmanTicketReport job={(banksmanJobs as LinkedBanksmanJob[]).find(j => j.weighbridge_transaction_id === selectedTransaction.id)} />
              <div className="grid grid-cols-3 gap-3 p-4 rounded-lg bg-muted/50">
                <div className="text-center">
                  <p className="text-xs text-muted-foreground">Gross</p>
                  <p className="text-lg font-bold tabular-nums">{fmtWeight(selectedTransaction.gross_weight_kg)} t</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-muted-foreground">Tare</p>
                  <p className="text-lg font-bold tabular-nums">{secondWeighKg && !isNaN(parseFloat(secondWeighKg)) ? fmtWeight(parseFloat(secondWeighKg)) : "-"} t</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-muted-foreground">Net</p>
                  <p className="text-xl font-bold tabular-nums text-primary">{secondWeighNetKg != null ? fmtWeight(secondWeighNetKg) : "-"} t</p>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Tare Weight (kg) *</Label>
                <Input type="number" placeholder="0.00" value={secondWeighKg} onChange={(e) => setSecondWeighKg(e.target.value)} autoFocus />
              </div>

              {/* Pricing preview */}
              {hasWeighbridgePricing(selectedTransaction.job_type) && secondWeighNetKg != null && (
                <div className="p-3 rounded-lg border border-border space-y-1 text-sm">
                  {selectedTransaction.price_per_tonne != null && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Weight charge ({secondWeighNetTonnes?.toFixed(3)} t × £{selectedTransaction.price_per_tonne.toFixed(2)})</span>
                      <span className="font-medium">{fmtPrice(secondWeighWeightCharge)}</span>
                    </div>
                  )}
                  {(selectedTransaction.additional_items_total ?? 0) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Additional items</span>
                      <span className="font-medium">£{(selectedTransaction.additional_items_total ?? 0).toFixed(2)}</span>
                    </div>
                  )}
                  {secondWeighTotal != null && (
                    <div className="flex justify-between pt-1 border-t border-border font-bold">
                      <span>Total</span>
                      <span>{fmtPrice(secondWeighTotal)}</span>
                    </div>
                  )}
                </div>
              )}

              <WeighbridgeAttachments transactionId={selectedTransaction.id} />

              <Button onClick={() => secondWeighMutation.mutate()} disabled={!secondWeighKg || secondWeighMutation.isPending} className="w-full">
                {secondWeighMutation.isPending ? "Recording..." : "Complete Transaction"}
              </Button>

            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Transaction Log */}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsContent value="yard" className="mt-4"><WeighOneYard todayTickets={todayTickets} tickets={transactions} jobs={banksmanJobs as LinkedBanksmanJob[]} onTicket={id => { const ticket = transactions.find(t => t.id === id); if (ticket) { setSelectedTransaction(ticket); setTicketDialogOpen(true); } }} onWeighOut={id => { const ticket = transactions.find(t => t.id === id); if (ticket) { setSelectedTransaction(ticket); setSecondWeighDialogOpen(true); } }} onEdit={id => { const ticket = transactions.find(t => t.id === id); if (ticket) { setTicketDialogOpen(false); openEdit(ticket); } }} /></TabsContent>
        <TabsContent value="tickets" className="mt-4"><CombinedTicketList tablet={tablet} banksmanJobs={banksmanJobs as LinkedBanksmanJob[]} /></TabsContent>
        <TabsContent value="alerts" className="mt-4"><BanksmanAlertsPanel /></TabsContent>
        <TabsContent value="log" className="mt-4">
          <Card className="border-border/50">
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input placeholder="Search ticket, vehicle, customer..." className="pl-9" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
                </div>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-[160px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="first_weigh">First Weigh</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="voided">Voided</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {isLoading ? (
                <div className="p-8 text-center text-muted-foreground">Loading...</div>
              ) : filtered.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground">No transactions found</div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ticket</TableHead>
                        <TableHead>Vehicle</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Job Type</TableHead>

                        <TableHead>Waste</TableHead>
                        <TableHead className="text-right">Gross (t)</TableHead>
                        <TableHead className="text-right">Tare (t)</TableHead>
                        <TableHead className="text-right">Net (t)</TableHead>
                        <TableHead className="text-right">£/t</TableHead>
                        <TableHead className="text-right">Total (£)</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filtered.map((t) => {
                        const cfg = STATUS_CONFIG[t.status];
                        return (
                          <TableRow key={t.id} title="Double-click to edit" className="cursor-pointer select-none hover:bg-muted/40" onClick={() => { if (logRowTimer.current) window.clearTimeout(logRowTimer.current); logRowTimer.current = window.setTimeout(() => { setSelectedTransaction(t); setTicketDialogOpen(true); }, 250); }} onDoubleClick={() => { if (logRowTimer.current) { window.clearTimeout(logRowTimer.current); logRowTimer.current = null; } setTicketDialogOpen(false); openEdit(t); }}>
                            <TableCell className="whitespace-nowrap font-mono font-medium">
                              {t.ticket_number}
                              {isTestRecord(t) && <span className="ml-1 inline-flex align-middle"><TestBadge /></span>}
                            </TableCell>


                            <TableCell className="reg-plate">{t.vehicle_reg}</TableCell>
                            <TableCell>{t.customer ?? "-"}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs">
                              {jobTypeLabel(t.job_type)}
                              {t.linked_job_number && (
                                <span className="ml-1 text-muted-foreground font-mono">#{t.linked_job_number}</span>
                              )}
                            </TableCell>

                            <TableCell className="max-w-[120px] truncate">{t.waste_description ?? "-"}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmtWeight(t.gross_weight_kg)}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmtWeight(t.tare_weight_kg)}</TableCell>
                            <TableCell className="text-right tabular-nums font-bold">{fmtWeight(t.net_weight_kg)}</TableCell>
                            <TableCell className="text-right tabular-nums">{t.price_per_tonne != null ? t.price_per_tonne.toFixed(2) : "-"}</TableCell>
                            <TableCell className="text-right tabular-nums font-bold">{hasWeighbridgePricing(t.job_type) ? fmtPrice(t.total_price) : "—"}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className={cfg.color}>{cfg.label}</Badge>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                              {t.first_weigh_at ? format(new Date(t.first_weigh_at), "dd/MM/yy HH:mm") : "-"}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1">
                                {t.status === "first_weigh" && (
                                  <>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      className="h-7 w-7"
                                      title="2nd Weigh"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedTransaction(t);
                                        setSecondWeighDialogOpen(true);
                                      }}
                                    >
                                      <ArrowDownUp className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      className="h-7 w-7 text-destructive"
                                      title="Void"
                                      onClick={(e) => { e.stopPropagation(); voidMutation.mutate(t.id); }}
                                    >
                                      <XCircle className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                                {t.status === "completed" && (
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7"
                                    title="Print Ticket"
                                    onClick={(e) => { e.stopPropagation(); printTicket(t); }}
                                  >
                                    <Printer className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  title="View Details"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedTransaction(t);
                                    setTicketDialogOpen(true);
                                  }}
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  title="Edit"
                                  onClick={(e) => { e.stopPropagation(); openEdit(t); }}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 text-destructive"
                                  title="Delete"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openDeleteTicket(t);
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="midweigh" className="mt-4">
          <Card className="border-border/50">
            <CardContent className="p-4">
              <MidweighHistory />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="banksman" className="mt-4">
          <Tabs defaultValue="guide" className="space-y-4">
            <TabsList>
              <TabsTrigger value="guide" className="gap-2"><HardHat className="h-4 w-4" /> Setup Guide</TabsTrigger>
              <TabsTrigger value="yard-staff" className="gap-2"><Users className="h-4 w-4" /> Yard Staff</TabsTrigger>
              <TabsTrigger value="settings" className="gap-2"><Scale className="h-4 w-4" /> Settings</TabsTrigger>
            </TabsList>
            <TabsContent value="guide">
              <BanksmanAppGuide />
            </TabsContent>
            <TabsContent value="settings">
              <div className="space-y-4"><TestModeSettingsCard /><BanksmanSettings /></div>
            </TabsContent>
            <TabsContent value="yard-staff">
              <Card className="border-border/50">
                <CardContent className="p-4">
                  <YardStaffSettings />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </TabsContent>
      </Tabs>

      {/* Waste Transfer Note designer */}
      <Dialog open={wtnDialogOpen} onOpenChange={setWtnDialogOpen}>
        <DialogContent className="max-w-none w-screen h-screen sm:rounded-none overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Waste Transfer Note design</DialogTitle>
          </DialogHeader>
          <WtnTemplateEditor />
        </DialogContent>
      </Dialog>

      {/* Ticket Detail Dialog */}
      <Dialog open={ticketDialogOpen} onOpenChange={setTicketDialogOpen}>
        <DialogContent className="max-w-[540px] w-[min(540px,100vw)] h-dvh max-h-dvh inset-y-0 left-auto right-0 translate-x-0 translate-y-0 rounded-none overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">Ticket {selectedTransaction?.ticket_number}{selectedTransaction && isTestRecord(selectedTransaction) && <TestBadge />}</DialogTitle>
          </DialogHeader>
          {selectedTransaction && (
            <div className="space-y-4">
              {isTestRecord(selectedTransaction) && <TestModeBanner label="Test ticket" />}

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-muted-foreground">Vehicle:</span> <span className="reg-plate">{selectedTransaction.vehicle_reg}</span></div>
                <div><span className="text-muted-foreground">Status:</span> <Badge variant="outline" className={STATUS_CONFIG[selectedTransaction.status].color}>{STATUS_CONFIG[selectedTransaction.status].label}</Badge></div>
                <div><span className="text-muted-foreground">Customer:</span> {selectedTransaction.customer ?? "-"}</div>
                <div><span className="text-muted-foreground">Driver:</span> {selectedTransaction.driver_name ?? "-"}</div>
                <div><span className="text-muted-foreground">Site:</span> {selectedTransaction.site ?? "-"}</div>
                <div><span className="text-muted-foreground">Waste:</span> {selectedTransaction.waste_description ?? "-"}</div>
                <div><span className="text-muted-foreground">EWC:</span> {selectedTransaction.ewc_code ?? "-"}</div>
                <div><span className="text-muted-foreground">Hazardous / POPs:</span> {asClassification(selectedTransaction.waste_classification).hazardous ? "Hazardous" : "No"} / {asClassification(selectedTransaction.waste_classification).contains_pops ? "POPs" : "No"}</div>
                <div><span className="text-muted-foreground">Container:</span> {selectedTransaction.container_type ?? "-"}</div>
                <div><span className="text-muted-foreground">Vehicle type:</span> {selectedTransaction.vehicle_type ?? "-"}</div>
                <div><span className="text-muted-foreground">Physical form:</span> {selectedTransaction.physical_form ?? "-"}</div>
                <div><span className="text-muted-foreground">Carrier:</span> {selectedTransaction.carrier_name ?? "-"}</div>
                <div><span className="text-muted-foreground">Carrier reg no:</span> {selectedTransaction.carrier_registration ?? "-"}</div>
                <div><span className="text-muted-foreground">Transport:</span> {selectedTransaction.means_of_transport ?? "Road"}</div>

                <div><span className="text-muted-foreground">Operator:</span> {selectedTransaction.operator_name ?? "-"}</div>
              </div>

              <BanksmanTicketReport job={(banksmanJobs as LinkedBanksmanJob[]).find(j => j.weighbridge_transaction_id === selectedTransaction.id)} />
              {/* Weights */}
              <div className="grid grid-cols-3 gap-3 p-4 rounded-lg bg-muted/50">
                <div className="text-center">
                  <p className="text-xs text-muted-foreground">Gross</p>
                  <p className="text-lg font-bold tabular-nums">{fmtWeight(selectedTransaction.gross_weight_kg)} t</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-muted-foreground">Tare</p>
                  <p className="text-lg font-bold tabular-nums">{fmtWeight(selectedTransaction.tare_weight_kg)} t</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-muted-foreground">Net</p>
                  <p className="text-xl font-bold tabular-nums text-primary">{fmtWeight(selectedTransaction.net_weight_kg)} t</p>
                </div>
              </div>

              {/* Pricing (not used on Waste Out tickets) */}
              {hasWeighbridgePricing(selectedTransaction.job_type) && (<>
              <div className="p-3 rounded-lg border border-border space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Price per tonne</span>
                  <span>{selectedTransaction.price_per_tonne != null ? `£${selectedTransaction.price_per_tonne.toFixed(2)}` : "-"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Weight charge</span>
                  <span>{fmtPrice(selectedTransaction.weight_charge)}</span>
                </div>
                {selectedAdditionalItems.length > 0 && (
                  <>
                    <div className="pt-1 border-t border-border">
                      <p className="text-xs text-muted-foreground font-medium mb-1">Additional Items:</p>
                      {selectedAdditionalItems.map((item) => (
                        <div key={item.id} className="flex justify-between">
                          <span className="text-muted-foreground">{item.description}</span>
                          <span>£{item.cost.toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                <div className="flex justify-between pt-1 border-t border-border font-bold">
                  <span>Total</span>
                  <span>{fmtPrice(selectedTransaction.total_price)}</span>
                </div>
              </div>
              </>)}
              {hasWeighbridgePricing(selectedTransaction.job_type) && (
              <WeighOnePaymentPanel
                transaction={selectedTransaction as any}
                onSaved={(patch) => setSelectedTransaction({ ...selectedTransaction, ...patch } as WeighbridgeTransaction)}
              />
              )}
              {hasWeighbridgePricing(selectedTransaction.job_type) && selectedTransaction.status === "completed" && !(selectedTransaction as any).payment_paid && (
                <Button variant="secondary" className="w-full gap-2" onClick={() => invoiceFromSource({ transactionId: selectedTransaction.id })}>
                  <PoundSterling className="h-4 w-4" /> Create invoice (account customer)
                </Button>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
                <div>1st Weigh: {selectedTransaction.first_weigh_at ? format(new Date(selectedTransaction.first_weigh_at), "dd/MM/yyyy HH:mm:ss") : "-"}</div>
                <div>2nd Weigh: {selectedTransaction.second_weigh_at ? format(new Date(selectedTransaction.second_weigh_at), "dd/MM/yyyy HH:mm:ss") : "-"}</div>
              </div>
              {selectedTransaction.notes && <div className="text-sm"><span className="text-muted-foreground">Notes:</span> {selectedTransaction.notes}</div>}
              <WeighbridgeAttachments transactionId={selectedTransaction.id} />
              {selectedTransaction.status === "first_weigh" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button className="w-full" onClick={() => { setTicketDialogOpen(false); setSecondWeighDialogOpen(true); }}>Weigh out</Button>
                  <Button className="w-full gap-2" variant="outline" onClick={() => { setTicketDialogOpen(false); openEdit(selectedTransaction); }}>
                    <Pencil className="h-4 w-4" /> Edit ticket details
                  </Button>
                </div>
              )}
              {selectedTransaction.status !== "completed" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button className="w-full gap-2" variant="outline" onClick={() => downloadTicket(selectedTransaction, selectedAdditionalItems, hasWeighbridgePricing(selectedTransaction.job_type))}>
                    <Download className="h-4 w-4" /> Download PDF
                  </Button>
                  <Button className="w-full gap-2" variant="outline" onClick={() => printTicket(selectedTransaction, selectedAdditionalItems, hasWeighbridgePricing(selectedTransaction.job_type))}>
                    <Printer className="h-4 w-4" /> Print ticket
                  </Button>
                </div>
              )}
              <Button className="w-full gap-2" variant="outline" onClick={() => duplicateTicket(selectedTransaction)}>
                <Copy className="h-4 w-4" /> Duplicate ticket
              </Button>
              {selectedTransaction.status !== "completed" && (
                <TicketCertificateButton className="w-full gap-2" ticket={certificateTicketFor(selectedTransaction)} />
              )}
              {selectedTransaction.status === "completed" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button className="w-full gap-2" variant="outline" onClick={() => downloadTicket(selectedTransaction, selectedAdditionalItems, hasWeighbridgePricing(selectedTransaction.job_type))}>
                    <Download className="h-4 w-4" /> Download ticket (PDF)
                  </Button>
                  <TicketCertificateButton className="w-full gap-2" ticket={certificateTicketFor(selectedTransaction)} />
                </div>
              )}
              {selectedTransaction.status === "completed" && !hasWeighbridgePricing(selectedTransaction.job_type) && (
                <Button className="w-full gap-2" onClick={() => printTicket(selectedTransaction, selectedAdditionalItems, false)}>
                  <Printer className="h-4 w-4" /> Print double ticket (customer + office copy)
                </Button>
              )}
              {selectedTransaction.status === "completed" && hasWeighbridgePricing(selectedTransaction.job_type) && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button className="w-full gap-2" variant="outline" onClick={() => printTicket(selectedTransaction, selectedAdditionalItems, false)}>
                    <Printer className="h-4 w-4" /> Without prices
                  </Button>
                  <Button className="w-full gap-2" variant="outline" onClick={() => printTicket(selectedTransaction, selectedAdditionalItems, true)}>
                    <Printer className="h-4 w-4" /> With prices
                  </Button>
                </div>
              )}
              <Button
                variant="outline"
                className="w-full gap-2 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                onClick={() => openDeleteTicket(selectedTransaction)}
              >
                <Trash2 className="h-4 w-4" /> Delete ticket
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Waste Types Settings Dialog */}
      <Dialog open={wasteTypesDialogOpen} onOpenChange={setWasteTypesDialogOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Waste Types & Pricing</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Existing waste types */}
            {wasteTypes.length > 0 && (
              <div className="space-y-2">
                {wasteTypes.map((wt) => (
                  <div key={wt.id} className="flex items-center gap-2 p-2 rounded-lg bg-muted/50">
                    <div className="flex-1 min-w-0">
                      <p className="flex items-center gap-2 font-medium text-sm"><WasteRefFor name={wt.waste_type} ewc={wt.ewc_code} source="weighone" direction="incoming" /><span className="truncate">{wt.waste_type}</span></p>
                      {wt.ewc_code && <p className="text-xs text-muted-foreground">EWC: {formatEwc(wt.ewc_code)}</p>}
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-xs text-muted-foreground">£/t:</span>
                      <Input
                        type="number"
                        className="w-24 h-8 text-sm"
                        value={wt.price_per_tonne}
                        onChange={(e) => updateWasteTypeMutation.mutate({ id: wt.id, price_per_tonne: parseFloat(e.target.value) || 0 })}
                      />
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive shrink-0"
                      onClick={() => deleteWasteTypeMutation.mutate(wt.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {/* Add new waste type */}
            <div className="border-t border-border pt-4 space-y-3">
              <p className="text-sm font-medium">Add New Waste Type</p>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <WasteStreamPicker
                    value={newWasteType.waste_type}
                    ewc={newWasteType.ewc_code}
                    only="incoming"
                    onChange={(s) => setNewWasteType(p => ({ ...p, waste_type: s.name, ewc_code: s.ewc ?? "" }))}
                  />
                </div>
                <Input
                  type="number"
                  placeholder="£/tonne"
                  value={newWasteType.price_per_tonne}
                  onChange={(e) => setNewWasteType(p => ({ ...p, price_per_tonne: e.target.value }))}
                />
              </div>
              <Button
                size="sm"
                className="w-full gap-1"
                disabled={!newWasteType.waste_type || wasteTypes.some(w => w.waste_type === newWasteType.waste_type) || addWasteTypeMutation.isPending}
                onClick={() => addWasteTypeMutation.mutate()}
              >
                <Plus className="h-4 w-4" /> Add Waste Type
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {/* Vehicles & Customers CMS Dialog */}
      <Dialog open={cmsDialogOpen} onOpenChange={setCmsDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Vehicles & Customers</DialogTitle>
          </DialogHeader>
          <WeighOneCMS />
        </DialogContent>
      </Dialog>

      {/* Prices & Rates settings */}
      <Dialog open={ratesDialogOpen} onOpenChange={setRatesDialogOpen}>
        <DialogContent className="max-w-5xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Prices & Rates</DialogTitle>
          </DialogHeader>
          <WeighbridgeRatesSettings />
        </DialogContent>
      </Dialog>


      {/* Ticket complete — offer Download / Print now / Close */}
      <Dialog open={!!completedTicket} onOpenChange={(o) => { if (!o) setCompletedTicket(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ticket {completedTicket?.ticket.ticket_number} complete</DialogTitle>
          </DialogHeader>
          {completedTicket && (
            <p className="text-sm text-muted-foreground">
              Net weight {fmtWeight(completedTicket.ticket.net_weight_kg)} t · {completedTicket.ticket.vehicle_reg}
            </p>
          )}
          <div className="grid gap-2 sm:grid-cols-4">
            <Button
              variant="outline"
              className="gap-2"
              disabled={downloadingTicket}
              onClick={async () => {
                if (!completedTicket) return;
                setDownloadingTicket(true);
                await downloadTicket(completedTicket.ticket, completedTicket.items, hasWeighbridgePricing(completedTicket.ticket.job_type));
                setDownloadingTicket(false);
              }}
            >
              <Download className="h-4 w-4" /> {downloadingTicket ? "Preparing…" : "Download"}
            </Button>
            {completedTicket && <TicketCertificateButton className="w-full gap-2" ticket={certificateTicketFor(completedTicket.ticket)} />}
            <Button
              className="gap-2"
              onClick={() => completedTicket && printTicket(completedTicket.ticket, completedTicket.items, hasWeighbridgePricing(completedTicket.ticket.job_type))}
            >
              <Printer className="h-4 w-4" /> Print now
            </Button>
            <Button variant="ghost" onClick={() => setCompletedTicket(null)}>Close</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete ticket — double check before it goes */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && closeDeleteTicket()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete ticket {deleteTarget?.ticket_number}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                {deleteTarget && (
                  <p className="font-medium text-foreground">
                    {deleteTarget.vehicle_reg}
                    {deleteTarget.customer ? ` · ${deleteTarget.customer}` : ""}
                    {deleteTarget.net_weight_kg != null ? ` · ${fmtWeight(deleteTarget.net_weight_kg)} t` : ""}
                    {deleteTarget.status === "completed" ? " · Completed" : deleteTarget.status === "voided" ? " · Voided" : " · First weigh only"}
                  </p>
                )}
                {deletePlan?.blocked ? (
                  <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-destructive">{deletePlan.blocked}</p>
                ) : (
                  <ul className="space-y-1">
                    {deletePlan?.consequences.map((c) => (
                      <li key={c} className="flex gap-2"><span aria-hidden>•</span><span>{c}</span></li>
                    ))}
                  </ul>
                )}
                {deleteLinksUnknown && !deletePlan?.blocked && (
                  <p className="text-xs">Linked records could not be checked — the delete may be refused if this ticket is on an invoice.</p>
                )}
                {!deletePlan?.blocked && (
                  <label className="flex items-start gap-2 pt-1 text-sm text-foreground">
                    <Checkbox
                      className="mt-0.5"
                      checked={deleteConfirmed}
                      onCheckedChange={(v) => setDeleteConfirmed(v === true)}
                    />
                    <span>I am sure — this ticket cannot be recovered.</span>
                  </label>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteTicketMutation.isPending}>Keep ticket</AlertDialogCancel>
            {!deletePlan?.blocked && (
              <AlertDialogAction
                className={cn(buttonVariants({ variant: "destructive" }))}
                disabled={!deleteConfirmed || deleteTicketMutation.isPending}
                onClick={() => deleteTicketMutation.mutate({ id: deleteTarget?.id ?? "", links: deleteLinks ?? {} })}
              >
                {deleteTicketMutation.isPending ? "Deleting…" : `Delete ticket ${deleteTarget?.ticket_number}`}
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default WeighOnePage;
