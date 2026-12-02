import { PageHeading } from "@/components/PageHeading";
import { useState, useEffect } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MessageSquare, CheckCircle, AlertTriangle, ClipboardSignature, Pencil, Plus, Link2, LayoutGrid, List, Library, MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ToolboxTalkBank } from "@/components/toolbox-bank/ToolboxTalkBank";
import { useTbtRoles } from "@/hooks/useTbtRoles";
import { TBT_DASHBOARD_PATH } from "@/lib/tbt/routes";
import { BankTalkFormDialog, type BankTalkDraft } from "@/components/toolbox-bank/BankTalkFormDialog";
import { useBankTalks } from "@/hooks/useToolboxTalkBank";
import { ukDate } from "@/lib/toolbox-talk-bank";
import { ToolboxTalkShareDialog } from "@/components/ToolboxTalkShareDialog";
import { ToolboxTalkCoverage } from "@/components/ToolboxTalkCoverage";
import type { CoverageProfile, CoverageSignature } from "@/lib/toolbox-talk-coverage";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToolboxTalkBuilder } from "@/components/ToolboxTalkBuilder";
import { manageHref, readManageView } from "@/lib/hs-manage-view";
import { AUDIENCE_LABELS, sortTalks, talkAppliesTo, talkPreview, type TalkSort } from "@/lib/toolbox-talk-list";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface ToolboxTalk {
  id: string;
  reference_code: string;
  title: string;
  content: string;
  user_types: string[];
  assigned_users: string[] | null;
  is_mandatory: boolean;
  created_date: string;
  template_id?: string | null;
  sign_off_due_date?: string | null;
}

const ToolboxTalksPage = () => {
  const navigate = useNavigate();
  const { user, loading, isAdmin } = useAuth();
  const { isMember: inNewModule } = useTbtRoles();
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (inNewModule && !searchParams.toString()) navigate(TBT_DASHBOARD_PATH, { replace: true });
  }, [inNewModule, searchParams, navigate]);

  const [toolboxTalks, setToolboxTalks] = useState<ToolboxTalk[]>([]);
  const [signedTalkIds, setSignedTalkIds] = useState<Set<string>>(new Set());
  const [loadingData, setLoadingData] = useState(true);
  const [myTypes, setMyTypes] = useState<string[]>([]);
  const [sort, setSort] = useState<TalkSort>("newest");
  const [show, setShow] = useState<"mine" | "all" | "to-sign" | "signed">("all");
  const [shareTalk, setShareTalk] = useState<ToolboxTalk | null>(null);
  const [bankDraft, setBankDraft] = useState<BankTalkDraft | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { data: bankTalks = [] } = useBankTalks(isAdmin);
  const bankCount = bankTalks.filter(t => t.status !== "archived").length;
  const [coverageProfiles, setCoverageProfiles] = useState<CoverageProfile[]>([]);
  const [coverageSignatures, setCoverageSignatures] = useState<CoverageSignature[]>([]);

  useEffect(() => {
    if (!loading && !user) {
      navigate("/auth");
    }
  }, [user, loading, navigate]);

  useEffect(() => {
    const fetchData = async () => {
      if (!user) return;

      try {
        // Fetch user profile to get user_types
        const { data: profile } = await supabase
          .from("profiles")
          .select("user_types")
          .eq("id", user.id)
          .single();

        const types = profile?.user_types || [];
        setMyTypes(types);

        // Fetch published toolbox talks
        const { data: talks } = await supabase
          .from("toolbox_talks")
          .select("*")
          .eq("is_published", true);

        // Admins can see every published talk (to check new ones); everyone else
        // sees talks for their user type or assigned to them by name.
        const all = (talks || []) as ToolboxTalk[];
        setToolboxTalks(isAdmin ? all : all.filter(talk => talkAppliesTo(talk, user.id, types)));

        // Fetch user's signatures
        const { data: signatures } = await supabase
          .from("toolbox_talk_signatures")
          .select("toolbox_talk_id")
          .eq("user_id", user.id);

        setSignedTalkIds(new Set(signatures?.map(s => s.toolbox_talk_id) || []));

        // Managers also see how much of the signing each audience group still
        // owes. Reading every profile and sign-off needs staff-wide access, so
        // this is only fetched for admins - everyone else keeps their own view.
        if (isAdmin) {
          const [{ data: staff }, { data: allSignatures }] = await Promise.all([
            supabase
              .from("profiles")
              .select("id, user_types, is_archived, left_at")
              .not("is_archived", "is", true)
              .is("left_at", null),
            supabase.from("toolbox_talk_signatures").select("user_id, toolbox_talk_id"),
          ]);
          setCoverageProfiles(staff || []);
          setCoverageSignatures(allSignatures || []);
        }
      } catch (error) {
        console.error("Error fetching data:", error);
      } finally {
        setLoadingData(false);
      }
    };

    fetchData();
  }, [user, isAdmin, reloadKey]);

  if (loading || loadingData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  const isMine = (t: ToolboxTalk) => talkAppliesTo(t, user.id, myTypes);
  const pendingMandatory = toolboxTalks.filter(
    t => isMine(t) && t.is_mandatory && !signedTalkIds.has(t.id)
  ).length;
  const filtered = toolboxTalks.filter(t => {
    if (show === "mine") return isMine(t);
    if (show === "to-sign") return isMine(t) && !signedTalkIds.has(t.id);
    if (show === "signed") return signedTalkIds.has(t.id);
    return true;
  });
  const visibleTalks = sortTalks(filtered, sort, signedTalkIds);
  const showOptions: { value: typeof show; label: string }[] = [
    { value: "all", label: "All talks" },
    ...(isAdmin ? [{ value: "mine" as const, label: "Assigned to me" }] : []),
    { value: "to-sign", label: "To sign" },
    { value: "signed", label: "Signed" },
  ];

  const { manage, editId, startNew } = readManageView(searchParams, isAdmin);
  // The bank is for managers only; everyone else always gets the talks list.
  const bank = isAdmin && !manage && searchParams.get("view") === "bank";
  const cards = searchParams.get("layout") === "cards";
  const setView = (v: string) => setSearchParams(v === "manage" || v === "bank" ? { view: v } : {});
  const setLayout = (v: "list" | "cards") =>
    setSearchParams(prev => { const p = new URLSearchParams(prev); if (v === "cards") p.set("layout", "cards"); else p.delete("layout"); return p; }, { replace: true });
  const saveToBank = (talk: ToolboxTalk) => setBankDraft({
    title: talk.title,
    summary: talkPreview(talk.content, 160),
    body: talk.content,
    suggested_audience: talk.user_types || [],
    default_mandatory: talk.is_mandatory,
    source: `Live talk ${talk.reference_code}`,
    times_used: 1,
    last_used_at: talk.created_date,
  });

  return (
    <div className="min-h-screen bg-background">
      <section className="container mx-auto px-4 pt-6">
        <div>
          <PageHeading title="Toolbox Talks" description="Safety briefings and signatures" actions={isAdmin ? (
            <>
              {inNewModule && <Button asChild><Link to={TBT_DASHBOARD_PATH}>New Toolbox Talks</Link></Button>}
              <Button asChild variant="outline"><Link to="/mass-sign-off"><ClipboardSignature className="h-4 w-4 mr-2" />Mass Sign-Off</Link></Button>
              <div className="inline-flex" role="group" aria-label="New Toolbox Talk">
                <Button asChild className="rounded-r-none"><Link to={manageHref("/toolbox-talks", { startNew: true })}><Plus className="h-4 w-4 mr-2" />New talk</Link></Button>
                <Button asChild className="rounded-l-none border-l border-primary-foreground/30"><Link to="/toolbox-talks?view=bank"><Library className="h-4 w-4 mr-2" />From bank</Link></Button>
              </div>
            </>
          ) : undefined} />
          {isAdmin && (
            <Tabs value={manage ? "manage" : bank ? "bank" : "documents"} onValueChange={setView} className="mt-4">
              <TabsList>
                <TabsTrigger value="documents">My talks</TabsTrigger>
                <TabsTrigger value="manage">Manage</TabsTrigger>
                <TabsTrigger value="bank">Bank ({bankCount})</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          {!manage && !bank && pendingMandatory > 0 && (
            <div className="mt-4 inline-flex items-center gap-2 bg-destructive/10 text-destructive px-4 py-2 rounded-full">
              <AlertTriangle className="h-5 w-5" />
              <span>{pendingMandatory} mandatory talk{pendingMandatory > 1 ? "s" : ""} pending signature</span>
            </div>
          )}
        </div>
      </section>

      {manage ? (
        <main className="container max-w-screen-2xl mx-auto px-4 py-6">
          <ToolboxTalkBuilder initialEditId={editId} startNew={startNew} onInitialApplied={() => setSearchParams({ view: "manage" }, { replace: true })} />
        </main>
      ) : bank ? (
        <main className="container max-w-screen-2xl mx-auto px-4 py-6">
          <ToolboxTalkBank onPublished={() => setReloadKey(k => k + 1)} />
        </main>
      ) : (
      <main className="container max-w-screen-2xl mx-auto px-4 py-6">
        {isAdmin && (
          <div className="mb-4">
            <ToolboxTalkCoverage
              talks={toolboxTalks}
              profiles={coverageProfiles}
              signatures={coverageSignatures}
            />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
            {showOptions.map(o => (
              <Button key={o.value} size="sm" variant={show === o.value ? "default" : "outline"} onClick={() => setShow(o.value)}>
                {o.label}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex" role="group" aria-label="Layout">
              <Button size="sm" variant={cards ? "outline" : "default"} className="rounded-r-none" aria-pressed={!cards} onClick={() => setLayout("list")}>
                <List className="h-4 w-4 mr-1" />List
              </Button>
              <Button size="sm" variant={cards ? "default" : "outline"} className="rounded-l-none" aria-pressed={cards} onClick={() => setLayout("cards")}>
                <LayoutGrid className="h-4 w-4 mr-1" />Cards
              </Button>
            </div>
            <span className="text-sm text-muted-foreground">Sort</span>
            <Select value={sort} onValueChange={(v) => setSort(v as TalkSort)}>
              <SelectTrigger className="w-[190px]" aria-label="Sort talks"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">Newest first</SelectItem>
                <SelectItem value="oldest">Oldest first</SelectItem>
                <SelectItem value="to-sign">Needs signing first</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {visibleTalks.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <MessageSquare className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
              <p className="text-muted-foreground">
                {toolboxTalks.length === 0 ? "No Toolbox Talks are currently assigned to your user type." : "No talks match this view."}
              </p>
              {isAdmin && toolboxTalks.length === 0 && <Button variant="outline" className="mt-4" onClick={() => setView("manage")}>Manage Toolbox Talks</Button>}
            </CardContent>
          </Card>
        ) : (
          <ul className={cards ? "grid gap-4 md:grid-cols-2 xl:grid-cols-3" : "flex flex-col gap-3"}>
            {visibleTalks.map(talk => {
              const isSigned = signedTalkIds.has(talk.id);
              const mine = isMine(talk);
              return (
                <li key={talk.id} className={cards ? "flex" : undefined}>
                  <Card
                    className={`${cards ? "flex w-full flex-col " : ""}cursor-pointer transition-colors hover:bg-muted/50 active:bg-muted/70 border-l-4 ${isSigned ? "border-l-success" : mine && talk.is_mandatory ? "border-l-destructive" : "border-l-border"}`}
                    onClick={() => navigate(`/toolbox-talks/${talk.id}`)}
                  >
                    <div className={cards ? "flex h-full flex-col gap-3 p-4" : "flex flex-col md:flex-row md:items-center gap-3 p-4"}>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="text-sm font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded tabular-nums">
                            {talk.reference_code}
                          </span>
                          <span className="text-sm text-muted-foreground tabular-nums">
                            {new Date(talk.created_date).toLocaleDateString("en-GB")}
                          </span>
                          {talk.is_mandatory && <Badge variant="destructive">Mandatory</Badge>}
                          {isSigned && (
                            <Badge variant="outline" className="bg-success/10 text-success border-success/30">
                              <CheckCircle className="h-3 w-3 mr-1" />Signed
                            </Badge>
                          )}
                          {isAdmin && !mine && <Badge variant="secondary">Not assigned to you</Badge>}
                          {isAdmin && talk.template_id && <Badge variant="outline" className="border-primary/30 bg-primary/5 text-primary">From bank</Badge>}
                          {talk.sign_off_due_date && !isSigned && <Badge variant="outline" className="tabular-nums">Sign by {ukDate(talk.sign_off_due_date)}</Badge>}
                        </div>
                        <h3 className="text-lg font-semibold leading-snug">{talk.title}</h3>
                        <p className={`text-sm text-muted-foreground mt-1 ${cards ? "line-clamp-3" : "line-clamp-2"}`}>{talkPreview(talk.content)}</p>
                        <div className="flex flex-wrap gap-1 mt-2">
                          {(talk.user_types || []).map(ut => (
                            <Badge key={ut} variant="outline" className="font-normal">{AUDIENCE_LABELS[ut] ?? ut}</Badge>
                          ))}
                          {(talk.assigned_users?.length ?? 0) > 0 && (
                            <Badge variant="outline" className="font-normal">+{talk.assigned_users!.length} named</Badge>
                          )}
                        </div>
                      </div>
                      <div className={cards ? "mt-auto flex flex-wrap gap-2 pt-1" : "flex gap-2 shrink-0"}>
                        {isAdmin && (
                          <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); navigate(manageHref("/toolbox-talks", { editId: talk.id })); }}>
                            <Pencil className="h-4 w-4 mr-1" />Edit
                          </Button>
                        )}
                        {isAdmin && (
                          <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setShareTalk(talk); }}>
                            <Link2 className="h-4 w-4 mr-1" />Share
                          </Button>
                        )}
                        {isAdmin && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button size="sm" variant="outline" className="px-2" aria-label={`More actions for ${talk.reference_code}`} onClick={(e) => e.stopPropagation()}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                              <DropdownMenuItem onClick={() => saveToBank(talk)}><Library className="mr-2 h-4 w-4" />Save to bank</DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                        <Button
                          size="sm"
                          className={cards ? "ml-auto" : undefined}
                          variant={isSigned || !mine ? "outline" : "default"}
                          onClick={(e) => { e.stopPropagation(); navigate(`/toolbox-talks/${talk.id}`); }}
                        >
                          {isSigned || !mine ? "View" : "View & Sign"}
                        </Button>
                      </div>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </main>
      )}
      {isAdmin && <BankTalkFormDialog open={!!bankDraft} initial={bankDraft} onOpenChange={(open) => !open && setBankDraft(null)} />}
      {isAdmin && <ToolboxTalkShareDialog talk={shareTalk} onOpenChange={(open) => !open && setShareTalk(null)} />}
    </div>
  );
};

export default ToolboxTalksPage;
