import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format, getISOWeek } from "date-fns";
import {
  ArrowRight,
  Plus,
  ClipboardSignature,
  Library,
  CheckCircle2,
  Clock,
  Users,
  FileText,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard, TbtCardTitle } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { Progress } from "@/components/ui/progress";
import { statusLabel } from "@/lib/tbt/studio";
import { Sparkles, Play } from "lucide-react";
import { toast } from "sonner";
import { WriteWithClaudeDialog, type WritePrefill } from "@/components/tbt/WriteWithClaudeDialog";
import { StartSessionDialog, type SessionTalk } from "@/components/tbt/StartSessionDialog";
import { lawSuggestion, thisWeeksTalk } from "@/lib/tbt/dashboard";
import { londonDateTime } from "@/lib/tbt/data";

export default function TbtDashboardPage() {
  const { can } = useTbtRoles();
  const now = new Date();
  const [write, setWrite] = useState<WritePrefill | null>(null);
  const [run, setRun] = useState<SessionTalk | null>(null);
  const query = useQuery({
    queryKey: ["tbt-dashboard"],
    queryFn: async () => {
      const [talks, ideas, progress, gaps, sessions, slots, legacy, bank, law] =
        await Promise.all([
          supabase
            .from("tbt_talks")
            .select("id,number,title,status,audience_groups,current_version_id,updated_at")
            .neq("status", "retired")
            .order("updated_at", { ascending: false }),
          supabase.from("tbt_ideas").select("id,code,topic,talk_id,audience,format"),
          supabase.from("tbt_signing_progress").select("*"),
          supabase.from("tbt_gaps").select("*"),
          supabase
            .from("tbt_sessions")
            .select("id,date_time,group_label,site,status,talk_id")
            .order("date_time", { ascending: false })
            .limit(6),
          supabase
            .from("tbt_plan_slots")
            .select("id,month,theme,week,audience,talk_id,idea_id,kind")
            .eq("month", format(now, "yyyy-MM-01")),
          supabase
            .from("toolbox_talks")
            .select("id,reference_code,title,is_published")
            .order("reference_code"),
          supabase
            .from("toolbox_talk_templates")
            .select("id", { count: "exact", head: true })
            .neq("status", "archived"),
          supabase
            .from("tbt_law_items")
            .select("id,title,effective,verification,linked_idea_codes,last_checked"),
        ]);
      for (const result of [
        talks,
        ideas,
        progress,
        gaps,
        sessions,
        slots,
        legacy,
        bank,
        law,
      ])
        if (result.error) throw result.error;
      return {
        talks: talks.data ?? [],
        ideas: ideas.data ?? [],
        progress: progress.data ?? [],
        gaps: gaps.data ?? [],
        sessions: sessions.data ?? [],
        slots: slots.data ?? [],
        legacy: legacy.data ?? [],
        bank: bank.count ?? 0,
        law: law.data ?? [],
      };
    },
  });
  if (query.isLoading) return <p role="status">Loading programme…</p>;
  if (query.isError)
    return (
      <div role="alert">
        The programme could not be loaded.{" "}
        <TbtButton onClick={() => query.refetch()}>Try again</TbtButton>
      </div>
    );
  const data = query.data;
  if (!data) return null;
  const published = data.talks.filter((t) => t.status === "published").length;
  const drafts = data.talks.filter(
    (t) => t.status === "drafting" || t.status === "in_review",
  ).length;
  const allProgress = data.progress.find((p) => p.group_key === "all");
  const weekTalk = thisWeeksTalk(data.slots, data.talks, getISOWeek(now));
  const suggestion = lawSuggestion(data.law, data.ideas);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-tbt-mute">
          {format(now, "EEEE d MMMM")} · Week {getISOWeek(now)}
        </p>
        <div className="flex flex-wrap gap-2">
          <TbtButton variant="secondary" asChild>
            <Link to="/toolbox-talks?legacy=1">
              <Library />
              Existing talks
            </Link>
          </TbtButton>
          <TbtButton variant="secondary" asChild>
            <Link to="/mass-sign-off">
              <ClipboardSignature />
              Mass sign-off
            </Link>
          </TbtButton>
          <TbtButton variant="secondary" asChild>
            <Link to="/toolbox-talks/my">My talks to sign</Link>
          </TbtButton>
          {can("write_talks") && (
            <TbtButton variant="secondary" asChild>
              <Link to="/toolbox-talks/studio/new">
                <Plus />
                Write a talk
              </Link>
            </TbtButton>
          )}
          {can("write_talks") && (
            <TbtButton variant="claude" onClick={() => setWrite({})}>
              <Sparkles />
              Write a talk with Claude
            </TbtButton>
          )}
          {can("run_sessions") && (
            <TbtButton
              variant="hivis"
              onClick={() => {
                if (weekTalk) setRun(weekTalk);
                else toast.info("No written talk is planned for this week. Choose one in the Talk bank.");
              }}
            >
              <Play />
              Run this week's talk
            </TbtButton>
          )}
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]">
        <TbtCard className="p-6">
          <TbtCardTitle>Talks in the new library</TbtCardTitle>
          <div className="mt-5 flex items-baseline gap-3">
            <strong className="font-tbt-heading text-6xl">
              {data.talks.length}
            </strong>
            <span>talks</span>
          </div>
          <Progress
            className="mt-4 h-2"
            value={
              data.talks.length ? (published / data.talks.length) * 100 : 0
            }
          />
          <p className="mt-2 text-sm text-tbt-mute">
            {published} published · {drafts} drafts and reviews
          </p>
          <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4">
            {[
              { icon: CheckCircle2, value: published, label: "published" },
              { icon: Clock, value: drafts, label: "drafts to review" },
              {
                icon: Users,
                value: allProgress?.recorded_signoffs ?? 0,
                label: "sign-offs on record",
              },
              {
                icon: FileText,
                value: data.ideas.filter((i) => !i.talk_id).length,
                label: "ideas to write",
              },
            ].map((s) => (
              <div key={s.label}>
                <s.icon className="mb-2 size-4 text-tbt-mute" />
                <strong className="font-tbt-heading text-[28px]">
                  {s.value}
                </strong>
                <p className="text-sm text-tbt-mute">{s.label}</p>
              </div>
            ))}
          </div>
        </TbtCard>
        <TbtCard className="border-t-4 border-t-tbt-winter p-6">
          <div className="flex items-center justify-between gap-3">
            <TbtCardTitle>
              {format(now, "MMMM yyyy")} ·{" "}
              {now.getMonth() === 11 || now.getMonth() < 2
                ? "Winter"
                : "Seasonal plan"}
            </TbtCardTitle>
            <TbtTag variant="info">This month</TbtTag>
          </div>
          <div className="mt-4 divide-y divide-tbt-line">
            {data.slots.length ? (
              data.slots.map((slot) => {
                const talk = data.talks.find((t) => t.id === slot.talk_id);
                const idea = data.ideas.find((i) => i.id === slot.idea_id);
                return (
                  <div
                    key={slot.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-4"
                  >
                    <div>
                      <p className="font-semibold">
                        {talk
                          ? `TBT-${talk.number} · ${talk.title}`
                          : idea
                            ? `${idea.code} · ${idea.topic}`
                            : slot.theme}
                      </p>
                      <p className="mt-1 text-sm text-tbt-mute">
                        {slot.kind === "re_run" ? "Re-run" : slot.kind === "swap" ? "Swap" : "New"} · {slot.week ? `Week ${slot.week} · ` : ""}
                        {slot.audience}
                      </p>
                    </div>
                    <TbtTag
                      variant={talk?.status === "published" ? "ok" : "warn"}
                    >
                      {talk ? statusLabel(talk.status) : "To write"}
                    </TbtTag>
                  </div>
                );
              })
            ) : (
              <div className="py-6">
                <p className="text-tbt-mute">
                  No plan slots saved for {format(now, "MMMM")}.
                </p>
              </div>
            )}
          </div>
          <TbtButton variant="ghost" asChild>
            <Link to="/toolbox-talks/ideas">
              Ideas & plan
              <ArrowRight />
            </Link>
          </TbtButton>
        </TbtCard>
        <TbtCard className="p-6">
          <TbtCardTitle>Gaps to close</TbtCardTitle>
          <ul className="mt-4 space-y-4">
            {data.gaps.length ? (
              data.gaps.map((gap, i) => (
                <li key={i}>
                  <Link
                    className="flex flex-wrap items-start gap-2"
                    to={
                      gap.talk_id
                        ? `/toolbox-talks/studio/${gap.talk_id}`
                        : "/toolbox-talks/ideas"
                    }
                  >
                    <TbtTag variant={gap.severity === "bad" ? "bad" : "warn"}>
                      {gap.gap_type === "mandatory_unsigned"
                        ? "Sign-offs needed"
                        : gap.gap_type === "plan_draft_needed"
                          ? "Draft needed"
                          : "High priority"}
                    </TbtTag>
                    <span>{gap.label}</span>
                  </Link>
                </li>
              ))
            ) : (
              <li className="text-tbt-mute">
                No recorded gaps in the new programme.
              </li>
            )}
          </ul>
        </TbtCard>
        <TbtCard className="p-6">
          <TbtCardTitle>Signing progress</TbtCardTitle>
          <div className="mt-4 space-y-5">
            {data.progress
              .filter((p) => p.group_key !== "all")
              .map((p) => (
                <div key={p.group_key}>
                  <div className="flex justify-between gap-3">
                    <strong className="capitalize">
                      {p.group_key === "driver" ? "Drivers" : p.group_key}
                    </strong>
                    <span>
                      {p.required_signoffs
                        ? `${Math.round(((p.recorded_signoffs ?? 0) / p.required_signoffs) * 100)}%`
                        : "Not started"}
                    </span>
                  </div>
                  <Progress
                    className="mt-2 h-2"
                    value={
                      p.required_signoffs
                        ? ((p.recorded_signoffs ?? 0) / p.required_signoffs) *
                          100
                        : 0
                    }
                  />
                  <p className="mt-2 text-sm text-tbt-mute">
                    {p.recorded_signoffs} of {p.required_signoffs} sign-offs ·{" "}
                    {p.people} people
                  </p>
                  {!!p.mandatory_outstanding && (
                    <p className="text-sm text-tbt-bad">
                      {p.mandatory_outstanding} mandatory outstanding
                    </p>
                  )}
                </div>
              ))}
          </div>
        </TbtCard>
      </div>
      {suggestion && (
        <TbtCard className="border-tbt-claude bg-tbt-claude-bg p-6">
          <TbtCardTitle className="flex items-center gap-2 text-tbt-claude">
            <Sparkles className="size-5" />
            Claude suggestion
          </TbtCardTitle>
          <p className="mt-2">
            <strong>{suggestion.law.title}</strong> ({suggestion.law.effective}) is
            marked “Check”, and {suggestion.ideas.map((i) => i.code).join(" and ")}{" "}
            {suggestion.ideas.length === 1 ? "has" : "have"} not been written yet.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {can("write_talks") && (
              <TbtButton
                variant="claude"
                onClick={() =>
                  setWrite({
                    ideaId: suggestion.ideas[0].id,
                    topic: suggestion.ideas[0].topic,
                    audience: suggestion.ideas[0].audience,
                    format: "shared",
                  })
                }
              >
                Draft shared talk
              </TbtButton>
            )}
            <TbtButton variant="secondary" asChild>
              <Link to="/toolbox-talks/law">Open law watch</Link>
            </TbtButton>
          </div>
        </TbtCard>
      )}
      <section className="border-y border-tbt-line py-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <TbtCardTitle>Existing library</TbtCardTitle>
            <p className="mt-1 text-sm text-tbt-mute">
              {data.legacy.filter((t) => t.is_published).length} published talks
              · {data.bank} banked drafts · original signatures retained
            </p>
          </div>
          <TbtButton variant="secondary" asChild>
            <Link to="/toolbox-talks/reconciliation">Check copied sign-offs</Link>
          </TbtButton>
          <TbtButton variant="secondary" asChild>
            <Link to="/toolbox-talks?view=bank">
              Open existing bank
              <ArrowRight />
            </Link>
          </TbtButton>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.legacy
            .filter((t) => t.is_published)
            .slice(0, 6)
            .map((t) => (
              <TbtCard
                key={t.id}
                className="flex flex-col border-t-4 border-t-tbt-ok p-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <TbtTag variant="dark">{t.reference_code}</TbtTag>
                  <TbtTag variant="ok">Published</TbtTag>
                </div>
                <h3 className="my-4 flex-1 font-tbt-heading text-[22px] font-semibold leading-7">
                  {t.title}
                </h3>
                <TbtButton variant="secondary" asChild>
                  <Link to={`/toolbox-talks/${t.id}`}>
                    View talk
                    <ArrowRight />
                  </Link>
                </TbtButton>
              </TbtCard>
            ))}
        </div>
      </section>
      <section>
        <TbtCardTitle>Recent studio activity</TbtCardTitle>
        <div className="mt-4 divide-y divide-tbt-line">
          {data.talks.slice(0, 6).map((t) => (
            <Link
              key={t.id}
              className="flex min-h-16 flex-wrap items-center justify-between gap-3 py-3"
              to={`/toolbox-talks/studio/${t.id}`}
            >
              <span>
                <strong>TBT-{t.number}</strong> · {t.title}
              </span>
              <TbtTag
                variant={
                  t.status === "drafting" || t.status === "in_review"
                    ? "warn"
                    : "ok"
                }
              >
                {statusLabel(t.status)}
              </TbtTag>
            </Link>
          ))}
          {!data.talks.length && (
            <p className="py-4 text-tbt-mute">No studio drafts yet.</p>
          )}
        </div>
      </section>
      <section>
        <TbtCardTitle>Recent sessions</TbtCardTitle>
        <div className="mt-4 divide-y divide-tbt-line">
          {data.sessions.length ? (
            data.sessions.map((s) => {
              const talk = data.talks.find((t) => t.id === s.talk_id);
              return (
                <Link
                  key={s.id}
                  to={`/toolbox-talks/sessions?session=${s.id}`}
                  className="flex min-h-11 flex-wrap items-center justify-between gap-3 py-3"
                >
                  <span>
                    {londonDateTime(s.date_time)} ·{" "}
                    {talk ? `TBT-${talk.number} · ${talk.title}` : "Talk"} ·{" "}
                    {s.group_label ?? s.site ?? "Session"}
                  </span>
                  <TbtTag variant={s.status === "closed" ? "ok" : "warn"}>
                    {s.status === "closed" ? "Closed" : "Open"}
                  </TbtTag>
                </Link>
              );
            })
          ) : (
            <p className="py-4 text-tbt-mute">
              No sessions recorded in the new programme.
            </p>
          )}
        </div>
      </section>
      <WriteWithClaudeDialog
        open={!!write}
        onOpenChange={(open) => !open && setWrite(null)}
        prefill={write ?? undefined}
      />
      <StartSessionDialog talk={run} onClose={() => setRun(null)} />
    </div>
  );
}
