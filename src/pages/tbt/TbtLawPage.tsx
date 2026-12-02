import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtDataTable } from "@/components/tbt/TbtDataTable";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtInput, TbtLoadState, TbtPageTitle, TbtSelect, TbtTextarea } from "@/components/tbt/TbtField";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { errorText, londonDate, type TbtLawItem } from "@/lib/tbt/data";
import { toast } from "sonner";

const VERIFICATION = { confirmed: { label: "Confirmed", tag: "ok" }, check: { label: "Check", tag: "warn" }, planned: { label: "Planned", tag: "info" } } as const;
const blank = { id: "", title: "", effective: "", affects: "", meaning: "", status_note: "", verification: "check", source_url: "", linked: "" };
/** A law item needs looking at again when it has never been checked or was last checked over 90 days ago. */
export const recheckDue = (lastChecked: string | null, today = new Date()) =>
  !lastChecked || (today.getTime() - new Date(`${lastChecked}T00:00:00Z`).getTime()) / 86400000 > 90;

export default function TbtLawPage() {
  const { can } = useTbtRoles();
  const admin = can("manage_law_watch");
  const queryClient = useQueryClient();
  const [form, setForm] = useState<typeof blank | null>(null);
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["tbt-law"],
    queryFn: async () => {
      const [items, ideas] = await Promise.all([
        supabase.from("tbt_law_items").select("*").order("title"),
        supabase.from("tbt_ideas").select("code,topic,talk_id"),
      ]);
      if (items.error) throw items.error; if (ideas.error) throw ideas.error;
      return { items: items.data ?? [], ideas: ideas.data ?? [] };
    },
  });
  const refresh = () => { for (const key of ["tbt-law", "tbt-dashboard"]) queryClient.invalidateQueries({ queryKey: [key] }); };
  const run = async (work: () => PromiseLike<{ error: { message: string } | null }>, done: string) => {
    setBusy(true);
    try { const { error } = await work(); if (error) throw error; toast.success(done); refresh(); return true; }
    catch (e) { toast.error(errorText(e)); return false; } finally { setBusy(false); }
  };
  const save = async () => {
    if (!form) return;
    const url = form.source_url.trim();
    if (url && !/^https?:\/\//i.test(url)) { toast.error("The source link must start with http:// or https://"); return; }
    const row = {
      title: form.title.trim(), effective: form.effective.trim() || null, affects: form.affects.trim() || null, meaning: form.meaning.trim() || null,
      status_note: form.status_note.trim() || null, verification: form.verification as TbtLawItem["verification"], source_url: url || null,
      linked_idea_codes: form.linked.split(/[,\s]+/).map(c => c.trim().toUpperCase()).filter(Boolean),
    };
    const ok = await run(() => (form.id ? supabase.from("tbt_law_items").update(row).eq("id", form.id) : supabase.from("tbt_law_items").insert(row)), "Law item saved");
    if (ok) setForm(null);
  };
  const edit = (i: TbtLawItem) => setForm({ id: i.id, title: i.title, effective: i.effective ?? "", affects: i.affects ?? "", meaning: i.meaning ?? "", status_note: i.status_note ?? "", verification: i.verification, source_url: i.source_url ?? "", linked: i.linked_idea_codes.join(", ") });

  return (
    <div className="space-y-5">
      <TbtPageTitle title="Law watch" note="Changes in the law that affect our talks. Claude reads the Confirmed, Check or Planned mark, so a talk never states an unconfirmed date as fact. Re-check each item at least every 90 days.">
        {admin && <TbtButton variant="secondary" onClick={() => setForm(blank)}><Plus />Add law item</TbtButton>}
      </TbtPageTitle>
      <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="the law watch list" />
      {query.data && (
        <TbtDataTable
          caption="Law watch" rows={query.data.items} rowKey={i => i.id} empty="No law items yet."
          columns={[
            { key: "title", header: "Change", cell: i => (<><strong>{i.title}</strong>{i.status_note && <p className="mt-1 text-[14px] text-tbt-mute">{i.status_note}</p>}</>) },
            { key: "effective", header: "From", cell: i => i.effective || "—" },
            { key: "affects", header: "Who it affects", cell: i => i.affects || "—" },
            { key: "meaning", header: "What it means", cell: i => i.meaning || "—", className: "min-w-[16rem]" },
            { key: "verification", header: "Status", cell: i => <TbtTag variant={VERIFICATION[i.verification].tag}>{VERIFICATION[i.verification].label}</TbtTag> },
            { key: "ideas", header: "Linked ideas", cell: i => i.linked_idea_codes.length
              ? <span className="flex flex-wrap gap-1">{i.linked_idea_codes.map(code => { const idea = query.data.ideas.find(x => x.code === code); return <TbtTag key={code} variant={idea?.talk_id ? "ok" : "neutral"}>{code}{idea ? (idea.talk_id ? " written" : " to write") : ""}</TbtTag>; })}</span> : "—" },
            { key: "checked", header: "Last checked", cell: i => (
              <div className="space-y-1">
                <p>{i.last_checked ? londonDate(`${i.last_checked}T12:00:00Z`) : "Never"}</p>
                {recheckDue(i.last_checked) && <TbtTag variant="bad">Re-check due</TbtTag>}
              </div>
            ) },
            { key: "actions", header: "", cell: i => (
              <div className="flex flex-wrap gap-2">
                {i.source_url && /^https?:\/\//i.test(i.source_url) && <TbtButton variant="ghost" asChild><a href={i.source_url} target="_blank" rel="noopener noreferrer"><ExternalLink />Source</a></TbtButton>}
                {admin && <TbtButton variant="secondary" disabled={busy} onClick={() => run(() => supabase.from("tbt_law_items").update({ last_checked: new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }) }).eq("id", i.id), "Marked as checked today")}>Mark checked</TbtButton>}
                {admin && <TbtButton variant="ghost" onClick={() => edit(i)}>Edit</TbtButton>}
              </div>
            ) },
          ]}
        />
      )}
      <Dialog open={!!form} onOpenChange={o => !o && setForm(null)}>
        <DialogContent className="tbt-module max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle className="font-tbt-heading text-2xl">{form?.id ? "Edit law item" : "Add law item"}</DialogTitle><DialogDescription>Mark it Confirmed only when you have checked the official source.</DialogDescription></DialogHeader>
          {form && (
            <>
              <TbtInput label="Change" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <TbtInput label="Comes into force" value={form.effective} onChange={e => setForm({ ...form, effective: e.target.value })} />
                <TbtSelect label="Status" value={form.verification} onChange={v => setForm({ ...form, verification: v })} options={Object.entries(VERIFICATION).map(([value, v]) => ({ value, label: v.label }))} />
              </div>
              <TbtInput label="Who it affects" value={form.affects} onChange={e => setForm({ ...form, affects: e.target.value })} />
              <TbtTextarea label="What it means for us" rows={3} value={form.meaning} onChange={e => setForm({ ...form, meaning: e.target.value })} />
              <TbtTextarea label="Note on how certain this is" rows={2} value={form.status_note} onChange={e => setForm({ ...form, status_note: e.target.value })} />
              <TbtInput label="Source link" type="url" value={form.source_url} onChange={e => setForm({ ...form, source_url: e.target.value })} />
              <TbtInput label="Linked idea codes (e.g. D16, Y14)" value={form.linked} onChange={e => setForm({ ...form, linked: e.target.value })} />
              <TbtButton disabled={busy || form.title.trim().length < 3} onClick={save}>Save</TbtButton>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
