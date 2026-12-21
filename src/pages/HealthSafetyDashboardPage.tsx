import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis } from "recharts";
import { Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useHsAccess } from "@/hooks/useHsAccess";
import { cn } from "@/lib/utils";
import { formatMonth, londonToday, missingFields, TEAM_LABELS, type CoshhAssessment, type CoshhSignature } from "@/lib/coshh";
import { buildHsDashboard, TEAMS, type HsInput, type Rag, type Team } from "@/lib/hs-dashboard";
import { downloadHsReport } from "@/lib/hs-dashboard-pdf";

const must = <T,>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
};

async function loadDashboard(): Promise<Omit<HsInput, "today" | "team">> {
  const [staff, tests, drills, checks, actions, people, nearMisses, talks, talkSigs, docs, docSigs, guestSigs, rams, ramsSigs, jobs, walks, coshh, coshhSigs] = await Promise.all([
    supabase.from("profiles").select("id, full_name, user_types, is_archived, left_at").limit(2000),
    supabase.from("fire_weekly_tests").select("test_date").order("test_date", { ascending: false }).limit(1),
    supabase.from("fire_drills").select("drill_date").order("drill_date", { ascending: false }).limit(1),
    supabase.from("fire_equipment_checks").select("item_type, item_ref, last_checked_on, frequency_days").eq("is_active", true),
    supabase.from("fire_risk_actions").select("finding, status, due_date, owner"),
    supabase.from("fire_safety_people").select("full_name, role").eq("is_active", true).eq("role", "responsible_person"),
    supabase.from("near_miss_reports").select("report_date, status").limit(5000),
    supabase.from("toolbox_talks").select("id, title, reference_code, user_types, assigned_users, is_mandatory, sign_off_due_date, delivery_date").eq("is_published", true),
    supabase.from("toolbox_talk_signatures").select("toolbox_talk_id, user_id").limit(10000),
    supabase.from("hs_documents").select("id, title, category, user_types").eq("is_published", true).eq("requires_signature", true),
    supabase.from("hs_document_signatures").select("document_id, user_id").limit(10000),
    supabase.from("hs_document_guest_signatures").select("signed_at, hs_documents!inner(category)").eq("hs_documents.category", "visitor_induction").limit(5000),
    supabase.from("rams").select("id, reference_code, title, user_types, assigned_users, is_mandatory, review_date, version").is("archived_at", null).eq("status", "published"),
    supabase.from("rams_user_signatures").select("rams_id, user_id, version").limit(10000),
    supabase.from("walk_around_actions").select("item_label, status, due_date, assigned_name").limit(2000),
    supabase.from("walk_around_checks").select("inspection_date").eq("status", "submitted").order("inspection_date", { ascending: false }).limit(1),
    supabase.from("coshh_assessments").select("*").order("sort_order"),
    supabase.from("coshh_signatures").select("assessment_id, user_id, signed_at").limit(10000),
  ]);
  return {
    staff: must(staff),
    fire: {
      lastTest: must(tests)[0]?.test_date ?? null,
      lastDrill: must(drills)[0]?.drill_date ?? null,
      checks: must(checks),
      actions: must(actions),
      responsible: must(people).map(p => p.full_name),
    },
    nearMisses: must(nearMisses),
    talks: must(talks).map(t => ({ id: t.id, label: [t.reference_code, t.title].filter(Boolean).join(" "), user_types: t.user_types, assigned_users: t.assigned_users, mandatory: !!t.is_mandatory, due: t.sign_off_due_date, delivery: t.delivery_date })),
    talkSignatures: must(talkSigs).map(s => ({ doc_id: s.toolbox_talk_id, user_id: s.user_id })),
    documents: must(docs).filter(d => d.category !== "visitor_induction").map(d => ({ id: d.id, label: d.title, category: d.category, user_types: d.user_types, everyone: true })),
    documentSignatures: must(docSigs).map(s => ({ doc_id: s.document_id, user_id: s.user_id })),
    visitorSignatures: must(guestSigs).map(s => ({ signed_at: s.signed_at })),
    rams: must(rams).map(r => ({ id: r.id, label: `${r.reference_code} ${r.title}`, user_types: r.user_types, assigned_users: r.assigned_users, mandatory: !!r.is_mandatory, review_date: r.review_date })),
    ramsSignatures: must(ramsSigs).filter(s => must(rams).some(r => r.id === s.rams_id && r.version === s.version)).map(s => ({ doc_id: s.rams_id, user_id: s.user_id })),
    walkJobs: must(jobs),
    lastWalkAround: must(walks)[0]?.inspection_date ?? null,
    coshh: must(coshh) as unknown as CoshhAssessment[],
    coshhSignatures: must(coshhSigs) as CoshhSignature[],
  };
}

const RAG: Record<Rag, { label: string; bar: string; chip: string }> = {
  red: { label: "Red", bar: "border-t-destructive", chip: "bg-destructive/10 text-destructive" },
  amber: { label: "Amber", bar: "border-t-warning", chip: "bg-warning-subtle text-warning-text" },
  green: { label: "Green", bar: "border-t-success", chip: "bg-success/10 text-success" },
};
const pctTone = (v: number) => (v >= 90 ? "bg-success/10 text-success" : v >= 50 ? "bg-warning-subtle text-warning-text" : "bg-destructive/10 text-destructive");
const dueTone = { overdue: "text-destructive", outstanding: "text-warning-text", soon: "text-warning-text" } as const;

const HealthSafetyDashboardPage = () => {
  const [params, setParams] = useSearchParams();
  const team = (["all", ...TEAMS].includes(params.get("team") ?? "") ? params.get("team") : "all") as Team;
  const showAll = params.get("all") === "1";
  const access = useHsAccess();
  const today = londonToday();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["hs-dashboard"], queryFn: loadDashboard, enabled: access.canManage });
  const dash = useMemo(() => (data ? buildHsDashboard({ ...data, today, team }) : null), [data, today, team]);
  const setParam = (key: string, value: string | null) => setParams(prev => { const next = new URLSearchParams(prev); if (value) next.set(key, value); else next.delete(key); return next; }, { replace: true });
  const longDate = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

  const heading = (
    <PageHeading
      title="Health & Safety overview"
      description={`${longDate} · Unit 17, Hunters Lane`}
      actions={dash && (
        <>
          <Select value={team} onValueChange={v => setParam("team", v === "all" ? null : v)}>
            <SelectTrigger className="w-40" aria-label="Team"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All teams</SelectItem>
              {TEAMS.map(t => <SelectItem key={t} value={t}>{TEAM_LABELS[t]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button onClick={() => downloadHsReport(dash, { today, team: team === "all" ? "All teams" : TEAM_LABELS[team] })}><Download className="mr-2 h-4 w-4" />Export H&S report</Button>
        </>
      )}
    />
  );

  if (access.loading) return <div className="mx-auto max-w-screen-2xl p-4 md:p-6">{heading}<p className="text-muted-foreground">Loading…</p></div>;
  if (!access.canManage) return (
    <div className="mx-auto max-w-screen-2xl p-4 md:p-6">
      {heading}
      <Card><CardContent className="space-y-3 py-6">
        <p>This overview is for managers. Your own documents to read and sign are on these pages:</p>
        <div className="flex flex-wrap gap-2">
          {[["Toolbox Talks", "/toolbox-talks"], ["RAMS", "/rams"], ["COSHH", "/coshh"], ["Site Inductions", "/site-inductions"], ["Fire Safety", "/fire-safety"]].map(([label, to]) => (
            <Button key={to} asChild variant="outline"><Link to={to}>{label}</Link></Button>
          ))}
        </div>
      </CardContent></Card>
    </div>
  );
  if (error) return (
    <div className="mx-auto max-w-screen-2xl p-4 md:p-6">{heading}
      <Card><CardContent className="space-y-3 py-6"><p className="text-destructive">The overview could not be loaded: {(error as Error).message}</p><Button variant="outline" onClick={() => refetch()}>Try again</Button></CardContent></Card>
    </div>
  );
  if (isLoading || !dash) return <div className="mx-auto max-w-screen-2xl p-4 md:p-6">{heading}<p className="text-muted-foreground">Loading…</p></div>;

  const scoreRag: Rag = dash.score === null ? "amber" : dash.score >= 90 ? "green" : dash.score >= 50 ? "amber" : "red";
  const actRows = showAll ? dash.act : dash.act.slice(0, 10);
  const hero = [
    { label: "Overdue", value: dash.overdue, detail: "items past due", tone: dash.overdue ? "text-destructive" : "" },
    { label: "Due in 7 days", value: dash.dueSoon, detail: "walk around jobs", tone: dash.dueSoon ? "text-warning-text" : "" },
    { label: "Signatures owed", value: dash.signaturesOwed, detail: "inductions, fire & mandatory talks", tone: "" },
    { label: "Unassigned", value: dash.unassigned, detail: "open jobs with no owner", tone: "" },
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-5 p-4 md:p-6">
      {heading}
      <p className="-mt-3 text-sm text-muted-foreground">Everything from RAMS, COSHH, Toolbox Talks, Inductions, Fire Safety, Near Misses and Walk Around Checks in one place.</p>

      <Card className={cn(scoreRag === "red" && "border-destructive/30 bg-destructive/5", scoreRag === "amber" && "border-warning/40 bg-warning-subtle", scoreRag === "green" && "border-success/30 bg-success/5")}>
        <CardContent className="grid gap-5 py-5 sm:grid-cols-2 lg:grid-cols-[1.6fr_repeat(4,1fr)]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Compliance score</p>
            <p className={cn("text-5xl font-bold tabular-nums", scoreRag === "red" && "text-destructive", scoreRag === "amber" && "text-warning-text", scoreRag === "green" && "text-success")} data-testid="compliance-score">{dash.score === null ? "—" : `${dash.score}%`}</p>
            <p className="text-sm text-muted-foreground">{dash.onTime.toLocaleString("en-GB")} of {dash.total.toLocaleString("en-GB")} checks, reviews and sign-offs on time</p>
          </div>
          {hero.map(h => (
            <div key={h.label} className="self-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{h.label}</p>
              <p className={cn("text-[28px] font-bold leading-9 tabular-nums", h.tone)}>{h.value.toLocaleString("en-GB")}</p>
              <p className="text-sm text-muted-foreground">{h.detail}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {dash.modules.map(m => (
          <Link key={m.key} to={m.href} className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Card className={cn("h-full border-t-4 transition-shadow hover:shadow-md", RAG[m.rag].bar)}>
              <CardContent className="space-y-2 py-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{m.label}</p>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", RAG[m.rag].chip)}>{RAG[m.rag].label}</span>
                </div>
                <p className="text-[28px] font-bold leading-9 tabular-nums">{m.headline}</p>
                <p className="text-sm text-muted-foreground">{m.detail}</p>
                {m.progress !== null && <Progress value={m.progress} className="h-1.5" aria-label={`${m.label} progress`} />}
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
        <Card>
          <CardContent className="py-5">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">Act now</h2>
              <p className="text-sm text-muted-foreground">Overdue first, then longest waiting · one list across every area</p>
            </div>
            {dash.act.length === 0 ? <p className="text-muted-foreground">Nothing needs action today.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 pr-3 font-medium">Item</th><th className="py-2 pr-3 font-medium">Area</th><th className="py-2 pr-3 font-medium">Due</th><th className="py-2 pr-3 font-medium">Owner</th><th /></tr></thead>
                  <tbody>
                    {actRows.map((a, i) => (
                      <tr key={`${a.label}-${i}`} className="border-b last:border-0">
                        <td className="py-2.5 pr-3"><span className={cn("mr-2 inline-block h-2 w-2 rounded-full", a.tone === "overdue" ? "bg-destructive" : "bg-warning")} aria-hidden />{a.label}</td>
                        <td className="py-2.5 pr-3 text-muted-foreground">{a.module}</td>
                        <td className={cn("whitespace-nowrap py-2.5 pr-3 font-semibold", dueTone[a.tone])}>{a.due}</td>
                        <td className="py-2.5 pr-3 text-muted-foreground">{a.owner}</td>
                        <td className="whitespace-nowrap py-2.5 text-right"><Link to={a.href} className="font-semibold text-primary hover:underline">{a.cta}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {dash.act.length > 10 && <Button variant="ghost" size="sm" className="mt-2" onClick={() => setParam("all", showAll ? null : "1")}>{showAll ? "Show fewer" : `Show all ${dash.act.length}`}</Button>}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="py-5">
            <h2 className="mb-3 text-lg font-semibold">Coming up · next 30 days</h2>
            {dash.upcoming.length === 0 ? <p className="text-muted-foreground">Nothing is scheduled in the next 30 days.</p> : (
              <ul className="divide-y">
                {dash.upcoming.slice(0, 9).map((u, i) => {
                  const d = new Date(`${u.date}T00:00:00Z`);
                  return (
                    <li key={`${u.date}-${u.title}-${i}`}>
                      <Link to={u.href} className="flex items-center gap-3 py-2.5 hover:bg-muted/40">
                        <span className="flex w-12 shrink-0 flex-col items-center rounded-md border py-1">
                          <span className="text-[11px] font-semibold uppercase text-muted-foreground">{d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}</span>
                          <span className="text-lg font-bold leading-5 tabular-nums">{d.getUTCDate()}</span>
                        </span>
                        <span className="min-w-0"><span className="block truncate font-medium">{u.title}</span><span className="block text-sm text-muted-foreground">{u.detail}</span></span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
        <Card>
          <CardContent className="py-5">
            <h2 className="text-lg font-semibold">Sign-off by team</h2>
            <p className="mb-3 text-sm text-muted-foreground">% of required signatures recorded, from current staff in each team</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 pr-3 font-medium">Document</th><th className="py-2 pr-2 font-medium">All staff</th>{TEAMS.map(t => <th key={t} className="py-2 pr-2 font-medium">{TEAM_LABELS[t]}</th>)}</tr></thead>
                <tbody>
                  {dash.signOff.map(r => (
                    <tr key={r.label} className="border-b last:border-0">
                      <td className="py-2.5 pr-3"><Link to={r.href} className="font-medium hover:underline">{r.label}</Link></td>
                      {(["all", ...TEAMS] as Team[]).map(t => (
                        <td key={t} className="py-2.5 pr-2">
                          <span className={cn("inline-block w-16 rounded px-2 py-1 text-center font-semibold tabular-nums", r.cells[t] === null ? "bg-muted text-muted-foreground" : pctTone(r.cells[t]!))}>{r.cells[t] === null ? "—" : `${r.cells[t]}%`}</span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">Key: <span className="font-semibold text-destructive">under 50%</span> · <span className="font-semibold text-warning-text">50–89%</span> · <span className="font-semibold text-success">90%+</span> · — not assigned to this team</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="py-5">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">Near misses</h2>
              <Link to="/near-miss" className="text-sm font-semibold text-primary hover:underline">Review queue ({dash.nearMiss.pending})</Link>
            </div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reports by month, {dash.nearMiss.year}</p>
            <div className="h-40" role="img" aria-label={`Near miss reports by month in ${dash.nearMiss.year}: ${dash.nearMiss.byMonth.map(m => `${m.name} ${m.count}`).join(", ")}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dash.nearMiss.byMonth} margin={{ top: 18, right: 0, left: 0, bottom: 0 }}>
                  <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 12 }} interval={0} />
                  <Bar dataKey="count" fill="hsl(var(--primary))" radius={[2, 2, 0, 0]} minPointSize={2} isAnimationActive={false}>
                    <LabelList dataKey="count" position="top" fontSize={12} formatter={(v: number) => (v ? v : "")} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className={cn("mt-3 rounded-md p-3 text-sm", dash.nearMiss.pending ? "bg-destructive/5 text-foreground" : "bg-muted text-muted-foreground")}>
              {dash.nearMiss.pending
                ? `${dash.nearMiss.pending} of ${dash.nearMiss.total} reports have not been reviewed — the oldest has waited ${dash.nearMiss.oldestDays} days.`
                : `All ${dash.nearMiss.total} reports have been reviewed.`}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="py-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">COSHH register</h2>
            <p className="text-sm text-muted-foreground">{dash.coshh.listed.length} files · {dash.coshh.assessed} distinct substances · {dash.coshh.overdue} overdue review <Link to="/coshh" className="ml-2 font-semibold text-primary hover:underline">Open COSHH Assessments</Link></p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 pr-3 font-medium">Substance</th><th className="py-2 pr-3 font-medium">Where used</th><th className="py-2 pr-3 font-medium">Hazard</th><th className="py-2 pr-3 font-medium">Risk after controls</th><th className="py-2 pr-3 font-medium">PPE</th><th className="py-2 pr-3 font-medium">Review due</th><th className="py-2 font-medium">To complete</th></tr></thead>
              <tbody>
                {dash.coshh.listed.map(a => (
                  <tr key={a.id} className="border-b last:border-0 align-top">
                    <td className="py-2.5 pr-3 font-semibold"><Link to={`/coshh?id=${a.id}`} className="hover:underline">{a.substance}</Link>{a.status === "duplicate" && <span className="ml-2 rounded-full bg-warning-subtle px-2 py-0.5 text-xs text-warning-text">Duplicate</span>}</td>
                    <td className="py-2.5 pr-3 text-muted-foreground">{a.location || "—"}</td>
                    <td className="py-2.5 pr-3">{a.hazard_classes.length ? a.hazard_classes.join(" · ") : <span className="text-muted-foreground">Not classified</span>}</td>
                    <td className="py-2.5 pr-3">{a.risk_rating ? <span className="capitalize">{a.risk_rating}</span> : <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">Not rated</span>}</td>
                    <td className="py-2.5 pr-3 text-muted-foreground">{a.ppe.length ? a.ppe.slice(0, 3).join(", ") : "—"}</td>
                    <td className={cn("whitespace-nowrap py-2.5 pr-3 font-semibold", (!a.review_due || a.review_due < today) && "text-destructive")}>{formatMonth(a.review_due)}</td>
                    <td className="py-2.5 text-muted-foreground">{missingFields(a).length ? `${missingFields(a).length} blanks` : "Complete"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {dash.coshh.notAssessed.length > 0 && (
            <p className="mt-3 rounded-md bg-warning-subtle p-3 text-sm">Not yet assessed: {dash.coshh.notAssessed.map(a => `${a.substance}${a.implied_by ? ` (${a.implied_by})` : ""}`).join(", ")}.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default HealthSafetyDashboardPage;
