import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtDataTable } from "@/components/tbt/TbtDataTable";
import { TbtLoadState, TbtPageTitle } from "@/components/tbt/TbtField";
import { reconcile, talkNumberOf } from "@/lib/tbt/reconcile";

const tally = (rows: { key: number }[]) => rows.reduce((m, r) => m.set(r.key, (m.get(r.key) ?? 0) + 1), new Map<number, number>());

/** Old and new sign-off totals side by side, so the copy from the earlier Toolbox Talks page can be checked. */
export default function TbtReconciliationPage() {
  const query = useQuery({
    queryKey: ["tbt-reconciliation"],
    queryFn: async () => {
      const [legacy, staff, guests, talks, signatures] = await Promise.all([
        supabase.from("toolbox_talks").select("id,reference_code"),
        supabase.from("toolbox_talk_signatures").select("toolbox_talk_id"),
        supabase.from("toolbox_talk_guest_signatures").select("toolbox_talk_id"),
        supabase.from("tbt_talks").select("id,number,title"),
        supabase.from("tbt_signatures").select("talk_id"),
      ]);
      for (const r of [legacy, staff, guests, talks, signatures]) if (r.error) throw r.error;
      const oldNumber = new Map((legacy.data ?? []).map(t => [t.id, talkNumberOf(t.reference_code)]));
      const newNumber = new Map((talks.data ?? []).map(t => [t.id, t.number]));
      return reconcile(
        talks.data ?? [],
        tally([...(staff.data ?? []), ...(guests.data ?? [])].map(s => ({ key: oldNumber.get(s.toolbox_talk_id) ?? NaN }))),
        tally((signatures.data ?? []).map(s => ({ key: newNumber.get(s.talk_id) ?? NaN }))),
      );
    },
  });
  const state = <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="the sign-off totals" />;
  if (!query.data) return state;
  const r = query.data;
  return (
    <div className="space-y-6">
      <TbtPageTitle title="Copied sign-offs" note="Sign-off totals on the earlier Toolbox Talks page beside the totals in the new records. New sign-offs taken since the copy make the new total higher." />
      <p className="flex flex-wrap items-center gap-2 text-[15px]">
        <TbtTag variant={r.allMatch ? "ok" : "bad"}>{r.allMatch ? "Totals match" : "Totals differ"}</TbtTag>
        {r.before} sign-offs before · {r.after} in the new records
      </p>
      <TbtDataTable rows={r.rows} rowKey={x => String(x.number)} empty="No sign-offs are recorded yet."
        columns={[
          { key: "talk", header: "Talk", cell: x => `TBT-${x.number}` },
          { key: "title", header: "Title", cell: x => x.title },
          { key: "before", header: "Earlier page", cell: x => x.before },
          { key: "after", header: "New records", cell: x => x.after },
          { key: "match", header: "Check", cell: x => <TbtTag variant={x.match ? "ok" : "bad"}>{x.match ? "Match" : "Differs"}</TbtTag> },
        ]} />
    </div>
  );
}
