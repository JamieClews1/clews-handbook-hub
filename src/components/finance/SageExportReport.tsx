import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CheckCircle2, CircleAlert } from "lucide-react";
import type { SageExportOutcome } from "@/lib/sage-export";

/** What a Sage 50 CSV export did: which invoices went into the file and why the others were held back. */
export function SageExportReport({ outcome, onClose }: { outcome: SageExportOutcome | null; onClose: () => void }) {
  if (!outcome) return null;
  const { exported, blocked, fileName } = outcome;
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Sage 50 CSV export</DialogTitle>
          <DialogDescription>
            {exported.length} of {exported.length + blocked.length} {exported.length + blocked.length === 1 ? "invoice" : "invoices"} exported.
          </DialogDescription>
        </DialogHeader>
        {exported.length > 0 ? (
          <Alert>
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>{fileName} downloaded</AlertTitle>
            <AlertDescription>
              {exported.map((e) => e.invoice_number).join(", ")}. Nothing has been sent to Sage: import the file in Sage 50
              (File &gt; Import &gt; Audit Trail Transactions). These invoices now show as pending until that is done.
            </AlertDescription>
          </Alert>
        ) : (
          <Alert>
            <CircleAlert className="h-4 w-4" />
            <AlertTitle>No file was downloaded</AlertTitle>
            <AlertDescription>None of the selected invoices passed the Sage readiness check.</AlertDescription>
          </Alert>
        )}
        {blocked.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-base font-semibold">Not exported ({blocked.length})</h3>
            <ul className="space-y-3">
              {blocked.map((b) => (
                <li key={b.invoice_id} className="rounded-md border border-border p-3" data-testid="sage-blocked-invoice">
                  <p className="font-medium">{b.invoice_number || "Unknown invoice"}</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                    {b.problems.map((p, i) => (
                      <li key={`${p.code}-${i}`}>
                        {p.message}{" "}
                        <Link to={p.fix} onClick={onClose} className="font-medium text-primary underline underline-offset-2">{p.fixLabel}</Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default SageExportReport;
