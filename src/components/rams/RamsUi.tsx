import { StatusChip } from "@/components/customer-portal/PortalStates";
import { cn } from "@/lib/utils";
import { RAMS_STATUS_LABEL, RISK_BAND_LABEL, cleanRef, formatRisk, riskBand, type RamsStatus, type RiskBand } from "@/lib/rams";

const STATUS_TONE: Record<RamsStatus, "default" | "warning" | "neutral" | "danger"> = {
  draft: "neutral", in_date: "default", due: "warning", overdue: "danger", archived: "neutral",
};

export function RamsStatusChip({ status, className }: { status: RamsStatus; className?: string }) {
  return <StatusChip tone={STATUS_TONE[status]} className={cn("whitespace-nowrap py-0.5 text-[14px]", className)}>{RAMS_STATUS_LABEL[status]}</StatusChip>;
}

export function RefChip({ code }: { code: string }) {
  return <span className="inline-flex items-center rounded-md border border-border bg-muted px-2 py-0.5 text-sm font-semibold tabular-nums">{cleanRef(code)}</span>;
}

export const BAND_CLASS: Record<RiskBand, string> = {
  low: "bg-success/10 text-success border-success/20",
  medium: "bg-warning-subtle text-warning-text border-warning/20",
  high: "bg-destructive-subtle text-destructive border-destructive/20",
  very_high: "bg-destructive text-destructive-foreground border-destructive",
};

export function RiskChip({ likelihood, severity }: { likelihood: number; severity: number }) {
  const band = riskBand(likelihood * severity);
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-sm font-semibold tabular-nums", BAND_CLASS[band])}>
      {formatRisk(likelihood, severity)}
    </span>
  );
}

/** 5 × 5 key: likelihood across, severity up, coloured by the shared bands. */
export function RiskKey() {
  const rows = [5, 4, 3, 2, 1];
  return (
    <div>
      <p className="text-sm text-muted-foreground">Likelihood (1–5) × Severity (1–5)</p>
      <div className="mt-3 grid grid-cols-[auto_repeat(5,minmax(0,1fr))] gap-1 text-center text-sm tabular-nums" role="table" aria-label="Risk key">
        {rows.map(sev => (
          <div key={sev} className="contents" role="row">
            <span className="pr-1 text-right text-muted-foreground" role="rowheader">{sev}</span>
            {[1, 2, 3, 4, 5].map(l => (
              <span key={l} role="cell" className={cn("rounded border py-1", BAND_CLASS[riskBand(l * sev)])}>{l * sev}</span>
            ))}
          </div>
        ))}
        <span />
        {[1, 2, 3, 4, 5].map(l => <span key={l} className="text-muted-foreground">{l}</span>)}
      </div>
      <p className="mt-1 text-right text-sm text-muted-foreground">Likelihood →</p>
      <ul className="mt-3 space-y-1.5 text-sm">
        {([["low", "1–4"], ["medium", "5–9"], ["high", "10–15"], ["very_high", "16–25"]] as [RiskBand, string][]).map(([b, range]) => (
          <li key={b} className="flex items-center gap-2"><span className={cn("h-3.5 w-3.5 rounded border", BAND_CLASS[b])} />{range} {RISK_BAND_LABEL[b]}</li>
        ))}
      </ul>
    </div>
  );
}

export function SignedBar({ signed, total }: { signed: number; total: number }) {
  const pct = total ? Math.round((signed / total) * 100) : 0;
  return (
    <div className="min-w-[120px]">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-sm tabular-nums text-muted-foreground">{total ? `${signed} of ${total} signed` : "Nobody in scope"}</p>
    </div>
  );
}
