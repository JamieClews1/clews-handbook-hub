import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeading } from "@/components/PageHeading";
import { PoundSterling } from "lucide-react";
import { useFinanceAccess } from "@/hooks/useFinanceAccess";
import FinanceDashboard from "@/components/finance/FinanceDashboard";
import InvoicesTab from "@/components/finance/InvoicesTab";
import FinanceSettingsTab from "@/components/finance/FinanceSettingsTab";
import ReadyToInvoiceTab from "@/components/finance/ReadyToInvoiceTab";
import HistoricalInvoicesTab from "@/components/finance/HistoricalInvoicesTab";
import SageCustomerMatchTab from "@/components/finance/SageCustomerMatchTab";
import { useSearchParams } from "react-router-dom";




export default function FinancePage() {
  const { canAccess, loading } = useFinanceAccess();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "dashboard";


  if (loading) {
    return <div className="p-8 text-muted-foreground">Loading…</div>;
  }

  if (!canAccess) {
    return (
      <div className="mx-auto max-w-screen-2xl p-6">
        <h1 className="text-xl font-semibold">Finance</h1>
        <p className="mt-2 text-muted-foreground">
          You do not have permission to view finance data. Ask an administrator for the Finance role.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6 p-6">
      <PageHeading title="Finance" description="Invoicing, payments and accounts package sync" />

      <Tabs
        value={tab}
        onValueChange={(v) =>
          setParams((prev) => {
            const next = new URLSearchParams();
            if (v !== "dashboard") next.set("tab", v);
            void prev;
            return next;
          })
        }
      >
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
          <TabsTrigger value="ready">Ready to invoice</TabsTrigger>
          <TabsTrigger value="invoices">Invoices</TabsTrigger>
          <TabsTrigger value="historical">Historical invoices</TabsTrigger>
          <TabsTrigger value="sage-match">Match customers to Sage</TabsTrigger>
          <TabsTrigger value="settings">Settings &amp; Sage</TabsTrigger>
        </TabsList>
        <TabsContent value="dashboard" className="mt-4">
          <FinanceDashboard />
        </TabsContent>
        <TabsContent value="ready" className="mt-4">
          <ReadyToInvoiceTab />
        </TabsContent>
        <TabsContent value="invoices" className="mt-4">
          <InvoicesTab />
        </TabsContent>
        <TabsContent value="historical" className="mt-4">
          <HistoricalInvoicesTab />
        </TabsContent>
        <TabsContent value="sage-match" className="mt-4">
          <SageCustomerMatchTab />
        </TabsContent>
        <TabsContent value="settings" className="mt-4">
          <FinanceSettingsTab />
        </TabsContent>
      </Tabs>

    </div>
  );
}
