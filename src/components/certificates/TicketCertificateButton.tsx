import { useState, type MouseEvent } from "react";
import { FileCheck2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { CertificateOfDestruction } from "@/components/load-reports/CertificateOfDestruction";
import { certificateWeightKg, type CertificateTicket } from "@/lib/certificate-of-destruction";

/**
 * Opens the Certificate of Destruction for any ticket. Read-only: it only
 * builds a PDF from the ticket's recorded details and never changes the job.
 */
export function TicketCertificateButton({
  ticket,
  iconOnly = false,
  size = "sm",
  variant = "outline",
  className,
}: {
  ticket: CertificateTicket;
  iconOnly?: boolean;
  size?: ButtonProps["size"];
  variant?: ButtonProps["variant"];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const label = `Certificate of destruction for ticket ${ticket.ticketNumber ?? ""}`.trim();
  const stop = (e: MouseEvent) => e.stopPropagation();
  const site = [ticket.siteName, ticket.sitePostcode].filter(Boolean).join(", ");
  return (
    <span onClick={stop} onDoubleClick={stop} className="contents">
      <Button
        type="button"
        variant={variant}
        size={iconOnly ? "icon" : size}
        className={className ?? (iconOnly ? undefined : "gap-2")}
        aria-label={label}
        title="Certificate of destruction"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
      >
        <FileCheck2 className="h-4 w-4" />
        {!iconOnly && "Certificate of destruction"}
      </Button>
      {open && (
        <CertificateOfDestruction
          open={open}
          onOpenChange={setOpen}
          reportDate={ticket.date ?? ""}
          totalWeightKg={certificateWeightKg(ticket.weightTonnes)}
          jobNumber={ticket.ticketNumber ?? undefined}
          customerName={ticket.customerName ?? undefined}
          siteName={site || undefined}
          wasteDescription={ticket.wasteDescription ?? undefined}
          ewc={ticket.ewc ?? undefined}
        />
      )}
    </span>
  );
}
