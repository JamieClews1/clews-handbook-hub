import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, FileText, DollarSign, Mail, Building2, LogOut, Shield, Package, CalendarCheck, Fuel, ClipboardList, FileCheck, Eye, Receipt } from "lucide-react";
import w1Logo from "@/assets/w1-logo.png";
import { CustomerPortalSiteReport } from "@/components/customer-portal/CustomerPortalSiteReport";
import { CustomerPortalRebateReport } from "@/components/customer-portal/CustomerPortalRebateReport";
import { CustomerPortalContactForm } from "@/components/customer-portal/CustomerPortalContactForm";
import { CustomerPortalLogin } from "@/components/customer-portal/CustomerPortalLogin";
import { CustomerPortalProfile } from "@/components/customer-portal/CustomerPortalProfile";
import { StaciReportsDashboard } from "@/components/staci/StaciReportsDashboard";
import { CustomerPortalServices } from "@/components/customer-portal/CustomerPortalServices";
import { CustomerPortalFuelSurcharges } from "@/components/customer-portal/CustomerPortalFuelSurcharges";
import { CustomerPortalPORequests } from "@/components/customer-portal/CustomerPortalPORequests";
import { CustomerPortalPods } from "@/components/customer-portal/CustomerPortalPods";
import { CustomerPortalInvoices } from "@/components/customer-portal/CustomerPortalInvoices";

type PortalMembership = {
  id: string;
  customer_id: string;
  contact_id: string | null;
  customers: {
    id: string;
    customer_name: string;
    customer_code: string;
    is_broker?: boolean | null;
  };
};

type Customer = {
  id: string;
  customer_name: string;
  customer_code: string;
  is_broker?: boolean | null;
};

type PortalSite = { id: string; site_name: string; broker_subclient: string | null };

const ALL_SUBCLIENTS = "__all__";
const ALL_SITES = "__all_sites__";

const CustomerPortalPage = () => {
  const { user, isAdmin: realIsAdmin, loading, signOut } = useAuth();
  const viewAsId = realIsAdmin ? new URLSearchParams(window.location.search).get("viewAs") : null;
  const isAdmin = realIsAdmin && !viewAsId;
  const [viewAsName, setViewAsName] = useState<string>("");
  const [membership, setMembership] = useState<PortalMembership | null>(null);
  const [loadingMembership, setLoadingMembership] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [accessibleSites, setAccessibleSites] = useState<PortalSite[]>([]);
  const [accessibleSiteIds, setAccessibleSiteIds] = useState<string[]>([]);
  const [adminBrokerSites, setAdminBrokerSites] = useState<PortalSite[]>([]);
  const [selectedSubclient, setSelectedSubclient] = useState<string>(ALL_SUBCLIENTS);
  const [selectedBrokerSiteId, setSelectedBrokerSiteId] = useState<string>(ALL_SITES);

  useEffect(() => {
    const loadData = async () => {
      if (!user) {
        setMembership(null);
        setLoadingMembership(false);
        return;
      }

      setLoadingMembership(true);
      setLoadError(null);

      try {
        // If admin, load all customers for selection
        if (isAdmin) {
          const { data: customersData, error: customersError } = await supabase
            .from("customers")
            .select("id, customer_name, customer_code, is_broker")
            .order("customer_name");

          if (customersError) throw customersError;

          if (customersData && customersData.length > 0) {
            setCustomers(customersData);
            setSelectedCustomerId(customersData[0].id);
          }
          return;
        }

        // For non-admins, check membership
        const { data, error } = await supabase
          .from("customer_portal_memberships")
          .select(`
            id,
            customer_id,
            contact_id,
            customers (
              id,
              customer_name,
              customer_code,
              is_broker
            )
          `)
          .eq(viewAsId ? "id" : "user_id", viewAsId ?? user.id)
          .maybeSingle();

        if (error) throw error;

        if (viewAsId && data) {
          await supabase.from("portal_view_as_log").insert({
            admin_user_id: user.id,
            membership_id: viewAsId,
            customer_id: data.customer_id,
          } as never);
          if (data.contact_id) {
            const { data: c } = await supabase.from("customer_contacts").select("full_name").eq("id", data.contact_id).maybeSingle();
            setViewAsName((c as { full_name?: string } | null)?.full_name || "");
          }
        }

        if (data) {
          setMembership(data as unknown as PortalMembership);
          const isBroker = !!(data as any).customers?.is_broker;

          if (isBroker) {
            const { data: brokerSitesData } = await supabase
              .from("customer_sites")
              .select("id, site_name, broker_subclient")
              .eq("customer_id", data.customer_id)
              .order("site_name");

            const sitesArr = (brokerSitesData ?? []) as PortalSite[];
            setAccessibleSites(sitesArr);
            setAccessibleSiteIds(sitesArr.map((site) => site.id));
          } else {
            // Non-broker: explicit site access + owner contact
            const siteIdSet = new Set<string>();
            const { data: explicitAccess } = await supabase
              .from("customer_portal_site_access")
              .select("site_id")
              .eq("membership_id", data.id);
            (explicitAccess ?? []).forEach(a => siteIdSet.add(a.site_id));

            if (data.contact_id) {
              const { data: ownerSites } = await supabase
                .from("customer_sites")
                .select("id")
                .eq("customer_id", data.customer_id)
                .eq("owner_contact_id", data.contact_id);
              (ownerSites ?? []).forEach(s => siteIdSet.add(s.id));
            }

            const siteIdArray = Array.from(siteIdSet);
            setAccessibleSiteIds(siteIdArray);

            if (siteIdArray.length > 0) {
              const { data: sitesData } = await supabase
                .from("customer_sites")
                .select("id, site_name, broker_subclient")
                .in("id", siteIdArray);
              setAccessibleSites((sitesData ?? []) as PortalSite[]);
            } else {
              setAccessibleSites([]);
            }
          }
        }
      } catch (err) {
        console.error("Portal load failed:", err);
        setLoadError("We couldn't load your portal. This is usually a brief connection problem — please try again.");
      } finally {
        setLoadingMembership(false);
      }
    };

    loadData();
  }, [user, isAdmin, viewAsId, reloadTick]);

  // For admin viewing a broker customer, load broker's sites for the dropdown
  useEffect(() => {
    const loadAdminBrokerSites = async () => {
      const cust = customers.find(c => c.id === selectedCustomerId);
      if (!isAdmin || !cust?.is_broker || !selectedCustomerId) {
        setAdminBrokerSites([]);
        return;
      }
      const { data } = await supabase
        .from("customer_sites")
        .select("id, site_name, broker_subclient")
        .eq("customer_id", selectedCustomerId)
        .order("site_name");
      setAdminBrokerSites((data ?? []) as PortalSite[]);
    };
    loadAdminBrokerSites();
    setSelectedSubclient(ALL_SUBCLIENTS);
    setSelectedBrokerSiteId(ALL_SITES);
  }, [isAdmin, selectedCustomerId, customers]);

  const handleLogout = async () => {
    if (viewAsId) { window.close(); window.location.href = "/admin/customers"; return; }
    await signOut();
    setMembership(null);
    setCustomers([]);
    setSelectedCustomerId(null);
    setAccessibleSites([]);
  };

  // Show login screen if not authenticated
  if (!loading && !user) {
    return <CustomerPortalLogin onLoginSuccess={() => {}} />;
  }

  if (loading || loadingMembership) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="text-center max-w-sm">
          <p className="text-foreground font-medium mb-2">Something went wrong</p>
          <p className="text-muted-foreground text-sm mb-4">{loadError}</p>
          <div className="flex items-center justify-center gap-2">
            <Button onClick={() => setReloadTick((t) => t + 1)}>Try again</Button>
            <Button variant="outline" onClick={handleLogout}>Sign out</Button>
          </div>
        </div>
      </div>
    );
  }

  // Get customer info based on admin or regular user
  const currentCustomer = isAdmin && selectedCustomerId
    ? customers.find(c => c.id === selectedCustomerId)
    : membership?.customers;

  const currentCustomerId = isAdmin ? selectedCustomerId : membership?.customer_id;

  // Non-admin without membership
  if (!isAdmin && !membership) {
    return (
      <div className="min-h-screen bg-background">
        <header className="sticky top-0 z-50 glass border-b border-border/50">
          <div className="container mx-auto px-4 py-4">
            <div className="flex items-center justify-between">
              <Link to="/portal">
                <Button variant="ghost" size="sm" className="gap-2">
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Button>
              </Link>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" className="gap-2" onClick={handleLogout}>
                  <LogOut className="h-4 w-4" />
                  Sign out
                </Button>
                <img src={w1Logo} alt="WasteOne" className="h-10 w-auto" />
              </div>
            </div>
          </div>
        </header>
        <main className="container mx-auto px-4 py-8">
          <Card className="max-w-md mx-auto">
            <CardHeader>
              <CardTitle>Access Denied</CardTitle>
              <CardDescription>
                Your account is not linked to any customer portal. Please contact your account manager for access.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button className="w-full gap-2" onClick={handleLogout}>
                <LogOut className="h-4 w-4" />
                Sign out
              </Button>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }


  // Admin without any customers in system
  if (isAdmin && customers.length === 0) {
    return (
      <div className="min-h-screen bg-background">
        <header className="sticky top-0 z-50 glass border-b border-border/50">
          <div className="container mx-auto px-4 py-4">
            <div className="flex items-center justify-between">
              <Link to="/admin">
                <Button variant="ghost" size="sm" className="gap-2">
                  <ArrowLeft className="h-4 w-4" />
                  Admin
                </Button>
              </Link>
              <img src={w1Logo} alt="WasteOne" className="h-10 w-auto" />
            </div>
          </div>
        </header>
        <main className="container mx-auto px-4 py-8">
          <Card className="max-w-md mx-auto">
            <CardHeader>
              <CardTitle>No Customers Found</CardTitle>
              <CardDescription>
                There are no customers set up yet. Please add customers in the Admin → Customer Setup section.
              </CardDescription>
            </CardHeader>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {viewAsId && (
        <div className="sticky top-0 z-[60] bg-accent text-accent-foreground border-b border-border px-4 py-2 text-sm flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-medium">
            <Eye className="h-4 w-4" />
            Viewing as {viewAsName || "customer contact"} ({membership?.customers?.customer_name}) — view only, changes are switched off
          </span>
          <Button size="sm" variant="outline" onClick={handleLogout}>Exit view</Button>
        </div>
      )}
      <header className="sticky top-0 z-50 glass border-b border-border/50">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <img src={w1Logo} alt="WasteOne" className="h-10 w-auto" />
              {isAdmin && (
                <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium">
                  <Shield className="h-3 w-3" />
                  Admin View
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {isAdmin && (
                <Link to="/admin">
                  <Button variant="ghost" size="sm" className="gap-2">
                    <ArrowLeft className="h-4 w-4" />
                    Admin
                  </Button>
                </Link>
              )}
              {!isAdmin && !viewAsId && user && (
                <CustomerPortalProfile
                  userEmail={user.email || ""}
                  customerName={membership?.customers?.customer_name || ""}
                  managedSites={accessibleSites}
                />
              )}
              <Button variant="ghost" size="sm" className="gap-2" onClick={handleLogout}>
                <LogOut className="h-4 w-4" />
                Sign out
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="w-full px-4 py-6">
        <div className="w-full">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-6">
            <div className="flex items-center gap-4 flex-1">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-primary to-primary/80 flex items-center justify-center shadow-lg">
                <Building2 className="h-6 w-6 text-primary-foreground" />
              </div>
              <div>
                <h1 className="text-[28px] leading-9 font-bold text-foreground">Customer Portal</h1>
                <p className="text-muted-foreground text-sm">
                  {isAdmin ? "Viewing as admin" : `Welcome, ${currentCustomer?.customer_name}`}
                </p>
              </div>
            </div>
            
            {isAdmin && customers.length > 0 && (
              <Select value={selectedCustomerId || ""} onValueChange={setSelectedCustomerId}>
                <SelectTrigger className="w-[250px]">
                  <SelectValue placeholder="Select customer" />
                </SelectTrigger>
                <SelectContent>
                  {customers.map((customer) => (
                    <SelectItem key={customer.id} value={customer.id}>
                      {customer.customer_name}{customer.is_broker ? " (Broker)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {(() => {
            // Broker filter row: shows Sub-client + Site dropdowns when the
            // current customer is a broker. Filters the site set passed to all tabs.
            const brokerSitesSource: PortalSite[] = isAdmin ? adminBrokerSites : accessibleSites;
            const isBrokerView = !!currentCustomer?.is_broker && brokerSitesSource.length > 0;
            if (!isBrokerView) return null;

            const subclients = Array.from(
              new Set(
                brokerSitesSource
                  .map(s => (s.broker_subclient || "").trim())
                  .filter(s => s.length > 0)
              )
            ).sort();

            const sitesForSubclient = selectedSubclient === ALL_SUBCLIENTS
              ? brokerSitesSource
              : brokerSitesSource.filter(s => (s.broker_subclient || "").trim() === selectedSubclient);

            return (
              <div className="flex flex-col sm:flex-row gap-3 mb-6 p-4 rounded-xl border border-border bg-muted/30">
                <div className="flex-1 min-w-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Sub-client</label>
                  <Select
                    value={selectedSubclient}
                    onValueChange={(v) => {
                      setSelectedSubclient(v);
                      setSelectedBrokerSiteId(ALL_SITES);
                    }}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_SUBCLIENTS}>All sub-clients</SelectItem>
                      {subclients.map((sc) => (
                        <SelectItem key={sc} value={sc}>{sc}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex-1 min-w-0">
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Site</label>
                  <Select value={selectedBrokerSiteId} onValueChange={setSelectedBrokerSiteId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_SITES}>All sites</SelectItem>
                      {sitesForSubclient.map((s) => (
                        <SelectItem key={s.id} value={s.id}>{s.site_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            );
          })()}

          {(() => {
            const isStaciCustomer = currentCustomer?.customer_name?.toLowerCase().includes("staci");
            const fallbackTab = isStaciCustomer ? "staci-reports" : "site-reports";
            const storedTab = sessionStorage.getItem("portal-active-tab");
            const defaultTab = storedTab || fallbackTab;
            const tabCount = isStaciCustomer ? 6 : 8;

            // Compute effective site filter for child components.
            // Broker mode: derive from broker dropdowns.
            // Otherwise: existing behaviour (membership-based for non-admins, unrestricted for admins).
            const brokerSitesSource: PortalSite[] = isAdmin ? adminBrokerSites : accessibleSites;
            const isBrokerView = !!currentCustomer?.is_broker && brokerSitesSource.length > 0;
            let effectiveAccessibleSiteIds: string[] | undefined;
            if (isBrokerView) {
              if (selectedBrokerSiteId !== ALL_SITES) {
                effectiveAccessibleSiteIds = [selectedBrokerSiteId];
              } else if (selectedSubclient !== ALL_SUBCLIENTS) {
                effectiveAccessibleSiteIds = brokerSitesSource
                  .filter(s => (s.broker_subclient || "").trim() === selectedSubclient)
                  .map(s => s.id);
              } else {
                effectiveAccessibleSiteIds = brokerSitesSource.map(s => s.id);
              }
            } else {
              effectiveAccessibleSiteIds = !isAdmin ? accessibleSiteIds : undefined;
            }

            return (
            <Tabs defaultValue={defaultTab} onValueChange={(v) => sessionStorage.setItem("portal-active-tab", v)} className="space-y-6">
            <TabsList className={`grid h-auto w-full max-w-5xl gap-1 ${tabCount === 6 ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-4 sm:grid-cols-8"}`}>
              {!isStaciCustomer && (
                <TabsTrigger value="site-reports" className="flex items-center justify-center gap-2 whitespace-nowrap">
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Site Reports</span>
                  <span className="sm:hidden">Reports</span>
                </TabsTrigger>
              )}
              {!isStaciCustomer && (
                <TabsTrigger value="rebate-reports" className="flex items-center justify-center gap-2 whitespace-nowrap">
                  <DollarSign className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Rebate Reports</span>
                  <span className="sm:hidden">Rebates</span>
                </TabsTrigger>
              )}
              {!isStaciCustomer && (
                <TabsTrigger value="po-requests" className="flex items-center justify-center gap-2 whitespace-nowrap">
                  <ClipboardList className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">PO Requests</span>
                  <span className="sm:hidden">POs</span>
                </TabsTrigger>
              )}
              {isStaciCustomer && (
                <TabsTrigger value="staci-reports" className="flex items-center justify-center gap-2 whitespace-nowrap">
                  <Package className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">STACI Reports</span>
                  <span className="sm:hidden">STACI</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="invoices" className="flex items-center justify-center gap-2 whitespace-nowrap">
                <Receipt className="h-4 w-4 shrink-0" />
                <span>Invoices</span>
              </TabsTrigger>
              <TabsTrigger value="pods" className="flex items-center justify-center gap-2 whitespace-nowrap">
                <FileCheck className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">PODs</span>
                <span className="sm:hidden">PODs</span>
              </TabsTrigger>
              <TabsTrigger value="fuel-surcharges" className="flex items-center justify-center gap-2 whitespace-nowrap">
                <Fuel className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Fuel Surcharges</span>
                <span className="sm:hidden">Fuel</span>
              </TabsTrigger>
              <TabsTrigger value="bookings" className="flex items-center justify-center gap-2 whitespace-nowrap">
                <CalendarCheck className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Bookings</span>
                <span className="sm:hidden">Book</span>
              </TabsTrigger>
              <TabsTrigger value="contact" className="flex items-center justify-center gap-2 whitespace-nowrap">
                <Mail className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Contact Us</span>
                <span className="sm:hidden">Contact</span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="invoices">
              <Card>
                <CardHeader>
                  <CardTitle>Invoices</CardTitle>
                  <CardDescription>
                    Every invoice for your sites, with the invoice and its paperwork to view or print
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {currentCustomerId && currentCustomer && (
                    <CustomerPortalInvoices
                      customerId={currentCustomerId}
                      customerName={currentCustomer.customer_name}
                      accessibleSiteIds={effectiveAccessibleSiteIds}
                    />
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="pods">
              <Card>
                <CardHeader>
                  <CardTitle>Proof of Delivery</CardTitle>
                  <CardDescription>
                    Download PODs and PDA tickets for your jobs
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {currentCustomerId && currentCustomer && (
                    <CustomerPortalPods
                      customerId={currentCustomerId}
                      customerName={currentCustomer.customer_name}
                      accessibleSiteIds={effectiveAccessibleSiteIds}
                    />
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="site-reports">
              <Card>
                <CardHeader>
                  <CardTitle>Site Recycling Reports</CardTitle>
                  <CardDescription>
                    Generate recycling and waste reports for your sites
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {currentCustomerId && currentCustomer && (
                    <CustomerPortalSiteReport 
                      customerId={currentCustomerId}
                      customerName={currentCustomer.customer_name}
                      accessibleSiteIds={effectiveAccessibleSiteIds}
                      isBroker={!!currentCustomer.is_broker}
                    />
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="rebate-reports">
              <Card>
                <CardHeader>
                  <CardTitle>Rebate Reports</CardTitle>
                  <CardDescription>
                    Download rebate reports based on your site pricing
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {currentCustomerId && currentCustomer && (
                    <CustomerPortalRebateReport 
                      customerId={currentCustomerId}
                      customerName={currentCustomer.customer_name}
                      accessibleSiteIds={effectiveAccessibleSiteIds}
                    />
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="po-requests">
              <Card>
                <CardHeader>
                  <CardTitle>PO Requests</CardTitle>
                  <CardDescription>
                    Provide purchase order numbers for jobs that are missing one
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {currentCustomerId && currentCustomer && (
                    <fieldset disabled={!!viewAsId} className="contents"><CustomerPortalPORequests
                      customerId={currentCustomerId}
                      customerName={currentCustomer.customer_name}
                      accessibleSiteIds={effectiveAccessibleSiteIds}
                    /></fieldset>
                  )}
                </CardContent>
              </Card>
            </TabsContent>



            <TabsContent value="staci-reports">
              {currentCustomerId && (
                <StaciReportsDashboard
                  customerId={currentCustomerId}
                  customerName={currentCustomer?.customer_name}
                  isPortalView={!isAdmin}
                />
              )}
            </TabsContent>

            <TabsContent value="fuel-surcharges">
              {currentCustomerId && currentCustomer && (
                <CustomerPortalFuelSurcharges
                  customerId={currentCustomerId}
                  customerName={currentCustomer.customer_name}
                  accessibleSiteIds={effectiveAccessibleSiteIds}
                />
              )}
            </TabsContent>

            <TabsContent value="bookings">
              {currentCustomerId && currentCustomer && (
                <fieldset disabled={!!viewAsId} className="contents"><CustomerPortalServices
                  customerId={currentCustomerId}
                  customerName={currentCustomer.customer_name}
                  accessibleSiteIds={effectiveAccessibleSiteIds}
                /></fieldset>
              )}
            </TabsContent>

            <TabsContent value="contact">
              <Card>
                <CardHeader>
                  <CardTitle>Contact Customer Service</CardTitle>
                  <CardDescription>
                    Send a request or enquiry to our customer service team
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {currentCustomerId && currentCustomer && (
                    <fieldset disabled={!!viewAsId} className="contents"><CustomerPortalContactForm 
                      customerId={currentCustomerId}
                      customerName={currentCustomer.customer_name}
                    /></fieldset>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
            );
          })()}
        </div>
      </main>
    </div>
  );
};

export default CustomerPortalPage;
