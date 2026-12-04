import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtSignaturePad } from "@/components/tbt/TbtSignaturePad";
import { DECLARATIONS, LANGUAGES, errorText, londonDateTime, talkContent, type TbtLanguage } from "@/lib/tbt/data";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { TBT_DASHBOARD_PATH } from "@/lib/tbt/routes";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Context = {
  talk: { id: string; number: number; title: string; duration_minutes: number; mandatory: boolean };
  version: { id: string; version_no: number } & Record<string, unknown>;
  translations: { language: TbtLanguage; content: unknown }[];
  session: { id: string; status: string; date_time: string; group_label: string | null } | null;
  signed_at: string | null;
  shared_account: boolean;
};

/** Read a talk in your own language and sign it. Reached from My talks (a published talk)
 *  or from a View & Sign link sent after a session. */
export default function TbtSignPage() {
  const { sessionId, talkId } = useParams();
  const id = sessionId ?? talkId ?? "";
  const queryClient = useQueryClient();
  const [language, setLanguage] = useState<TbtLanguage>("en");
  const [busy, setBusy] = useState(false);
  const opened = useRef(Date.now());
  const query = useQuery({
    queryKey: ["tbt-sign", sessionId ? "session" : "talk", id],
    enabled: UUID.test(id),
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("tbt_sign_context", sessionId ? { _session_id: id } : { _talk_id: id });
      if (error) throw error;
      return data as unknown as Context;
    },
  });
  useEffect(() => { opened.current = Date.now(); }, [id]);

  const frame = (body: React.ReactNode) => (
    <div className="tbt-module min-h-screen bg-tbt-canvas text-tbt-ink">
      <div className="tbt-stripes px-5 py-4">
        <p className="font-tbt-heading text-[28px] font-bold leading-8">Toolbox Talk</p>
        <p className="font-tbt-sub text-[15px] font-medium">Clews Recycling · Read and sign</p>
      </div>
      <main className="mx-auto w-full max-w-3xl space-y-5 p-4 sm:p-8">{body}</main>
    </div>
  );
  if (!UUID.test(id)) return frame(<p className="text-lg">This link is not valid.</p>);
  if (query.isLoading) return frame(<p role="status" className="text-lg">Loading the talk…</p>);
  if (query.isError || !query.data)
    return frame(
      <TbtCard className="space-y-3 p-5">
        <p role="alert" className="text-lg">{errorText(query.error, "This talk could not be opened.")}</p>
        <TbtButton asChild><Link to="/toolbox-talks/my">My talks</Link></TbtButton>
      </TbtCard>,
    );
  const ctx = query.data;
  const translation = ctx.translations.find(t => t.language === language);
  const content = language === "en" || !translation ? talkContent(ctx.version) : talkContent(translation.content);
  const closed = ctx.session?.status === "closed";
  const sign = async (svg: string) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc("tbt_sign_talk", {
        _talk_id: ctx.talk.id, _session_id: ctx.session?.id ?? null, _language: language, _signature_svg: svg,
        _read_seconds: Math.round((Date.now() - opened.current) / 1000),
      });
      if (error) throw error;
      toast.success("Signed. Thank you.");
      await query.refetch();
      queryClient.invalidateQueries({ queryKey: ["tbt-my-talks"] });
    } catch (e) { toast.error(errorText(e, "Your signature could not be saved.")); } finally { setBusy(false); }
  };
  const block = (title: string, items: string[], numbered = false) =>
    items.length > 0 && (
      <section>
        <h2 className="font-tbt-heading text-[24px] font-bold">{title}</h2>
        {numbered
          ? <ol className="mt-2 list-decimal space-y-1.5 pl-6 text-[17px] leading-7">{items.map((x, i) => <li key={i}>{x}</li>)}</ol>
          : <ul className="mt-2 list-disc space-y-1.5 pl-6 text-[17px] leading-7">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>}
      </section>
    );
  return frame(
    <>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <TbtTag variant="dark">TBT-{ctx.talk.number}</TbtTag>
          <TbtTag>Version {ctx.version.version_no}</TbtTag>
          {ctx.talk.mandatory && <TbtTag variant="bad">Mandatory</TbtTag>}
        </div>
        <h1 className="mt-2 font-tbt-heading text-[34px] font-bold leading-10">{content.title || ctx.talk.title}</h1>
        <p className="text-[15px] text-tbt-mute">About {ctx.talk.duration_minutes} minutes{ctx.session ? ` · Talk given ${londonDateTime(ctx.session.date_time)}` : ""}</p>
      </div>
      <div role="group" aria-label="Language" className="flex flex-wrap gap-2">
        {LANGUAGES.filter(l => l.code === "en" || ctx.translations.some(t => t.language === l.code)).map(l => (
          <button key={l.code} type="button" aria-pressed={language === l.code} onClick={() => setLanguage(l.code)}
            className={cn("min-h-11 rounded-lg border px-4 text-[15px] font-semibold", language === l.code ? "border-tbt-ink bg-tbt-ink text-white" : "border-tbt-line bg-tbt-surface")}>
            {l.name}
          </button>
        ))}
      </div>
      <TbtCard className="space-y-6 p-5 sm:p-7">
        {content.why.trim() && <section><h2 className="font-tbt-heading text-[24px] font-bold">Why we are talking about this</h2><p className="mt-2 whitespace-pre-wrap text-[17px] leading-7">{content.why}</p></section>}
        {block("Key hazards", content.key_hazards)}
        {block("What we expect from you", content.expectations.shared)}
        {block("Drivers", content.expectations.drivers)}
        {block("Yard", content.expectations.yard)}
        {block("In an emergency", content.expectations.emergency_steps, true)}
        {block("Key messages", content.key_messages, true)}
      </TbtCard>
      <TbtCard className="space-y-3 border-2 border-tbt-ink p-5">
        {ctx.signed_at ? (
          <p className="flex items-center gap-2 text-[18px] font-semibold text-tbt-ok"><Check className="size-5" />You signed this talk on {londonDateTime(ctx.signed_at)}.</p>
        ) : ctx.shared_account ? (
          <p className="text-[17px]">This is a shared account, so it cannot sign. Sign in with your own account to sign this talk.</p>
        ) : closed ? (
          <p className="text-[17px]">This session has been closed, so this link can no longer be used to sign. Ask your supervisor.</p>
        ) : (
          <>
            <h2 className="font-tbt-heading text-[24px] font-bold">Sign</h2>
            <p className="text-[18px] font-semibold leading-7">{DECLARATIONS[language]}</p>
            {language !== "en" && <p className="text-[14px] text-tbt-mute">{DECLARATIONS.en}</p>}
            <TbtSignaturePad onConfirm={sign} busy={busy} />
          </>
        )}
      </TbtCard>
      <TbtButton variant="ghost" asChild><Link to={TBT_DASHBOARD_PATH}>Back to Toolbox Talk Dashboard</Link></TbtButton>
    </>,
  );
}
