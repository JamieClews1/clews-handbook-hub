import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard, TbtCardTitle } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtLoadState } from "@/components/tbt/TbtField";
import { TbtTalkRecordDialog } from "@/components/tbt/TbtTalkRecordDialog";
import { londonDate } from "@/lib/tbt/data";
import { statusLabel } from "@/lib/tbt/studio";

/** Dashboard list of published and previously signed talks, each opening its sign-offs and history in the new records. */
export function TbtTalkHistorySection() {
  const [open, setOpen] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["tbt-talk-history-list"],
    queryFn: async () => {
      const [talks, signatures] = await Promise.all([
        supabase.from("tbt_talks").select("id,number,title,status").order("number", { ascending: false }),
        supabase.from("tbt_signatures").select("talk_id,signed_at").limit(10000),
      ]);
      if (talks.error) throw talks.error;
      if (signatures.error) throw signatures.error;
      const byTalk = new Map<string, string[]>();
      for (const s of signatures.data ?? []) byTalk.set(s.talk_id, [...(byTalk.get(s.talk_id) ?? []), s.signed_at]);
      return {
        total: signatures.data?.length ?? 0,
        talks: (talks.data ?? [])
          .map(t => ({ ...t, signed: (byTalk.get(t.id) ?? []).sort((a, b) => new Date(a).getTime() - new Date(b).getTime()) }))
          .filter(t => t.status === "published" || t.signed.length > 0),
      };
    },
  });
  const data = query.data;
  return (
    <section className="border-y border-tbt-line py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <TbtCardTitle>Talk history and sign-offs</TbtCardTitle>
          <p className="mt-1 text-sm text-tbt-mute">
            {data ? `${data.talks.length} talks · ${data.total} sign-offs on record, including those taken on the earlier Toolbox Talks page` : "Published talks and everyone who signed them"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <TbtButton variant="secondary" asChild><Link to="/toolbox-talks/sessions">All sessions</Link></TbtButton>
          <TbtButton variant="ghost" asChild><Link to="/toolbox-talks/reconciliation">Check copied sign-offs</Link></TbtButton>
        </div>
      </div>
      <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="the talk history" />
      {data && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.talks.map(t => (
            <TbtCard key={t.id} className="flex flex-col border-t-4 border-t-tbt-ok p-5">
              <div className="flex items-center justify-between gap-3">
                <TbtTag variant="dark">TBT-{t.number}</TbtTag>
                <TbtTag variant={t.status === "published" ? "ok" : "neutral"}>{statusLabel(t.status)}</TbtTag>
              </div>
              <h3 className="mt-3 font-tbt-heading text-[21px] font-semibold leading-7">{t.title}</h3>
              <p className="mb-4 mt-1 flex-1 text-[14px] text-tbt-mute">
                {t.signed.length
                  ? `${t.signed.length} ${t.signed.length === 1 ? "sign-off" : "sign-offs"} · last signed ${londonDate(t.signed[t.signed.length - 1])}`
                  : "No sign-offs yet"}
              </p>
              <TbtButton variant="secondary" onClick={() => setOpen(t.id)}>Sign-offs and history</TbtButton>
            </TbtCard>
          ))}
          {data.talks.length === 0 && <p className="text-[15px] text-tbt-mute">No talks have been published yet.</p>}
        </div>
      )}
      <TbtTalkRecordDialog talkId={open} onClose={() => setOpen(null)} />
    </section>
  );
}
