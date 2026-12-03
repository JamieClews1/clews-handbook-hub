import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard, TbtCardTitle } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { TbtDataTable } from "@/components/tbt/TbtDataTable";
import { TbtInput, TbtLoadState, TbtPageTitle, TbtTextarea } from "@/components/tbt/TbtField";
import { errorText, londonDate } from "@/lib/tbt/data";
import { standardRows, validStandard, type StandardRule } from "@/lib/tbt/standard";

/** The house writing standard. The Talk creator and Claude both read the active version; only the admin can change which is active. */
export default function TbtStandardPage() {
  const { can } = useTbtRoles();
  const admin = can("manage_standard");
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<{ sections: StandardRule[]; rules: StandardRule[] } | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["tbt-standard"],
    queryFn: async () => {
      const { data, error } = await supabase.from("tbt_standard").select("*").order("version", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const state = <TbtLoadState loading={query.isLoading} error={query.isError} retry={() => query.refetch()} what="the writing standard" />;
  if (query.isLoading || query.isError) return state;
  const versions = query.data ?? [];
  const active = versions.find(v => v.active) ?? null;
  const shown = versions.find(v => v.id === viewId) ?? active ?? versions[0] ?? null;
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["tbt-standard"] });
    queryClient.invalidateQueries({ queryKey: ["tbt-studio-support"] });
  };

  const saveNew = async () => {
    if (!editing) return;
    const problem = validStandard(editing.sections, editing.rules);
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try {
      const version = Math.max(0, ...versions.map(v => v.version)) + 1;
      const { data, error } = await supabase.from("tbt_standard").insert({
        version, active: false,
        sections: editing.sections.map((s, i) => ({ order: i + 1, name: s.name.trim(), rule: s.rule.trim() })),
        rules: editing.rules.map(r => ({ name: r.name.trim(), rule: r.rule.trim() })),
      }).select("id").single();
      if (error) throw error;
      setEditing(null); setViewId(data.id); refresh();
      toast.success(`Version ${version} saved. It is not in use until it is made active.`);
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  };
  const activate = async (id: string, version: number) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc("tbt_activate_standard", { _standard_id: id });
      if (error) throw error;
      refresh();
      toast.success(`Version ${version} is now the active writing standard.`);
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  };

  const editList = (key: "sections" | "rules", title: string) => editing && (
    <TbtCard className="space-y-3 p-5">
      <TbtCardTitle>{title}</TbtCardTitle>
      {editing[key].map((row, i) => (
        <div key={i} className="grid gap-3 border-b border-tbt-line pb-3 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)_44px]">
          <TbtInput label={key === "sections" ? `Section ${i + 1}` : "Rule name"} value={row.name}
            onChange={e => setEditing({ ...editing, [key]: editing[key].map((r, j) => (j === i ? { ...r, name: e.target.value } : r)) })} />
          <TbtTextarea label="Rule" rows={2} value={row.rule}
            onChange={e => setEditing({ ...editing, [key]: editing[key].map((r, j) => (j === i ? { ...r, rule: e.target.value } : r)) })} />
          <TbtButton variant="ghost" className="self-end px-0" aria-label={`Remove ${row.name || "row"}`}
            onClick={() => setEditing({ ...editing, [key]: editing[key].filter((_, j) => j !== i) })}><Trash2 /></TbtButton>
        </div>
      ))}
      <TbtButton variant="secondary" onClick={() => setEditing({ ...editing, [key]: [...editing[key], { name: "", rule: "" }] })}><Plus />Add {key === "sections" ? "section" : "rule"}</TbtButton>
    </TbtCard>
  );

  return (
    <div className="space-y-6">
      <TbtPageTitle title="Writing standard" note="The rules every talk is written and checked against. The Talk creator and Claude both read the active version.">
        {admin && !editing && shown && (
          <TbtButton onClick={() => setEditing({ sections: standardRows(shown.sections), rules: standardRows(shown.rules) })}>Edit as a new version</TbtButton>
        )}
      </TbtPageTitle>
      {editing ? (
        <>
          <p className="rounded-[10px] bg-tbt-warn-bg p-4 text-[15px] text-tbt-ink">You are writing a new version. Saving does not change the standard in use; it has to be made active afterwards.</p>
          {editList("sections", "Section rules")}
          {editList("rules", "General rules")}
          <div className="flex flex-wrap gap-2">
            <TbtButton disabled={busy} onClick={saveNew}>Save as new version</TbtButton>
            <TbtButton variant="secondary" disabled={busy} onClick={() => setEditing(null)}>Cancel</TbtButton>
          </div>
        </>
      ) : shown ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <TbtTag variant="dark">Version {shown.version}</TbtTag>
            <TbtTag variant={shown.active ? "ok" : "warn"}>{shown.active ? "Active" : "Not in use"}</TbtTag>
            {admin && !shown.active && <TbtButton disabled={busy} onClick={() => activate(shown.id, shown.version)}>Make version {shown.version} active</TbtButton>}
          </div>
          <section className="space-y-3">
            <TbtCardTitle>Section rules</TbtCardTitle>
            <TbtDataTable rows={standardRows(shown.sections).map((r, i) => ({ ...r, n: i + 1 }))} rowKey={r => String(r.n)}
              columns={[{ key: "n", header: "#", cell: r => r.n }, { key: "name", header: "Section", cell: r => <strong>{r.name}</strong> }, { key: "rule", header: "Rule", cell: r => r.rule }]} />
          </section>
          <section className="space-y-3">
            <TbtCardTitle>General rules</TbtCardTitle>
            <TbtDataTable rows={standardRows(shown.rules).map((r, i) => ({ ...r, n: i + 1 }))} rowKey={r => String(r.n)} empty="No general rules in this version."
              columns={[{ key: "name", header: "Rule", cell: r => <strong>{r.name}</strong> }, { key: "rule", header: "What it means", cell: r => r.rule }]} />
          </section>
        </>
      ) : <p className="text-tbt-mute">No writing standard has been recorded yet.</p>}
      <section className="space-y-3">
        <TbtCardTitle>Version history</TbtCardTitle>
        <TbtDataTable rows={versions} rowKey={v => v.id} onRowClick={v => { setEditing(null); setViewId(v.id); }}
          columns={[
            { key: "version", header: "Version", cell: v => `Version ${v.version}` },
            { key: "status", header: "Status", cell: v => <TbtTag variant={v.active ? "ok" : "neutral"}>{v.active ? "Active" : "Not in use"}</TbtTag> },
            { key: "rows", header: "Rules", cell: v => `${standardRows(v.sections).length} sections · ${standardRows(v.rules).length} general` },
            { key: "date", header: "Saved", cell: v => londonDate(v.created_at) },
          ]} />
      </section>
    </div>
  );
}
