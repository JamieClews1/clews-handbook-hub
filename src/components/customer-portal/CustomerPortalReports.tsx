import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { FileText, Fuel, PoundSterling } from "lucide-react";
import { format } from "date-fns";
import type { CustomerPortalSnapshot } from "@/hooks/useCustomerPortalData";
import { ALL_PORTAL_SITES } from "@/lib/customer-portal";
import { fetchActivePriceSetLink } from "@/lib/rebate-price-set";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CustomerPortalRecyclingReport } from "./CustomerPortalRecyclingReport";
import { CustomerPortalFuelSurcharges } from "./CustomerPortalFuelSurcharges";
import { CustomerPortalRebateReport } from "./CustomerPortalRebateReport";
import { ChoicePill, PortalLoading } from "./PortalStates";

interface Props {
  customerId: string;
  customerName: string;
  selectedSiteId: string;
  data: CustomerPortalSnapshot;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  onSaved: () => void;
  onOpenInvoice: (invoice: string) => void;
  onSelectSite: (siteId: string) => void;
}

export function CustomerPortalReports({ customerId, customerName, selectedSiteId, data, isLoading, error, onRetry, onSaved, onOpenInvoice, onSelectSite }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const report = searchParams.get("report") ?? "recycling";
  const availability = useQuery({
    queryKey: ["portal-rebate-availability-v2", data.selectedSites.map((site) => site.id).join(",")],
    enabled: data.selectedSites.length > 0,
    queryFn: async () => {
      const eligible: string[] = [];
      const { data: { user } } = await supabase.auth.getUser();
      for (const site of data.selectedSites) {
        const link = await fetchActivePriceSetLink(site.id, format(new Date(), "yyyy-MM-dd"), false);
        if (link) eligible.push(site.id);
        else {
          await supabase.from("customer_portal_setup_issues").insert({ customer_id: customerId, site_id: site.id, issue_code: "no_rebate_price_set", created_by: user?.id ?? null }).then(({ error: logError }) => { if (logError) console.warn("Rebate setup issue could not be logged"); });
        }
      }
      return eligible;
    },
  });
  const hasRebates = (availability.data?.length ?? 0) > 0;
  useEffect(() => {
    if (report === "rebates" && availability.data && !hasRebates) {
      setSearchParams((current) => { const next = new URLSearchParams(current); next.delete("report"); return next; });
    }
  }, [report, availability.data, hasRebates, setSearchParams]);
  const setReport = (value: string) => setSearchParams((current) => { const next = new URLSearchParams(current); value === "recycling" ? next.delete("report") : next.set("report", value); return next; });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2"><ChoicePill selected={report === "recycling"} onClick={() => setReport("recycling")}><FileText className="mr-2 inline h-4 w-4" /> Recycling report</ChoicePill><ChoicePill selected={report === "fuel"} onClick={() => setReport("fuel")}><Fuel className="mr-2 inline h-4 w-4" /> Fuel surcharges</ChoicePill>{availability.isLoading && data.selectedSites.length > 0 ? <span className="w-32"><PortalLoading rows={1} label="Checking rebate availability" /></span> : hasRebates && <ChoicePill selected={report === "rebates"} onClick={() => setReport("rebates")}><PoundSterling className="mr-2 inline h-4 w-4" /> Rebates</ChoicePill>}</div>
      {report === "recycling" && <CustomerPortalRecyclingReport customerId={customerId} customerName={customerName} jobs={data.reportJobs} allJobs={data.jobs} sites={data.selectedSites} isLoading={isLoading} error={error} onRetry={onRetry} onSaved={onSaved} onOpenInvoice={onOpenInvoice} />}
      {report === "fuel" && <CustomerPortalFuelSurcharges customerId={customerId} customerName={customerName} accessibleSiteIds={data.selectedSites.map((site) => site.id)} embedded />}
      {report === "rebates" && hasRebates && (selectedSiteId === ALL_PORTAL_SITES && (availability.data?.length ?? 0) > 1 ? <Card><CardContent className="p-6"><h2 className="text-lg font-semibold">Choose a site for its rebate report</h2><p className="mt-2 text-sm text-muted-foreground">Rebates use each site’s own price set. Choose a configured site in the header.</p><div className="mt-4 flex flex-wrap gap-2">{data.selectedSites.filter((site) => availability.data?.includes(site.id)).map((site) => <Button key={site.id} variant="outline" onClick={() => onSelectSite(site.id)}>{site.site_name}</Button>)}</div></CardContent></Card> : <CustomerPortalRebateReport customerId={customerId} customerName={customerName} accessibleSiteIds={[availability.data?.[0] ?? data.selectedSites[0].id]} forcedSiteId={selectedSiteId === ALL_PORTAL_SITES ? availability.data?.[0] : selectedSiteId} suppressSetupErrors />)}
    </div>
  );
}
