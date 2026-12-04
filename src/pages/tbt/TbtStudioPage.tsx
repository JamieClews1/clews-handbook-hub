import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Save,
  FileText,
  CheckCheck,
  History,
  Plus,
  Sparkles,
  Lock,
  LockOpen,
  ArrowLeft,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard, TbtCardTitle } from "@/components/tbt/TbtCard";
import { TbtTag } from "@/components/tbt/TbtTag";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TbtDataTable } from "@/components/tbt/TbtDataTable";
import { toast } from "sonner";
import {
  DECLARATION,
  expectations,
  statusLabel,
  studioChecks,
  validTalkTitle,
  type TbtTalk,
  type TbtVersion,
} from "@/lib/tbt/studio";
import { talkPdf } from "@/lib/tbt/preview";
import type { Json } from "@/integrations/supabase/types";
import { StudioClaudePanel, type RewriteRequest } from "@/components/tbt/StudioClaudePanel";
import { approvalBlockedByFacts, sourceList } from "@/lib/tbt/suggestions";
import { closestTalks } from "@/lib/tbt/standard";
import { TbtTalkRecordDialog } from "@/components/tbt/TbtTalkRecordDialog";
import { UnlockTalkDialog } from "@/components/tbt/UnlockTalkDialog";
import { canEditLiveInPlace } from "@/lib/tbt/unlock";
import { TBT_DASHBOARD_PATH } from "@/lib/tbt/routes";

type Draft = { talk: TbtTalk; version: TbtVersion };
const emptyVersion: TbtVersion = {
  id: "",
  talk_id: "",
  version_no: 1,
  why: "",
  key_hazards: [],
  expectations: { shared: [], drivers: [], yard: [], emergency_steps: [] },
  key_messages: [],
  discussion_questions: [],
  sources: [],
  standard_check: null,
  author_type: "human",
  ai_run_id: null,
  approved_at: null,
  approved_by: null,
  unverified_accepted_note: null,
  change_note: null,
  created_at: "",
  created_by: null,
  updated_at: "",
  updated_by: null,
};
const newTalk = (userId: string | null): TbtTalk => ({
  id: "",
  number: 0,
  title: "",
  audience_format: "shared",
  audience_groups: ["driver", "yard"],
  mandatory: false,
  status: "drafting",
  edit_locked: false,
  owner_id: userId,
  approver_id: null,
  current_version_id: null,
  source_idea_id: null,
  paired_talk_id: null,
  area: null,
  season_tags: ["all_year"],
  duration_minutes: 15,
  review_due: null,
  last_run_at: null,
  created_at: "",
  created_by: null,
  updated_at: "",
  updated_by: null,
});
const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : typeof error === "object" && error && "message" in error
      ? String(error.message)
      : "The changes could not be saved.";
function Picker({
  label,
  value,
  onChange,
  options,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <Label className="text-sm text-tbt-mute">{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger aria-label={label} className="min-h-11 bg-tbt-surface">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export default function TbtStudioPage() {
  const { talkId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { can } = useTbtRoles();
  const isNew = talkId === "new";
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState("");
  const [busy, setBusy] = useState(false);
  const [language, setLanguage] = useState("en");
  const [backTranslation, setBackTranslation] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const [record, setRecord] = useState(false);
  const [unlock, setUnlock] = useState(false);
  const [approval, setApproval] = useState(false);
  const [acceptNote, setAcceptNote] = useState("");
  const [rewrite, setRewrite] = useState<RewriteRequest | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const revision = useRef(0);
  const inFlight = useRef<Promise<Draft | null> | null>(null);
  const listing = useQuery({
    queryKey: ["tbt-studio-list"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tbt_talks")
        .select("*")
        .neq("status", "retired")
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const loaded = useQuery({
    queryKey: ["tbt-studio", talkId],
    enabled: !!talkId && !isNew,
    queryFn: async () => {
      const { data: talk, error } = await supabase
        .from("tbt_talks")
        .select("*")
        .eq("id", talkId ?? "")
        .single();
      if (error) throw error;
      const { data: versions, error: ve } = await supabase
        .from("tbt_talk_versions")
        .select("*")
        .eq("talk_id", talk.id)
        .order("version_no", { ascending: false });
      if (ve) throw ve;
      const { count, error: se } = await supabase
        .from("tbt_signatures")
        .select("id", { count: "exact", head: true })
        .eq("version_id", talk.current_version_id ?? "00000000-0000-0000-0000-000000000000");
      if (se) throw se;
      return { talk, versions: versions ?? [], signOffs: count ?? 0 };
    },
  });
  const supporting = useQuery({
    queryKey: ["tbt-studio-support"],
    queryFn: async () => {
      const [people, standard, slots] = await Promise.all([
        supabase
          .from("profiles")
          .select("id,full_name")
          .eq("is_archived", false)
          .is("left_at", null)
          .order("full_name"),
        supabase.from("tbt_standard").select("*").eq("active", true).single(),
        supabase
          .from("tbt_plan_slots")
          .select("id,month,week,talk_id,theme")
          .order("month"),
      ]);
      if (people.error) throw people.error;
      if (standard.error) throw standard.error;
      if (slots.error) throw slots.error;
      return {
        people: people.data ?? [],
        standard: standard.data,
        slots: slots.data ?? [],
      };
    },
  });
  const translations = useQuery({
    queryKey: ["tbt-translations", draft?.version.id],
    enabled: !!draft?.version.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tbt_talk_translations")
        .select("*")
        .eq("version_id", draft?.version.id ?? "");
      if (error) throw error;
      return data ?? [];
    },
  });
  useEffect(() => {
    revision.current = 0;
    setDirty(false);
    setLanguage("en");
    setSaveState("");
    if (isNew)
      setDraft({
        talk: newTalk(user?.id ?? null),
        version: { ...emptyVersion },
      });
    else setDraft(null);
  }, [talkId, user?.id, isNew]);
  useEffect(() => {
    if (loaded.data && !dirty) {
      const { talk, versions } = loaded.data;
      setDraft({
        talk,
        version: versions.find((v) => v.id === talk.current_version_id) ??
          versions[0] ?? { ...emptyVersion, talk_id: talk.id },
      });
      setSaveState("Saved");
    }
  }, [loaded.data]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  const edit = (update: (value: Draft) => Draft) => {
    setDraft((value) => (value ? update(value) : value));
    revision.current++;
    setDirty(true);
    setSaveState("Unsaved changes");
  };
  const save = async (): Promise<Draft | null> => {
    if (inFlight.current) {
      await inFlight.current;
      return save();
    }
    const snapshot = draftRef.current;
    if (!snapshot || !validTalkTitle(snapshot.talk.title)) {
      setSaveState("Enter a title without a TBT number");
      return null;
    }
    const saveRevision = revision.current;
    setSaveState("Saving…");
    const task = (async () => {
      try {
        let { talk, version } = snapshot;
        const metadata = {
          title: talk.title.trim(),
          audience_format: talk.audience_format,
          audience_groups: talk.audience_groups,
          mandatory: talk.mandatory,
          duration_minutes: talk.duration_minutes,
          owner_id: talk.owner_id,
          approver_id: talk.approver_id,
          review_due: talk.review_due,
        };
        if (!talk.id) {
          const { data, error } = await supabase
            .from("tbt_talks")
            .insert(metadata)
            .select()
            .single();
          if (error) throw error;
          talk = data;
          setDraft((current) =>
            current
              ? {
                  ...current,
                  talk: { ...current.talk, id: talk.id, number: talk.number },
                }
              : current,
          );
        } else {
          const { error } = await supabase
            .from("tbt_talks")
            .update(metadata)
            .eq("id", talk.id);
          if (error) throw error;
        }
        const content = {
          why: version.why,
          key_hazards: version.key_hazards.map((s) => s.trim()).filter(Boolean),
          expectations: Object.fromEntries(
            Object.entries(expectations(version.expectations)).map(([k, v]) => [
              k,
              v.map((s) => s.trim()).filter(Boolean),
            ]),
          ) as Json,
          key_messages: version.key_messages
            .map((s) => s.trim())
            .filter(Boolean),
          discussion_questions: version.discussion_questions
            .map((s) => s.trim())
            .filter(Boolean),
          sources: version.sources,
          change_note: version.change_note,
          standard_check: {
            checks: studioChecks(version),
            standard_version: supporting.data?.standard.version ?? null,
          },
        };
        if (!version.id) {
          const { data, error } = await supabase
            .from("tbt_talk_versions")
            .insert({
              ...content,
              talk_id: talk.id,
              version_no: version.version_no,
              author_type: version.author_type,
            })
            .select()
            .single();
          if (error) throw error;
          version = data;
          setDraft((current) =>
            current
              ? {
                  ...current,
                  version: {
                    ...current.version,
                    id: version.id,
                    talk_id: talk.id,
                  },
                }
              : current,
          );
        } else if (!version.approved_at || canEditLiveInPlace(talk, version, loaded.data?.signOffs ?? 0)) {
          // An unlocked, unsigned live version is corrected in place; its approval record is never sent.
          const { error } = await supabase
            .from("tbt_talk_versions")
            .update(content)
            .eq("id", version.id);
          if (error) throw error;
          version = { ...version, ...content };
        }
        if (talk.current_version_id !== version.id) {
          const { error } = await supabase
            .from("tbt_talks")
            .update({ current_version_id: version.id })
            .eq("id", talk.id);
          if (error) throw error;
          talk = { ...talk, current_version_id: version.id };
        }
        const saved = { talk, version };
        if (revision.current === saveRevision) {
          setDraft(saved);
          setDirty(false);
          setSaveState("Saved");
        } else {
          setSaveState("Unsaved changes");
        }
        queryClient.invalidateQueries({ queryKey: ["tbt-studio-list"] });
        queryClient.invalidateQueries({ queryKey: ["tbt-dashboard"] });
        if (version.approved_at) {
          // Live wording changed: its saved translations were cleared with it.
          queryClient.invalidateQueries({ queryKey: ["tbt-translations", version.id] });
          queryClient.invalidateQueries({ queryKey: ["tbt-print-copies", talk.id] });
        }
        if (isNew)
          navigate(`/toolbox-talks/studio/${talk.id}`, { replace: true });
        return saved;
      } catch (error) {
        setSaveState("Save failed — try again");
        toast.error(errorMessage(error));
        return null;
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = task;
    return task;
  };
  useEffect(() => {
    if (
      isNew ||
      !dirty ||
      !draft?.talk.title ||
      draft.version.approved_at ||
      busy
    )
      return;
    const timer = setTimeout(() => {
      void save();
    }, 1200);
    return () => clearTimeout(timer);
  }, [draft, dirty, busy, isNew]);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  const viewPdf = () => {
    if (!draft) return;
    try {
      setPreview(
        URL.createObjectURL(talkPdf(draft.talk, draft.version).output("blob")),
      );
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  const sendForApproval = async () => {
    setBusy(true);
    try {
      const saved = await save();
      if (!saved) return;
      if (!studioChecks(saved.version).every((c) => c.pass))
        throw new Error(
          "Complete the five section checks before sending for approval.",
        );
      if (!saved.talk.approver_id)
        throw new Error("Choose a named approver first.");
      talkPdf(saved.talk, saved.version);
      const { error } = await supabase
        .from("tbt_talks")
        .update({ status: "in_review" })
        .eq("id", saved.talk.id);
      if (error) throw error;
      await loaded.refetch();
      toast.success("Sent for approval");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const approve = async () => {
    if (!draft || !user) return;
    setBusy(true);
    try {
      const saved = await save();
      if (!saved) return;
      if (!studioChecks(saved.version).every((c) => c.pass))
        throw new Error("Complete all section checks before approval.");
      talkPdf(saved.talk, saved.version);
      const { error } = await supabase
        .from("tbt_talk_versions")
        .update({
          approved_by: user.id,
          approved_at: new Date().toISOString(),
          unverified_accepted_note: acceptNote.trim() || null,
        })
        .eq("id", saved.version.id);
      if (error) throw error;
      const { error: te } = await supabase
        .from("tbt_talks")
        .update({ status: "approved" })
        .eq("id", saved.talk.id);
      if (te) throw te;
      setApproval(false);
      await loaded.refetch();
      toast.success("Version approved — not published");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!talkId)
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <TbtCardTitle className="text-[30px]">Talk creator</TbtCardTitle>
            <p className="mt-1 text-tbt-mute">
              Drafts, reviews and approved versions
            </p>
          </div>
          {can("write_talks") && (
            <TbtButton asChild>
              <Link to="/toolbox-talks/studio/new">
                <Plus />
                New talk
              </Link>
            </TbtButton>
          )}
        </div>
        {listing.isError ? (
          <p role="alert">
            Talks could not be loaded.{" "}
            <TbtButton onClick={() => listing.refetch()}>Try again</TbtButton>
          </p>
        ) : listing.isLoading ? (
          <p role="status">Loading talks…</p>
        ) : (
          <TbtDataTable
            rows={listing.data ?? []}
            rowKey={(t) => t.id}
            caption="Talk creator drafts"
            empty="No talks in the new studio yet."
            onRowClick={(t) => navigate(`/toolbox-talks/studio/${t.id}`)}
            columns={[
              { key: "number", header: "Talk", cell: (t) => `TBT-${t.number}` },
              { key: "title", header: "Title", cell: (t) => t.title },
              {
                key: "audience",
                header: "Audience",
                cell: (t) => t.audience_groups.join(", "),
              },
              {
                key: "status",
                header: "Status",
                cell: (t) => (
                  <TbtTag
                    variant={
                      t.status === "drafting" || t.status === "in_review"
                        ? "warn"
                        : "ok"
                    }
                  >
                    {statusLabel(t.status)}
                  </TbtTag>
                ),
              },
            ]}
          />
        )}
      </div>
    );
  if (loaded.isError)
    return (
      <div role="alert">
        This talk could not be opened.{" "}
        <TbtButton onClick={() => loaded.refetch()}>Try again</TbtButton>
      </div>
    );
  if (!draft) return <p role="status">Loading talk…</p>;
  const { talk, version } = draft;
  const approved = !!version.approved_at;
  const signOffs = loaded.data?.signOffs ?? 0;
  const editLive = approved && canEditLiveInPlace(talk, version, signOffs);
  // "locked" means the wording cannot be edited here: approved and either locked, already signed, or no longer the live version.
  const locked = approved && !editLive;
  const toggleLock = async (value: boolean) => {
    if (dirty) return void toast.error("Save your changes first.");
    setBusy(true);
    const { error } = await supabase.from("tbt_talks").update({ edit_locked: value }).eq("id", talk.id);
    setBusy(false);
    if (error) return void toast.error(errorMessage(error));
    toast.success(value ? "Talk locked." : "Talk unlocked for editing.");
    await loaded.refetch();
  };
  const readonly = locked || !can("write_talks") || language !== "en" || busy;
  const checks = studioChecks(version);
  const e = expectations(version.expectations);
  const tr = (translations.data ?? []).find((t) => t.language === language);
  const people = supporting.data?.people ?? [];
  const setTalk = (key: keyof TbtTalk, value: unknown) =>
    edit((d) => ({ ...d, talk: { ...d.talk, [key]: value } }));
  const setVersion = (key: keyof TbtVersion, value: unknown) =>
    edit((d) => ({ ...d, version: { ...d.version, [key]: value } }));
  const section = (key: string, title: string, body: React.ReactNode) => (
    <TbtCard key={key} className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <TbtCardTitle className="text-xl">{title}</TbtCardTitle>
        <TbtTag
          variant={checks.find((c) => c.key === key)?.pass ? "ok" : "warn"}
        >
          {checks.find((c) => c.key === key)?.pass
            ? "Pass"
            : checks.find((c) => c.key === key)?.detail}
        </TbtTag>
        {!readonly && (
          <select
            aria-label={`Rewrite ${title.replace(/^\d\s+/, "")} with Claude`}
            className="ml-auto min-h-11 rounded-lg border border-tbt-claude bg-tbt-claude-bg px-2 text-sm font-semibold text-tbt-claude"
            value=""
            onChange={(ev) => {
              const style = ev.target.value;
              if (!style) return;
              const instruction =
                style === "custom"
                  ? window.prompt("What should Claude change in this section?") ?? ""
                  : undefined;
              if (style === "custom" && !instruction?.trim()) return;
              setRewrite({ section: key, style, instruction, nonce: Date.now() });
            }}
          >
            <option value="">Rewrite…</option>
            <option value="simpler">Simpler</option>
            <option value="shorter">Shorter</option>
            <option value="firmer">Firmer</option>
            <option value="site">More site-specific</option>
            <option value="custom">Custom instruction</option>
          </select>
        )}
      </div>
      {body}
    </TbtCard>
  );
  return (
    <div className="space-y-5">
      <Link
        className="inline-flex min-h-11 items-center gap-2 text-tbt-mute"
        to={TBT_DASHBOARD_PATH}
        onClick={(event) => {
          if (dirty) {
            event.preventDefault();
            toast.info("Save your changes before leaving the editor.");
          }
        }}
      >
        <ArrowLeft className="size-4" />
        Back to Toolbox Talk Dashboard
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <TbtTag variant="dark">
              {talk.number ? `TBT-${talk.number}` : "New talk"}
            </TbtTag>
            <TbtTag variant={approved ? "ok" : "warn"}>
              {statusLabel(talk.status)} · v{version.version_no}
            </TbtTag>
            {version.author_type !== "human" && (
              <TbtTag variant="claude">Written with Claude</TbtTag>
            )}
          </div>
          <Label htmlFor="talk-title" className="sr-only">
            Talk title
          </Label>
          <Textarea
            id="talk-title"
            rows={2}
            aria-label="Talk title"
            value={talk.title}
            onChange={(ev) => setTalk("title", ev.target.value)}
            disabled={locked || !can("write_talks") || busy}
            placeholder="Untitled talk"
            className="min-h-16 resize-none border-tbt-line bg-tbt-surface font-tbt-heading text-[30px] font-bold leading-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <TbtButton variant="secondary" onClick={viewPdf}>
            <FileText />
            Preview A4
          </TbtButton>
          <TbtButton
            variant="secondary"
            onClick={() => {
              try {
                const pages = talkPdf(talk, version).getNumberOfPages();
                toast[checks.every((c) => c.pass) ? "success" : "warning"](
                  `${checks.filter((c) => c.pass).length} of ${checks.length} section checks pass · ${pages} of 2 A4 pages.`,
                );
              } catch (error) { toast.error(errorMessage(error)); }
            }}
          >
            <CheckCheck />
            Check standard
          </TbtButton>
          <TbtButton variant="secondary" onClick={() => setHistory(true)}>
            <History />
            Versions
          </TbtButton>
          {!isNew && (
            <TbtButton variant="secondary" onClick={() => setRecord(true)}>
              Sign-offs and history
            </TbtButton>
          )}
          {!locked && can("write_talks") && (
            <TbtButton onClick={() => void save()} disabled={busy}>
              <Save />
              Save
            </TbtButton>
          )}
        </div>
      </div>
      <div className="grid gap-4 border-y border-tbt-line bg-tbt-surface p-4 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7">
        <Picker
          label="Audience format"
          value={talk.audience_format}
          disabled={readonly}
          options={[
            { value: "shared", label: "Shared · Drivers & Yard" },
            { value: "separate", label: "Separate groups" },
            { value: "drivers_only", label: "Drivers only" },
            { value: "yard_only", label: "Yard only" },
            { value: "all_staff", label: "All staff" },
          ]}
          onChange={(v) =>
            edit((d) => ({
              ...d,
              talk: {
                ...d.talk,
                audience_format: v as TbtTalk["audience_format"],
                audience_groups:
                  v === "drivers_only"
                    ? ["driver"]
                    : v === "yard_only"
                      ? ["yard"]
                      : v === "all_staff"
                        ? ["driver", "yard", "office", "management"]
                        : ["driver", "yard"],
              },
            }))
          }
        />
        <div>
          <Label className="text-sm text-tbt-mute">Mandatory</Label>
          <div className="flex min-h-11 items-center gap-3">
            <Switch
              aria-label="Mandatory talk"
              checked={talk.mandatory}
              disabled={readonly}
              onCheckedChange={(v) => setTalk("mandatory", v)}
            />
            <span>{talk.mandatory ? "Yes" : "No"}</span>
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="duration" className="text-sm text-tbt-mute">
            Duration · minutes
          </Label>
          <Input
            id="duration"
            type="number"
            min={1}
            max={120}
            value={talk.duration_minutes}
            disabled={readonly}
            onChange={(ev) =>
              setTalk("duration_minutes", Number(ev.target.value))
            }
          />
        </div>
        <Picker
          label="Owner"
          value={talk.owner_id ?? "none"}
          disabled={readonly}
          options={[
            { value: "none", label: "Not assigned" },
            ...people.map((p) => ({
              value: p.id,
              label: p.full_name ?? "Unnamed person",
            })),
          ]}
          onChange={(v) => setTalk("owner_id", v === "none" ? null : v)}
        />
        <Picker
          label="Approver"
          value={talk.approver_id ?? "none"}
          disabled={readonly}
          options={[
            { value: "none", label: "Choose a person" },
            ...people.map((p) => ({
              value: p.id,
              label: p.full_name ?? "Unnamed person",
            })),
          ]}
          onChange={(v) => setTalk("approver_id", v === "none" ? null : v)}
        />
        <Picker
          label="Planned week"
          value={
            supporting.data?.slots.find((s) => s.talk_id === talk.id)?.id ??
            "none"
          }
          disabled={readonly || !talk.id}
          options={[
            { value: "none", label: "Not planned" },
            ...(supporting.data?.slots ?? [])
              .filter((s) => !s.talk_id || s.talk_id === talk.id)
              .map((s) => ({
                value: s.id,
                label: `${s.month.slice(0, 7)} · ${s.week ? `Week ${s.week}` : (s.theme ?? "Month slot")}`,
              })),
          ]}
          onChange={async (id) => {
            setBusy(true);
            try {
              const saved = await save();
              if (!saved) return;
              const previous = supporting.data?.slots.find(
                (s) => s.talk_id === talk.id,
              );
              if (previous) {
                const { error } = await supabase
                  .from("tbt_plan_slots")
                  .update({ talk_id: null })
                  .eq("id", previous.id);
                if (error) throw error;
              }
              if (id !== "none") {
                const { error } = await supabase
                  .from("tbt_plan_slots")
                  .update({
                    talk_id: talk.id,
                    idea_id: null,
                    item_type: "talk",
                  })
                  .eq("id", id);
                if (error) throw error;
              }
              await supporting.refetch();
              queryClient.invalidateQueries({ queryKey: ["tbt-dashboard"] });
              toast.success("Planned slot updated");
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        />
        <div className="space-y-1">
          <Label htmlFor="review-due" className="text-sm text-tbt-mute">
            Review due
          </Label>
          <Input
            id="review-due"
            type="date"
            value={talk.review_due ?? ""}
            disabled={readonly}
            onChange={(ev) => setTalk("review_due", ev.target.value || null)}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={language} onValueChange={setLanguage}>
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="en">EN · master</TabsTrigger>
            {[
              { code: "pl", label: "PL" },
              { code: "uk", label: "UA" },
              { code: "ro", label: "RO" },
            ].map((l) => (
              <TabsTrigger key={l.code} value={l.code}>
                {l.label} ·{" "}
                {translations.data?.some((t) => t.language === l.code)
                  ? "translated"
                  : "not started"}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <span role="status" className="text-sm text-tbt-mute">
          {saveState} · {checks.filter((c) => c.pass).length} of 5 checks pass
        </span>
      </div>
      {approved && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-tbt-ok bg-tbt-ok-bg p-4">
          <span className="flex items-center gap-2">
            {editLive ? <LockOpen className="size-4 shrink-0" /> : <Lock className="size-4 shrink-0" />}
            {editLive
              ? "Live talk · unlocked. Changes apply as soon as you press Save, with no re-approval. Saving new wording clears this version's translations, so run DeepL Translate again afterwards."
              : talk.edit_locked
                ? "Approved version · locked for editing"
                : signOffs > 0
                  ? `Approved version · already signed by ${signOffs}, so the signed wording is kept. Start a new version to change it.`
                  : "Approved version · read only"}
          </span>
          {can("write_talks") && (
            <span className="flex flex-wrap gap-2">
              {talk.current_version_id === version.id && (
                <TbtButton
                  variant="secondary"
                  onClick={() => void toggleLock(!talk.edit_locked)}
                  disabled={busy}
                >
                  {talk.edit_locked ? <><LockOpen />Unlock for editing</> : <><Lock />Lock</>}
                </TbtButton>
              )}
              <TbtButton
                variant="secondary"
                onClick={() => setUnlock(true)}
                disabled={busy || dirty}
              >
                Start new version
              </TbtButton>
            </span>
          )}
        </div>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {language === "en" ? (
            <>
              {section(
                "why",
                "1  Why we are talking about this",
                <Textarea
                  aria-label="Why we are talking about this"
                  rows={5}
                  disabled={readonly}
                  value={version.why}
                  onChange={(ev) => setVersion("why", ev.target.value)}
                />,
              )}
              {section(
                "key_hazards",
                "2  Key hazards",
                <Textarea
                  aria-label="Key hazards"
                  rows={6}
                  disabled={readonly}
                  value={version.key_hazards.join("\n")}
                  onChange={(ev) =>
                    setVersion("key_hazards", ev.target.value.split("\n"))
                  }
                />,
              )}
              {section(
                "expectations",
                "3  What we expect from you",
                <div className="grid gap-4 sm:grid-cols-2">
                  {Object.entries(e).map(([key, value]) => (
                    <div key={key} className="space-y-2">
                      <Label htmlFor={`expect-${key}`}>
                        {key === "emergency_steps"
                          ? "Emergency steps"
                          : key.charAt(0).toUpperCase() + key.slice(1)}
                      </Label>
                      <Textarea
                        id={`expect-${key}`}
                        rows={4}
                        disabled={readonly}
                        value={value.join("\n")}
                        onChange={(ev) =>
                          setVersion("expectations", {
                            ...e,
                            [key]: ev.target.value.split("\n"),
                          })
                        }
                      />
                    </div>
                  ))}
                </div>,
              )}
              {section(
                "key_messages",
                "4  Key messages",
                <Textarea
                  aria-label="Key messages"
                  rows={5}
                  disabled={readonly}
                  value={version.key_messages.join("\n")}
                  onChange={(ev) =>
                    setVersion("key_messages", ev.target.value.split("\n"))
                  }
                />,
              )}
              {section(
                "discussion_questions",
                "5  Discussion questions",
                <Textarea
                  aria-label="Discussion questions"
                  rows={5}
                  disabled={readonly}
                  value={version.discussion_questions.join("\n")}
                  onChange={(ev) =>
                    setVersion(
                      "discussion_questions",
                      ev.target.value.split("\n"),
                    )
                  }
                />,
              )}
              <TbtCard className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <TbtCardTitle className="text-xl">
                    6 Declaration and sign-off
                  </TbtCardTitle>
                  <TbtTag>Added automatically</TbtTag>
                </div>
                <p className="mt-3 text-tbt-mute">{DECLARATION}</p>
              </TbtCard>
            </>
          ) : (
            <TbtCard className="space-y-4 p-5">
              <TbtCardTitle>
                {language === "pl"
                  ? "Polish"
                  : language === "uk"
                    ? "Ukrainian"
                    : "Romanian"}{" "}
                translation
              </TbtCardTitle>
              {tr ? (
                <>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <Label>English master</Label>
                      <p className="mt-2 whitespace-pre-wrap">{version.why}</p>
                    </div>
                    <div>
                      <Label>Translation</Label>
                      <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-sm">
                        {JSON.stringify(tr.content, null, 2)}
                      </pre>
                    </div>
                  </div>
                  <TbtButton
                    variant="secondary"
                    onClick={() => setBackTranslation((v) => !v)}
                  >
                    {backTranslation ? "Hide" : "Show"} back-translation
                  </TbtButton>
                  {backTranslation && (
                    <p className="whitespace-pre-wrap">
                      {tr.back_translation ?? "No back-translation recorded."}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-tbt-mute">
                  No translation recorded for this version.
                </p>
              )}
            </TbtCard>
          )}
        </div>
        <StudioClaudePanel
          enabled={!locked && can("write_talks") && language === "en"}
          canTranslate={can("write_talks") && language === "en"}
          versionId={version.id ?? null}
          disabledReason={
            locked
              ? "This approved version can't be edited here. Unlock it, or start a new version, to use Claude. DeepL translation is still available below."
              : !can("write_talks")
                ? "Only authors can use Claude."
                : language !== "en"
                  ? "Switch to the English master to use Claude."
                  : undefined
          }
          standardVersion={supporting.data?.standard.version ?? "—"}
          hasIdea={!!talk.source_idea_id}
          liveChecks={checks}
          current={{
            why: version.why,
            key_hazards: version.key_hazards,
            expectations: e,
            key_messages: version.key_messages,
            discussion_questions: version.discussion_questions,
          }}
          sources={version.sources}
          closest={closestTalks(
            talk.title,
            (listing.data ?? []).filter((t) => t.id !== talk.id),
          )}
          saveFirst={async () => (await save())?.version.id || null}
          onApply={(changes) =>
            edit((d) => ({
              ...d,
              version: {
                ...d.version,
                ...(changes as Partial<TbtVersion>),
                author_type:
                  d.version.author_type === "human"
                    ? "mixed"
                    : d.version.author_type,
              },
            }))
          }
          onSources={(sources) =>
            setVersion("sources", sources as unknown as Json)
          }
          onTranslated={() => translations.refetch()}
          rewrite={rewrite}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-tbt-line pt-5">
        <span className="text-sm text-tbt-mute">
          {editLive
            ? "Live talk · unlocked for editing"
            : locked
            ? "Approved wording is protected."
            : "Draft · not live · no signatures requested"}
        </span>
        {!approved &&
          can("write_talks") &&
          (talk.status === "in_review" && can("approve") ? (
            <TbtButton
              disabled={busy || !checks.every((c) => c.pass)}
              onClick={() => setApproval(true)}
            >
              Approve version
            </TbtButton>
          ) : (
            <TbtButton
              disabled={busy || talk.status === "in_review"}
              onClick={sendForApproval}
            >
              Send for approval
            </TbtButton>
          ))}
      </div>
      <Dialog
        open={!!preview}
        onOpenChange={(open) => !open && setPreview(null)}
      >
        <DialogContent className="tbt-module max-w-5xl">
          <DialogHeader>
            <DialogTitle>Preview A4 · TBT-{talk.number || "new"}</DialogTitle>
          </DialogHeader>
          {preview && (
            <>
              <iframe
                title="A4 talk preview"
                src={preview}
                className="h-[65vh] w-full"
              />
              <TbtButton asChild>
                <a
                  href={preview}
                  download={`TBT-${talk.number || "draft"}-v${version.version_no}.pdf`}
                >
                  Download PDF
                </a>
              </TbtButton>
            </>
          )}
        </DialogContent>
      </Dialog>
      <TbtTalkRecordDialog talkId={record && !isNew ? talkId ?? null : null} onClose={() => setRecord(false)} />
      <UnlockTalkDialog
        talk={unlock && !isNew ? talk : null}
        onClose={() => setUnlock(false)}
        onUnlocked={async () => {
          setUnlock(false);
          queryClient.invalidateQueries({ queryKey: ["tbt-studio-list"] });
          queryClient.invalidateQueries({ queryKey: ["tbt-dashboard"] });
          queryClient.invalidateQueries({ queryKey: ["tbt-talk-history-list"] });
          await loaded.refetch();
        }}
      />
      <Dialog open={history} onOpenChange={setHistory}>
        <DialogContent className="tbt-module max-w-2xl">
          <DialogHeader>
            <DialogTitle>Version history</DialogTitle>
          </DialogHeader>
          <ul className="space-y-3">
            {(loaded.data?.versions ?? []).map((v) => (
              <li key={v.id} className="border-b border-tbt-line pb-3">
                <div className="flex justify-between">
                  <strong>Version {v.version_no}</strong>
                  <TbtTag variant={v.approved_at ? "ok" : "warn"}>
                    {v.approved_at ? "Approved" : "Draft"}
                  </TbtTag>
                </div>
                <p className="mt-1 text-sm text-tbt-mute">
                  {v.change_note ?? "Initial wording"} ·{" "}
                  {v.created_at.slice(0, 10)}
                </p>
                <TbtButton
                  variant="ghost"
                  onClick={() => {
                    try {
                      setPreview(
                        URL.createObjectURL(talkPdf(talk, v).output("blob")),
                      );
                      setHistory(false);
                    } catch (e) {
                      toast.error(errorMessage(e));
                    }
                  }}
                >
                  Preview version
                </TbtButton>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
      <Dialog open={approval} onOpenChange={setApproval}>
        <DialogContent className="tbt-module">
          <DialogHeader>
            <DialogTitle>
              Approve and lock version {version.version_no}
            </DialogTitle>
          </DialogHeader>
          <p>
            Your name and approval time will be recorded. This does not publish
            the talk.
          </p>
          {sourceList(version.sources).length === 0 ? (
            <p className="rounded-lg bg-tbt-warn-bg p-3 text-sm">
              Facts have not been checked with Claude for this version.
            </p>
          ) : (
            <p className="rounded-lg bg-tbt-panel p-3 text-sm">
              {sourceList(version.sources).filter((x) => !x.verified).length}{" "}
              of {sourceList(version.sources).length} facts are unverified.
              {approvalBlockedByFacts(version.sources, acceptNote) &&
                " Add a note below to accept them."}
            </p>
          )}
          <Label htmlFor="approval-note">
            Acceptance note for any unverified facts
          </Label>
          <Textarea
            id="approval-note"
            value={acceptNote}
            onChange={(ev) => setAcceptNote(ev.target.value)}
          />
          <TbtButton
            onClick={approve}
            disabled={busy || approvalBlockedByFacts(version.sources, acceptNote)}
          >
            Confirm approval
          </TbtButton>
        </DialogContent>
      </Dialog>
    </div>
  );
}
