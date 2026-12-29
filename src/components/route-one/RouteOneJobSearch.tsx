import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { CalendarDays, Loader2, Search, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TicketCertificateButton } from "@/components/certificates/TicketCertificateButton";
import { parseLoadReportDate } from "@/lib/load-report-dates";
import { formatEwc } from "@/lib/waste-streams";

/** Same Skiptrak columns the board reads, so the existing job view opens unchanged. */
const SKIPTRAK_COLUMNS = "id, job_number, job_date, customer, site, postcode, movement_type, container_type, waste_description, weight_t, vehicle_registration, driver, tipping_location, rebate_rate_per_tonne, ewc, category, haulier, account_code, order_number_override";
const LIMIT = 25;

/** PostgREST `or` filters break on commas/brackets, and % or * act as wildcards. */
export const cleanJobSearch = (value: string) => value.replace(/[,()*%\\]/g, " ").replace(/\s+/g, " ").trim();

type Result =
  | { kind: "native"; key: string; date: string | null; job: any }
  | { kind: "skiptrak"; key: string; date: string | null; job: any };

/**
 * Read-only search across every date for Route One jobs and Skiptrak tickets.
 * Opening a result reuses the page's existing job editor or Skiptrak view.
 */
export function RouteOneJobSearch({ onOpenNative, onOpenSkiptrak, onGoToDay }: {
  onOpenNative: (job: any) => void;
  onOpenSkiptrak: (job: any) => void;
  onGoToDay: (date: string) => void;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = searchParams.get("find") ?? "";
  const [debounced, setDebounced] = useState(value);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(value), 250); return () => clearTimeout(t); }, [value]);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      // Clicks inside dialogs opened from a result (portalled) must not close the list.
      if (wrapRef.current?.contains(target) || (target as Element).closest?.("[role=dialog]")) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const term = cleanJobSearch(debounced);
  const exactNumber = /^\d{4,}$/.test(term);
  const { data, isFetching, error } = useQuery({
    queryKey: ["route-one-job-search", term],
    enabled: term.length >= 2,
    staleTime: 30_000,
    queryFn: async () => {
      const like = `%${term}%`;
      const nativeFilter = exactNumber
        ? `job_number.eq.${term},weighbridge_ticket_number.eq.${term},po_number.ilike.${like}`
        : `job_number.ilike.${like},customer_name.ilike.${like},site_name.ilike.${like},site_address.ilike.${like},site_postcode.ilike.${like},po_number.ilike.${like},weighbridge_ticket_number.ilike.${like},vehicle_reg.ilike.${like}`;
      const skipFilter = exactNumber
        ? `job_number.eq.${term},order_number_override.ilike.${like}`
        : `job_number.ilike.${like},customer.ilike.${like},site.ilike.${like},postcode.ilike.${like},order_number_override.ilike.${like},vehicle_registration.ilike.${like}`;
      const [native, skip] = await Promise.all([
        supabase.from("route_one_jobs").select("*").or(nativeFilter).order("scheduled_date", { ascending: false, nullsFirst: false }).order("id").limit(LIMIT),
        supabase.from("data_hub_jobs").select(SKIPTRAK_COLUMNS).eq("source", "skiptrak").or(skipFilter).order("job_date", { ascending: false, nullsFirst: false }).order("id").limit(LIMIT),
      ]);
      if (native.error) throw native.error;
      if (skip.error) throw skip.error;
      return { native: native.data ?? [], skiptrak: skip.data ?? [] };
    },
  });

  const results = useMemo<Result[]>(() => {
    if (!data) return [];
    const nativeNumbers = new Set(data.native.map((j: any) => String(j.job_number ?? "").trim().toUpperCase()));
    const list: Result[] = [
      ...data.native.map((job: any) => ({ kind: "native" as const, key: `n:${job.id}`, date: job.scheduled_date, job })),
      ...data.skiptrak
        .filter((job: any) => !nativeNumbers.has(String(job.job_number ?? "").trim().toUpperCase()))
        .map((job: any) => ({ kind: "skiptrak" as const, key: `s:${job.id}`, date: job.job_date, job })),
    ];
    return list.sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
  }, [data]);

  const setValue = (next: string) => {
    setSearchParams(prev => { const p = new URLSearchParams(prev); if (next) p.set("find", next); else p.delete("find"); return p; }, { replace: true });
    setOpen(Boolean(next));
  };

  const showPanel = open && term.length >= 2;
  const truncated = data && (data.native.length >= LIMIT || data.skiptrak.length >= LIMIT);

  return (
    <div ref={wrapRef} className="relative w-72 shrink-0">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        role="searchbox"
        aria-label="Find a job or ticket"
        placeholder="Find job, ticket, PO, customer, site…"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onFocus={() => setOpen(Boolean(value))}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); if (e.key === "Enter" && results.length === 1) { const r = results[0]; setOpen(false); r.kind === "native" ? onOpenNative(r.job) : onOpenSkiptrak(r.job); } }}
        className="h-9 pl-8 pr-8"
      />
      {value && (
        <button type="button" aria-label="Clear job search" onClick={() => setValue("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      )}
      {showPanel && (
        <div role="region" aria-label="Job search results" className="absolute left-0 top-full z-50 mt-1 w-[min(640px,92vw)] rounded-lg border border-border bg-popover text-popover-foreground shadow-lg">
          <div className="flex items-center justify-between border-b border-border px-3 py-2 text-sm text-muted-foreground">
            <span>{isFetching && !data ? "Searching…" : error ? "Search failed — try again" : `${results.length} result${results.length === 1 ? "" : "s"} across all dates`}</span>
            {isFetching && <Loader2 className="h-4 w-4 animate-spin" />}
          </div>
          <ul className="max-h-[60vh] overflow-y-auto divide-y divide-border">
            {results.map((r) => {
              const j = r.job;
              const isNative = r.kind === "native";
              const ticketNo = isNative ? (j.weighbridge_ticket_number || j.job_number) : j.job_number;
              const customer = isNative ? j.customer_name : j.customer;
              const site = isNative ? (j.site_name || j.site_address) : j.site;
              const postcode = isNative ? j.site_postcode : j.postcode;
              const waste = isNative ? j.waste_type : j.waste_description;
              const ewc = isNative ? j.ewc_code : j.ewc;
              const type = isNative ? String(j.job_type ?? "").replace(/_/g, " ") : j.movement_type;
              const openResult = () => { setOpen(false); isNative ? onOpenNative(j) : onOpenSkiptrak(j); };
              return (
                <li key={r.key} className="flex items-start gap-2 px-3 py-2 hover:bg-muted/50">
                  <button type="button" onClick={openResult} className="min-w-0 flex-1 text-left" aria-label={`Open job ${j.job_number}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold">{j.job_number}</span>
                      {isNative && j.weighbridge_ticket_number && j.weighbridge_ticket_number !== j.job_number && <span className="text-xs text-muted-foreground">Ticket {j.weighbridge_ticket_number}</span>}
                      <Badge variant={isNative ? "secondary" : "outline"} className="text-xs font-normal">{isNative ? "RouteOne" : "Skiptrak"}</Badge>
                      <span className="text-sm text-muted-foreground">{r.date ? (parseLoadReportDate(r.date)?.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) ?? r.date) : "No date"}</span>
                      {type && <span className="text-sm capitalize text-muted-foreground">· {type}</span>}
                      {isNative && j.status && <span className="text-sm capitalize text-muted-foreground">· {String(j.status).replace(/_/g, " ")}</span>}
                    </div>
                    <p className="truncate text-sm">{customer || "—"}</p>
                    <p className="truncate text-sm text-muted-foreground">{[site, postcode].filter(Boolean).join(", ")}{(isNative ? j.po_number : j.order_number_override) ? ` · PO ${isNative ? j.po_number : j.order_number_override}` : ""}</p>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    {r.date && <Button type="button" variant="ghost" size="icon" title="Show this day on the board" aria-label={`Show day for job ${j.job_number}`} onClick={() => { setOpen(false); onGoToDay(r.date!); }}><CalendarDays className="h-4 w-4" /></Button>}
                    <TicketCertificateButton
                      iconOnly
                      variant="ghost"
                      ticket={{
                        ticketNumber: ticketNo, date: r.date, customerName: customer, siteName: site, sitePostcode: postcode,
                        wasteDescription: waste, ewc: ewc ? formatEwc(ewc) : ewc,
                        weightTonnes: isNative ? j.outbound_weight_t : j.weight_t,
                      }}
                    />
                  </div>
                </li>
              );
            })}
            {!isFetching && !error && data && results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">No jobs or tickets match “{term}”.</li>}
          </ul>
          {truncated && <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">Showing the newest {LIMIT} of each kind — type more to narrow it down.</p>}
        </div>
      )}
    </div>
  );
}
