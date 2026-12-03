import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { jsPDF } from "jspdf";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtInput } from "@/components/tbt/TbtField";
import { GROUPS, GROUP_LABEL, LANGUAGES, errorText, talkContent, type TbtLanguage } from "@/lib/tbt/data";
import { talkPdf } from "@/lib/tbt/preview";
import { useUnicodeFont } from "@/lib/pdf-fonts";
import { toast } from "sonner";

export interface SessionTalk { id: string; number: number | null; title: string | null; current_version_id: string | null; audience_groups: string[] | null }

/** Start giving a talk now. The session records who it was for; signatures are added on the next screen. */
/** With signOnly the session opens on its signing step, for a talk that was printed and given away from the screen. */
export function StartSessionDialog({ talk, onClose, signOnly = false }: { talk: SessionTalk | null; onClose: () => void; signOnly?: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [groups, setGroups] = useState<string[]>([]);
  const [site, setSite] = useState("Yard office");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (talk) setGroups(talk.audience_groups ?? []); }, [talk]);

  // Printable copies: English always, plus each language with a saved translation of this version.
  const versionId = talk?.current_version_id ?? null;
  const copies = useQuery({
    queryKey: ["tbt-print-copies", talk?.id, versionId],
    enabled: !!talk && !!versionId,
    queryFn: async () => {
      const [talkRow, version, translations] = await Promise.all([
        supabase.from("tbt_talks").select("*").eq("id", talk!.id).single(),
        supabase.from("tbt_talk_versions").select("*").eq("id", versionId!).single(),
        supabase.from("tbt_talk_translations").select("language,content").eq("version_id", versionId!).eq("status", "approved"),
      ]);
      for (const r of [talkRow, version, translations]) if (r.error) throw r.error;
      return { talk: talkRow.data!, version: version.data!, translations: translations.data ?? [] };
    },
  });
  const [downloading, setDownloading] = useState<TbtLanguage | null>(null);
  const download = async (language: TbtLanguage) => {
    const d = copies.data;
    if (!d) return;
    setDownloading(language);
    try {
      let pdf: jsPDF;
      if (language === "en") pdf = talkPdf(d.talk, d.version);
      else {
        const doc = new jsPDF();
        const font = await useUnicodeFont(doc);
        if (font === "helvetica") throw new Error("The lettering for this language could not be loaded. Check the connection and try again.");
        pdf = talkPdf(d.talk, d.version, { language, content: talkContent(d.translations.find(t => t.language === language)?.content), doc, font });
      }
      pdf.save(`TBT-${d.talk.number}-${LANGUAGES.find(l => l.code === language)?.name ?? language}.pdf`);
    } catch (e) {
      toast.error(errorText(e, "The PDF could not be made."));
    } finally {
      setDownloading(null);
    }
  };
  const available = LANGUAGES.filter(l => l.code === "en" || copies.data?.translations.some(t => t.language === l.code));
  const missing = LANGUAGES.filter(l => !available.includes(l));

  const start = async () => {
    if (!talk?.current_version_id) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.from("tbt_sessions").insert({
        talk_id: talk.id, version_id: talk.current_version_id, site: site.trim() || null,
        group_label: label.trim() || groups.map(g => GROUP_LABEL[g] ?? g).join(" + ") || null,
        audience_groups: groups, delivered_by: user?.id ?? null,
      }).select("id").single();
      if (error) throw error;
      queryClient.invalidateQueries({ queryKey: ["tbt-sessions"] });
      queryClient.invalidateQueries({ queryKey: ["tbt-dashboard"] });
      onClose();
      navigate(`/toolbox-talks/sessions/${data.id}/run${signOnly ? "?step=sign" : ""}`);
    } catch (e) {
      toast.error(errorText(e, "The session could not be started."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!talk} onOpenChange={open => !open && onClose()}>
      <DialogContent className="tbt-module max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-tbt-heading text-2xl">{signOnly ? `Mass sign-off for TBT-${talk?.number}` : `Run TBT-${talk?.number} now`}</DialogTitle>
          <DialogDescription>{talk?.title}. {signOnly ? "For a talk that was printed and given in person: everyone signs on this device, one after another." : "Starting a session does not publish the talk to anyone else."}</DialogDescription>
        </DialogHeader>
        <fieldset>
          <legend className="text-[14px] font-medium text-tbt-mute">Who is this session for?</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {GROUPS.map(g => (
              <label key={g} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-tbt-line bg-tbt-surface px-3 text-[15px] has-[:checked]:border-tbt-primary has-[:checked]:bg-tbt-ok-bg">
                <input type="checkbox" className="size-4" checked={groups.includes(g)} onChange={e => setGroups(prev => (e.target.checked ? [...prev, g] : prev.filter(x => x !== g)))} />
                {GROUP_LABEL[g]}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <p className="text-[14px] font-medium text-tbt-mute">Download to print or hand out</p>
          {copies.isLoading && <p role="status" className="mt-2 text-[15px] text-tbt-mute">Loading the language versions…</p>}
          {copies.isError && <p role="alert" className="mt-2 text-[15px] text-tbt-bad">The language versions could not be loaded.</p>}
          {copies.data && (
            <>
              <div className="mt-2 flex flex-wrap gap-2">
                {available.map(l => (
                  <TbtButton key={l.code} variant="secondary" disabled={!!downloading} onClick={() => download(l.code)}>
                    <Download />{downloading === l.code ? "Preparing…" : l.name}
                  </TbtButton>
                ))}
              </div>
              {missing.length > 0 && <p className="mt-2 text-[14px] text-tbt-mute">No {missing.map(l => l.name).join(", ")} translation saved for this version yet.</p>}
            </>
          )}
        </div>
        <TbtInput label="Where" value={site} onChange={e => setSite(e.target.value)} />
        <TbtInput label="Group name (optional)" placeholder="e.g. Early drivers" value={label} onChange={e => setLabel(e.target.value)} />
        <TbtButton variant="hivis" disabled={busy || groups.length === 0} onClick={start}>{busy ? "Starting…" : signOnly ? "Start signing" : "Start session"}</TbtButton>
      </DialogContent>
    </Dialog>
  );
}
