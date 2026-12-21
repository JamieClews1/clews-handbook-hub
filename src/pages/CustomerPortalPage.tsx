import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ArrowLeft, CalendarCheck, Eye, FileCheck, FileText, HelpCircle, LayoutDashboard, LogOut, Receipt, Shield, KeyRound } from "lucide-react";
import w1Logo from "@/assets/w1-logo.png";
import { CustomerPortalLogin } from "@/components/customer-portal/CustomerPortalLogin";
import { CustomerPortalProfile } from "@/components/customer-portal/CustomerPortalProfile";
import { StaciReportsDashboard } from "@/components/staci/StaciReportsDashboard";
import { CustomerPortalInvoices } from "@/components/customer-portal/CustomerPortalInvoices";
import { CustomerPortalOverview } from "@/components/customer-portal/CustomerPortalOverview";
import { CustomerPortalBookings } from "@/components/customer-portal/CustomerPortalBookings";
import { CustomerPortalPods } from "@/components/customer-portal/CustomerPortalPods";
import { CustomerPortalSharedFiles } from "@/components/customer-portal/CustomerPortalSharedFiles";
import { CustomerPortalReports } from "@/components/customer-portal/CustomerPortalReports";
import { CustomerPortalPORequests } from "@/components/customer-portal/CustomerPortalPORequests";
import { CustomerPortalHelp } from "@/components/customer-portal/CustomerPortalHelp";
import { useCustomerPortalData } from "@/hooks/useCustomerPortalData";
import { ALL_PORTAL_SITES } from "@/lib/customer-portal";
import { PortalLoading, PortalPageTitle } from "@/components/customer-portal/PortalStates";

type PortalMembership = { id: string; customer_id: string; contact_id: string | null; customers: Customer };
type Customer = { id: string; customer_name: string; customer_code: string; is_broker?: boolean | null };

const NAV = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "bookings", label: "Bookings", icon: CalendarCheck },
  { key: "invoices", label: "Invoices", icon: Receipt },
  { key: "documents", label: "Documents", icon: FileCheck },
  { key: "reports", label: "Reports", icon: FileText },
];
const SECTIONS = new Set([...NAV.map((item) => item.key), "help", "po"]);

const CustomerPortalPage = () => {
  const { user, isAdmin: realIsAdmin, loading, signOut } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewAsId = realIsAdmin ? searchParams.get("viewAs") : null;
  const isAdmin = realIsAdmin && !viewAsId;
  const [viewAsName, setViewAsName] = useState("");
  const [membership, setMembership] = useState<PortalMembership | null>(null);
  const [loadingMembership, setLoadingMembership] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [accessibleSiteIds, setAccessibleSiteIds] = useState<string[]>([]);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountOnPassword, setAccountOnPassword] = useState(false);
  // Keyed on the person, not the session object: renewing a sign-in (hourly, or after a password change) must not reload the portal.
  const userId = user?.id ?? null;

  useEffect(() => {
    const load = async () => {
      if (!userId) { setMembership(null); setLoadingMembership(false); return; }
      setLoadingMembership(true);
      setLoadError(null);
      try {
        if (isAdmin) {
          const allCustomers: Customer[] = [];
          const pageSize = 1000;
          for (let from = 0; ; from += pageSize) {
            const { data, error } = await supabase.from("customers").select("id, customer_name, customer_code, is_broker").order("customer_name").order("id").range(from, from + pageSize - 1);
            if (error) throw error;
            allCustomers.push(...(data ?? []));
            if (!data || data.length < pageSize) break;
          }
          setCustomers(allCustomers);
          return;
        }
        const { data, error } = await supabase.from("customer_portal_memberships").select("id, customer_id, contact_id, customers(id, customer_name, customer_code, is_broker)").eq(viewAsId ? "id" : "user_id", viewAsId ?? userId).maybeSingle();
        if (error) throw error;
        if (viewAsId && data) {
          await supabase.from("portal_view_as_log").insert({ admin_user_id: userId, membership_id: viewAsId, customer_id: data.customer_id } as never);
          if (data.contact_id) {
            const { data: contact } = await supabase.from("customer_contacts").select("full_name").eq("id", data.contact_id).maybeSingle();
            setViewAsName(contact?.full_name || "");
          }
        }
        if (data) {
          const typed = data as unknown as PortalMembership;
          setMembership(typed);
          if (typed.customers.is_broker) {
            const { data: sites, error: sitesError } = await supabase.from("customer_sites").select("id").eq("customer_id", typed.customer_id);
            if (sitesError) throw sitesError;
            setAccessibleSiteIds((sites ?? []).map((site) => site.id));
          } else {
            const ids = new Set<string>();
            const { data: explicit } = await supabase.from("customer_portal_site_access").select("site_id").eq("membership_id", typed.id);
            (explicit ?? []).forEach((access) => ids.add(access.site_id));
            if (typed.contact_id) {
              const { data: owned } = await supabase.from("customer_sites").select("id").eq("customer_id", typed.customer_id).eq("owner_contact_id", typed.contact_id);
              (owned ?? []).forEach((site) => ids.add(site.id));
            }
            setAccessibleSiteIds(Array.from(ids));
          }
        }
      } catch {
        setLoadError("We couldn't load your portal. This is usually a brief connection problem — please try again.");
      } finally { setLoadingMembership(false); }
    };
    void load();
  }, [userId, isAdmin, viewAsId, reloadTick]);

  const selectedCustomerId = isAdmin ? searchParams.get("customer") ?? customers[0]?.id ?? null : membership?.customer_id ?? null;
  const currentCustomer = isAdmin ? customers.find((customer) => customer.id === selectedCustomerId) : membership?.customers;
  const selectedSiteId = searchParams.get("site") ?? ALL_PORTAL_SITES;
  const portalData = useCustomerPortalData(currentCustomer?.id, isAdmin ? undefined : accessibleSiteIds, selectedSiteId);
  const requestedSection = searchParams.get("section") ?? "overview";
  const section = SECTIONS.has(requestedSection) ? requestedSection : "overview";
  const readOnly = !!viewAsId;
  const isStaciCustomer = currentCustomer?.customer_name.toLowerCase().includes("staci") ?? false;

  useEffect(() => {
    if (isAdmin && customers.length && !searchParams.get("customer")) {
      setSearchParams((current) => { const next = new URLSearchParams(current); next.set("customer", customers[0].id); return next; }, { replace: true });
    }
  }, [isAdmin, customers, searchParams, setSearchParams]);
  useEffect(() => {
    if (selectedSiteId !== ALL_PORTAL_SITES && portalData.data.sites.length && !portalData.data.sites.some((site) => site.id === selectedSiteId)) {
      setSearchParams((current) => { const next = new URLSearchParams(current); next.delete("site"); return next; }, { replace: true });
    }
  }, [selectedSiteId, portalData.data.sites, setSearchParams]);

  const updateParams = (changes: Record<string, string | null>, replace = false) => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(changes)) value == null || value === "" ? next.delete(key) : next.set(key, value);
    return next;
  }, { replace });
  const navigate = (nextSection: string, extra: Record<string, string> = {}) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      nextSection === "overview" ? next.delete("section") : next.set("section", nextSection);
      for (const key of ["book", "edit", "container", "service", "filter", "invoice", "about", "ask", "assistant"]) next.delete(key);
      if (nextSection !== "reports") next.delete("report");
      for (const [key, value] of Object.entries(extra)) next.set(key, value);
      return next;
    });
  };
  const selectSite = (siteId: string) => updateParams({ site: siteId === ALL_PORTAL_SITES ? null : siteId, invoice: null, invoicePage: null, book: null, edit: null });
  const askAbout = (reference: string) => navigate("help", { about: reference });

  const handleLogout = async () => {
    if (viewAsId) { window.close(); window.location.href = "/admin/customers"; return; }
    await signOut();
    setMembership(null);
    setCustomers([]);
  };

  if (!loading && !user) return <CustomerPortalLogin onLoginSuccess={() => {}} />;
  if (loading || loadingMembership) return <div className="brand-v2 min-h-screen p-6"><div className="mx-auto max-w-screen-2xl py-8"><PortalLoading rows={7} label="Loading your portal" /></div></div>;
  if (loadError) return <div className="brand-v2 flex min-h-screen items-center justify-center p-4"><Card className="max-w-md"><CardContent className="p-6 text-center"><p className="font-semibold">Something went wrong</p><p className="mt-2 text-sm text-muted-foreground">{loadError}</p><div className="mt-5 flex justify-center gap-2"><Button onClick={() => setReloadTick((tick) => tick + 1)}>Try again</Button><Button variant="outline" onClick={handleLogout}>Sign out</Button></div></CardContent></Card></div>;
  if (!isAdmin && !membership) return <div className="brand-v2 flex min-h-screen items-center justify-center p-4"><Card className="max-w-md"><CardContent className="p-6 text-center"><h1 className="text-xl font-semibold">Access not linked</h1><p className="mt-2 text-sm text-muted-foreground">Your account is not linked to a customer portal. Please contact your account manager.</p><Button className="mt-5" onClick={handleLogout}>Sign out</Button></CardContent></Card></div>;
  if (!currentCustomer) return <div className="brand-v2 min-h-screen p-6"><PortalLoading rows={5} label="Loading the customer account" /></div>;

  const initials = currentCustomer.customer_name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  const shared = { customerId: currentCustomer.id, customerName: currentCustomer.customer_name, data: portalData.data, isLoading: portalData.isLoading, error: portalData.error, onRetry: () => portalData.refetch(), onSaved: () => portalData.refetch() };

  return (
    <div className="brand-v2 min-h-screen">
      {viewAsId && <div className="sticky top-0 z-[60] flex flex-col gap-2 border-b bg-accent px-4 py-2 text-sm sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2 font-medium"><Eye className="h-4 w-4" /> Viewing as {viewAsName || "customer contact"} ({currentCustomer.customer_name}) — view only</span><Button size="sm" variant="outline" onClick={handleLogout}>Exit view</Button></div>}
      <header className="sticky top-0 z-50 border-b bg-card">
        <div className="mx-auto flex h-[72px] max-w-screen-2xl items-center gap-3 px-4 sm:px-6">
          <Link to="/my-portal" aria-label="WasteOne customer portal home"><img src={w1Logo} alt="WasteOne" className="h-9 w-auto" /></Link>
          <nav className="ml-4 hidden items-center gap-1 lg:flex" aria-label="Customer portal sections">{NAV.map((item) => <Button key={item.key} variant="ghost" className={section === item.key ? "portal-nav-active" : ""} onClick={() => navigate(item.key)}>{item.label}</Button>)}</nav>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden max-w-48 truncate text-sm font-semibold xl:block">{currentCustomer.customer_name}</span>
            {isAdmin && <span className="hidden items-center gap-1 text-sm text-muted-foreground sm:flex"><Shield className="h-4 w-4" /> Admin</span>}
            <Select value={selectedSiteId} onValueChange={selectSite}><SelectTrigger className="w-[150px] sm:w-[210px]" aria-label="Site"><SelectValue placeholder="All sites" /></SelectTrigger><SelectContent><SelectItem value={ALL_PORTAL_SITES}>All sites</SelectItem>{portalData.data.sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.site_name}</SelectItem>)}</SelectContent></Select>
            <Button variant="ghost" className="hidden sm:inline-flex" onClick={() => navigate("help")}><HelpCircle className="h-4 w-4" /> Help</Button>
            <DropdownMenu><DropdownMenuTrigger asChild><Button variant="secondary" size="icon" className="rounded-full" aria-label="Account menu">{initials}</Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuLabel><span className="block">{currentCustomer.customer_name}</span><span className="mt-1 block text-xs font-normal text-muted-foreground">{user?.email}</span></DropdownMenuLabel><DropdownMenuSeparator />{!isAdmin && !viewAsId && <><DropdownMenuItem onSelect={() => { setAccountOnPassword(false); setAccountOpen(true); }}>Account details</DropdownMenuItem><DropdownMenuItem onSelect={() => { setAccountOnPassword(true); setAccountOpen(true); }}><KeyRound className="h-4 w-4" /> Change password</DropdownMenuItem></>}{viewAsId && <><DropdownMenuItem disabled>Account details</DropdownMenuItem><DropdownMenuItem disabled><KeyRound className="h-4 w-4" /> Change password</DropdownMenuItem><p className="max-w-56 px-2 pb-1.5 text-xs text-muted-foreground">Only the customer can use these, when signed in themselves.</p><DropdownMenuSeparator /></>}{isAdmin && <DropdownMenuItem asChild><Link to="/admin"><ArrowLeft className="h-4 w-4" /> Back to admin</Link></DropdownMenuItem>}<DropdownMenuItem onSelect={handleLogout}><LogOut className="h-4 w-4" /> {viewAsId ? "Exit view" : "Sign out"}</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
          </div>
        </div>
      </header>
      {!isAdmin && !viewAsId && <CustomerPortalProfile userEmail={user?.email || ""} customerName={currentCustomer.customer_name} managedSites={portalData.data.sites} open={accountOpen} onOpenChange={setAccountOpen} startOnPassword={accountOnPassword} hideTrigger />}
      <main className="mx-auto max-w-screen-2xl px-4 pb-28 pt-7 sm:px-6 sm:pb-10">
        {isAdmin && <div className="mb-6 max-w-sm"><Select value={selectedCustomerId ?? ""} onValueChange={(value) => updateParams({ customer: value, site: null, invoice: null })}><SelectTrigger aria-label="Customer"><SelectValue placeholder="Select customer" /></SelectTrigger><SelectContent>{customers.map((customer) => <SelectItem key={customer.id} value={customer.id}>{customer.customer_name}{customer.is_broker ? " (Broker)" : ""}</SelectItem>)}</SelectContent></Select></div>}
        {section === "overview" && <CustomerPortalOverview {...shared} selectedSiteId={selectedSiteId} onNavigate={navigate} readOnly={readOnly} />}
        {section === "bookings" && <fieldset disabled={readOnly} className="contents"><CustomerPortalBookings {...shared} onAskAbout={askAbout} readOnly={readOnly} /></fieldset>}
        {section === "invoices" && <CustomerPortalInvoices customerName={currentCustomer.customer_name} invoices={portalData.data.invoices} jobs={portalData.data.jobs} sites={portalData.data.selectedSites} isLoading={portalData.isLoading} error={portalData.error} onRetry={() => portalData.refetch()} onAskAbout={askAbout} />}
        {section === "documents" && <div className="space-y-10"><PortalPageTitle title="Documents" description="Shared files, proof of delivery, waste transfer notes and weighbridge tickets" /><CustomerPortalSharedFiles customerId={currentCustomer.id} customerName={currentCustomer.customer_name} canManage={isAdmin} /><CustomerPortalPods jobs={portalData.data.reportJobs} sites={portalData.data.selectedSites} isLoading={portalData.isLoading} error={portalData.error} onRetry={() => portalData.refetch()} /></div>}
        {section === "reports" && (isStaciCustomer ? <StaciReportsDashboard customerId={currentCustomer.id} customerName={currentCustomer.customer_name} isPortalView={!isAdmin} /> : <CustomerPortalReports {...shared} selectedSiteId={selectedSiteId} onOpenInvoice={(invoice) => navigate("invoices", { invoice })} onSelectSite={selectSite} />)}
        {section === "po" && <fieldset disabled={readOnly} className="contents"><CustomerPortalPORequests customerId={currentCustomer.id} customerName={currentCustomer.customer_name} jobs={portalData.data.reportJobs} sites={portalData.data.selectedSites} isLoading={portalData.isLoading} error={portalData.error} onRetry={() => portalData.refetch()} onSaved={() => portalData.refetch()} onClose={() => navigate("overview")} /></fieldset>}
        {section === "help" && <CustomerPortalHelp customerId={currentCustomer.id} customerName={currentCustomer.customer_name} selectedSiteId={selectedSiteId} reference={searchParams.get("about")} initialQuestion={searchParams.get("ask") ?? undefined} readOnly={readOnly} />}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Customer portal sections">{NAV.map((item) => <button key={item.key} className={`flex min-h-16 flex-col items-center justify-center gap-1 px-1 text-xs font-medium ${section === item.key ? "portal-nav-active" : ""}`} onClick={() => navigate(item.key)}><item.icon className="h-5 w-5" /><span>{item.label}</span></button>)}</nav>
      <Button variant="ghost" size="icon" className="fixed bottom-20 right-4 z-40 rounded-full border bg-card sm:hidden" aria-label="Help" onClick={() => navigate("help")}><HelpCircle className="h-5 w-5" /></Button>
    </div>
  );
};

export default CustomerPortalPage;
