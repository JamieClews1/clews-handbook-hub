import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function PortalLoading({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-3" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-16 w-full rounded-[10px]" />
      ))}
    </div>
  );
}

export function PortalError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-[10px] border border-destructive/30 bg-destructive-subtle p-5" role="alert">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
        <div>
          <p className="font-semibold">This could not be loaded</p>
          <p className="mt-1 text-sm text-muted-foreground">{message}</p>
          <Button className="mt-4" variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" /> Try again
          </Button>
        </div>
      </div>
    </div>
  );
}

export function StatusChip({ children, tone = "default", className }: { children: React.ReactNode; tone?: "default" | "warning" | "neutral" | "danger"; className?: string }) {
  return (
    <span className={cn(
      "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold",
      tone === "warning" && "border-warning/20 bg-warning-subtle text-warning-text",
      tone === "neutral" && "border-border bg-muted text-muted-foreground",
      tone === "danger" && "border-destructive/20 bg-destructive-subtle text-destructive",
      tone === "default" && "border-primary/15 bg-primary-subtle text-foreground",
      className,
    )}>
      <span className={cn("h-2 w-2 rounded-full", tone === "warning" ? "bg-warning" : tone === "danger" ? "bg-destructive" : tone === "neutral" ? "bg-muted-foreground" : "bg-primary")} />
      {children}
    </span>
  );
}

export function ChoicePill({ selected, children, onClick, className, ...props }: { selected: boolean; children: React.ReactNode; onClick: () => void } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick">) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "min-h-11 rounded-full border px-4 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary bg-primary-subtle text-foreground ring-1 ring-primary" : "border-border bg-card text-foreground hover:bg-muted",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function PortalPageTitle({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
      <div>
        <h1 className="text-[28px] font-bold leading-tight">{title}</h1>
        {description && <p className="mt-2 text-base text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}
