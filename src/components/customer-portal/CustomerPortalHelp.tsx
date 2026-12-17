import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CustomerPortalAskOne } from "./CustomerPortalAskOne";
import { CustomerPortalContactForm } from "./CustomerPortalContactForm";
import { PortalPageTitle } from "./PortalStates";

export function CustomerPortalHelp({ customerId, customerName, selectedSiteId, reference, initialQuestion, readOnly = false }: { customerId: string; customerName: string; selectedSiteId: string; reference?: string | null; initialQuestion?: string; readOnly?: boolean }) {
  return (
    <div>
      <PortalPageTitle title="Help" description="Ask a quick question or send the office a message about your account" />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card><CardContent className="p-5"><CustomerPortalAskOne customerId={customerId} selectedSiteId={selectedSiteId} initialQuestion={initialQuestion} /></CardContent></Card>
        <Card><CardHeader><CardTitle>{reference ? `Ask about ${reference}` : "Contact customer service"}</CardTitle></CardHeader><CardContent><fieldset disabled={readOnly}><CustomerPortalContactForm customerId={customerId} customerName={customerName} reference={reference} /></fieldset></CardContent></Card>
      </div>
      <Card className="mt-6"><CardHeader><CardTitle>Fuel surcharges</CardTitle></CardHeader><CardContent className="text-sm text-muted-foreground"><p>Temporary fuel surcharges apply from 1 April 2026 to delivery, exchange and wait-and-load jobs. Rates vary by vehicle category and delivery zone. Collections are not surcharged.</p><p className="mt-2">Any surcharge is itemised in the added-items value on its invoice.</p></CardContent></Card>
    </div>
  );
}
