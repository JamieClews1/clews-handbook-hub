import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtLoadState } from "@/components/tbt/TbtField";
import { londonDate } from "@/lib/tbt/data";

/** Every member of staff: the talks published to their team, and whether they have signed each one. */
export default function TbtMyTalksPage() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["tbt-my-talks", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const [profile, talks, signatures] = await Promise.all([
        supabase.from("profiles").select("user_types").eq("id", user!.id).maybeSingle(),
        supabase.from("tbt_talks").select("id,number,title,mandatory,audience_groups,current_version_id,duration_minutes").eq("status", "published").order("number", { ascending: false }),
        supabase.from("tbt_signatures").select("talk_id,version_id,signed_at").eq("user_id", user!.id),
      ]);
      for (const r of [profile, talks, signatures]) if (r.error) throw r.error;
      const groups = (profile.data?.user_types ?? []) as string[];
      return {
        talks: (talks.data ?? []).filter(t => t.audience_groups.some(g => groups.includes(g))),
        signatures: signatures.data ?? [],
      };
    },
  });
  const talks = query.data?.talks ?? [];
  const signedAt = (t: { id: string; current_version_id: string | null }) => query.data?.signatures.find(s => s.talk_id === t.id && s.version_id === t.current_version_id)?.signed_at;
  const outstanding = talks.filter(t => !signedAt(t));
  return (
    <div className="tbt-module min-h-full bg-tbt-canvas text-tbt-ink">
      <div className="tbt-stripes px-5 py-5 sm:px-8">
        <h1 className="font-tbt-heading text-[40px] font-bold leading-[1.1]">My Toolbox Talks</h1>
        <p className="font-tbt-sub text-base font-medium">Clews Recycling · Read each talk and sign it</p>
      </div>
      <div className="mx-auto w-full max-w-4xl space-y-4 p-4 sm:p-8">
        <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="your talks" />
        {query.data && (
          <>
            <p className="text-[16px]">{talks.length === 0 ? "No talks have been published to your team yet." : outstanding.length ? `${outstanding.length} of ${talks.length} talks still to sign.` : `All ${talks.length} talks signed.`}</p>
            <ul className="space-y-3">
              {[...outstanding, ...talks.filter(t => signedAt(t))].map(t => {
                const at = signedAt(t);
                return (
                  <li key={t.id}>
                    <TbtCard className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <TbtTag variant="dark">TBT-{t.number}</TbtTag>
                          {t.mandatory && <TbtTag variant="bad">Mandatory</TbtTag>}
                          {at ? <TbtTag variant="ok"><Check />Signed {londonDate(at)}</TbtTag> : <TbtTag variant="warn">To sign</TbtTag>}
                        </div>
                        <h2 className="mt-1 font-tbt-heading text-[22px] font-bold leading-7">{t.title}</h2>
                        <p className="text-[14px] text-tbt-mute">About {t.duration_minutes} minutes</p>
                      </div>
                      <TbtButton variant={at ? "secondary" : "primary"} asChild><Link to={`/toolbox-talks/read/${t.id}`}>{at ? "Read again" : "Read and sign"}</Link></TbtButton>
                    </TbtCard>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
