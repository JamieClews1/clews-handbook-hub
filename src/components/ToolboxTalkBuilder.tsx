import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Plus, Save, Trash2, Edit, Printer, Eye, EyeOff, Sparkles } from "lucide-react";
import { RichTextEditor } from "./RichTextEditor";
import { ToolboxTalkPrintDialog } from "./ToolboxTalkPrintDialog";
import { UserSelector } from "./UserSelector";
import { TranslationSaveDialog, TranslationOption } from "./TranslationSaveDialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { ukDate } from "@/lib/toolbox-talk-bank";
import { talkNumber } from "@/lib/toolbox-talk-list";
import { Lock } from "lucide-react";

interface ToolboxTalk {
  id: string;
  reference_code: string;
  title: string;
  content: string;
  user_types: string[];
  is_mandatory: boolean;
  is_published: boolean;
  created_date: string;
  assigned_users: string[];
  scheduled_publish_date?: string | null;
  template_id?: string | null;
}

const USER_TYPES = ["driver", "yard", "office", "management"];

interface ToolboxTalkBuilderProps {
  /** Open straight into editing this talk (from the Toolbox Talks page or a talk's own page). */
  initialEditId?: string | null;
  /** Open straight into a new, blank talk. */
  startNew?: boolean;
  /** Called once the requested talk/new form has been opened, so the page can tidy its address. */
  onInitialApplied?: () => void;
}

export const ToolboxTalkBuilder = ({ initialEditId, startNew, onInitialApplied }: ToolboxTalkBuilderProps = {}) => {
  const { toast } = useToast();
  const appliedInitial = useRef("");
  const [toolboxTalks, setToolboxTalks] = useState<ToolboxTalk[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTalk, setEditingTalk] = useState<ToolboxTalk | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [printDialogOpen, setPrintDialogOpen] = useState(false);
  const [selectedTalkForPrint, setSelectedTalkForPrint] = useState<ToolboxTalk | null>(null);
  const [showTranslationDialog, setShowTranslationDialog] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [pendingSaveTalkId, setPendingSaveTalkId] = useState<string | null>(null);
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);

  // AI Generator state
  const [showAiDialog, setShowAiDialog] = useState(false);
  const [aiTopic, setAiTopic] = useState("");
  const [aiUserTypes, setAiUserTypes] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);

  // Form state
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [userTypes, setUserTypes] = useState<string[]>([]);
  const [isMandatory, setIsMandatory] = useState(false);
  const [assignedUsers, setAssignedUsers] = useState<string[]>([]);
  const [isPublished, setIsPublished] = useState(false);
  // Once anyone has signed a talk its wording is fixed; changes go into a new version.
  const [signedCount, setSignedCount] = useState(0);
  const [creatingVersion, setCreatingVersion] = useState(false);

  useEffect(() => {
    fetchToolboxTalks();
  }, []);

  useEffect(() => {
    const request = initialEditId ? `edit:${initialEditId}` : startNew ? "new" : "";
    if (!request) { appliedInitial.current = ""; return; }
    if (loading || appliedInitial.current === request) return;
    appliedInitial.current = request;
    if (initialEditId) {
      const talk = toolboxTalks.find(t => t.id === initialEditId);
      if (talk) handleEdit(talk);
      else toast({ title: "Toolbox Talk not found", description: "It may have been deleted.", variant: "destructive" });
    } else if (startNew) {
      resetForm();
      setIsCreating(true);
    }
    onInitialApplied?.();
  }, [loading, toolboxTalks, initialEditId, startNew]);

  const fetchToolboxTalks = async () => {
    try {
      const { data, error } = await supabase
        .from("toolbox_talks")
        .select("*")
        .order("reference_code", { ascending: false });

      if (error) throw error;
      setToolboxTalks(data || []);
    } catch (error) {
      console.error("Error fetching toolbox talks:", error);
      toast({
        title: "Error",
        description: "Failed to fetch toolbox talks",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setTitle("");
    setContent("");
    setUserTypes([]);
    setIsMandatory(false);
    setIsPublished(false);
    setAssignedUsers([]);
    setEditingTalk(null);
    setIsCreating(false);
    setSignedCount(0);
  };

  const loadSignedCount = async (talkId: string) => {
    const [staff, guests] = await Promise.all([
      supabase.from("toolbox_talk_signatures").select("id", { count: "exact", head: true }).eq("toolbox_talk_id", talkId),
      supabase.from("toolbox_talk_guest_signatures").select("id", { count: "exact", head: true }).eq("toolbox_talk_id", talkId),
    ]);
    setSignedCount((staff.count ?? 0) + (guests.count ?? 0));
  };

  const handleNewVersion = async () => {
    if (!editingTalk) return;
    setCreatingVersion(true);
    const { data, error } = await supabase.rpc("create_toolbox_talk_version", { _talk_id: editingTalk.id });
    setCreatingVersion(false);
    if (error) {
      toast({ title: "Couldn't create a new version", description: error.message, variant: "destructive" });
      return;
    }
    const created = data as { id: string; reference_code: string };
    const { data: row } = await supabase.from("toolbox_talks").select("*").eq("id", created.id).single();
    await fetchToolboxTalks();
    if (row) handleEdit(row as ToolboxTalk);
    toast({
      title: `${created.reference_code} created as a draft`,
      description: `${editingTalk.reference_code} and its signatures are unchanged. Edit the new version, then switch on Published.`,
    });
  };

  const handleAiGenerate = async () => {
    if (!aiTopic.trim()) {
      toast({ title: "Enter a topic", description: "Please describe what the Toolbox Talk should be about.", variant: "destructive" });
      return;
    }
    setIsGenerating(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/generate-toolbox-talk`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ topic: aiTopic, userTypes: aiUserTypes.length > 0 ? aiUserTypes : undefined }),
        }
      );
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error || "Failed to generate");
      }
      const result = await response.json();
      setTitle(result.title || "");
      setContent(result.content || "");
      if (aiUserTypes.length > 0) {
        setUserTypes(aiUserTypes.includes("all") ? USER_TYPES : aiUserTypes);
      }
      setShowAiDialog(false);
      setAiTopic("");
      setAiUserTypes([]);
      setIsCreating(true);
      toast({ title: "Generated!", description: "Your AI Toolbox Talk is ready to edit and save." });
    } catch (error: any) {
      console.error("AI generation error:", error);
      toast({ title: "Generation failed", description: error.message || "Something went wrong", variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAiUserTypeToggle = (type: string) => {
    if (type === "all") {
      setAiUserTypes(prev => prev.includes("all") ? [] : ["all"]);
      return;
    }
    setAiUserTypes(prev => {
      const filtered = prev.filter(t => t !== "all");
      return filtered.includes(type) ? filtered.filter(t => t !== type) : [...filtered, type];
    });
  };

  const handleEdit = (talk: ToolboxTalk) => {
    setEditingTalk(talk);
    setTitle(talk.title);
    setContent(talk.content);
    setUserTypes(talk.user_types);
    setIsMandatory(talk.is_mandatory);
    setIsPublished(talk.is_published);
    setAssignedUsers(talk.assigned_users || []);
    setIsCreating(true);
    setSignedCount(0);
    void loadSignedCount(talk.id);
  };

  const handleUserTypeToggle = (type: string) => {
    setUserTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]
    );
  };

  const handleSaveClick = () => {
    if (!title.trim()) {
      toast({
        title: "Validation Error",
        description: "Title is required",
        variant: "destructive",
      });
      return;
    }

    if (!content.trim()) {
      toast({
        title: "Validation Error",
        description: "Content is required",
        variant: "destructive",
      });
      return;
    }

    // Require either user types or assigned users
    if (userTypes.length === 0 && assignedUsers.length === 0) {
      toast({
        title: "Validation Error",
        description: "Select user types or assign specific users",
        variant: "destructive",
      });
      return;
    }

    setShowTranslationDialog(true);
  };

  const handleSaveWithTranslation = async (translationOption: TranslationOption) => {
    try {
      let savedTalkId: string;

      if (editingTalk) {
        const { error } = await supabase
          .from("toolbox_talks")
          .update({
            title,
            content,
            user_types: userTypes,
            is_mandatory: isMandatory,
            is_published: isPublished,
            assigned_users: assignedUsers,
          })
          .eq("id", editingTalk.id);

        if (error) throw error;
        savedTalkId = editingTalk.id;
      } else {
        // Next number after the highest in use, so new versions ("TBT-14 v2") never cause a repeat.
        const { data: refs } = await supabase.from("toolbox_talks").select("reference_code");
        const nextNumber = Math.max(0, ...(refs ?? []).map((r) => talkNumber(r.reference_code))) + 1;

        const { data, error } = await supabase.from("toolbox_talks").insert({
          reference_code: `TBT-${nextNumber}`,
          title,
          content,
          user_types: userTypes,
          is_mandatory: isMandatory,
          is_published: isPublished,
          assigned_users: assignedUsers,
        }).select().single();

        if (error) throw error;
        savedTalkId = data.id;
      }

      // Translate if requested
      if (translationOption === "all") {
        setIsTranslating(true);
        try {
          const { data: { session } } = await supabase.auth.getSession();
          const response = await fetch(
            `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/translate-toolbox-talk`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session?.access_token}`,
              },
              body: JSON.stringify({ toolbox_talk_id: savedTalkId }),
            }
          );
          const result = await response.json();
          if (result.success) {
            toast({
              title: "Success",
              description: "Toolbox Talk saved and translated successfully",
            });
          } else {
            toast({
              title: "Warning",
              description: "Toolbox Talk saved but translation failed",
              variant: "destructive",
            });
          }
        } catch (translateError) {
          console.error("Translation error:", translateError);
          toast({
            title: "Warning",
            description: "Toolbox Talk saved but translation failed",
            variant: "destructive",
          });
        } finally {
          setIsTranslating(false);
        }
      } else {
        toast({
          title: "Success",
          description: editingTalk ? "Toolbox Talk updated successfully" : "Toolbox Talk created successfully",
        });
      }

      setShowTranslationDialog(false);
      fetchToolboxTalks();
      setShowSuccessDialog(true);
    } catch (error) {
      console.error("Error saving toolbox talk:", error);
      toast({
        title: "Error",
        description: "Failed to save toolbox talk",
        variant: "destructive",
      });
      setShowTranslationDialog(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this Toolbox Talk?")) return;

    try {
      const { error } = await supabase.from("toolbox_talks").delete().eq("id", id);
      if (error) throw error;

      toast({
        title: "Success",
        description: "Toolbox Talk deleted successfully",
      });
      fetchToolboxTalks();
    } catch (error) {
      console.error("Error deleting toolbox talk:", error);
      toast({
        title: "Error",
        description: "Failed to delete toolbox talk",
        variant: "destructive",
      });
    }
  };

  const handlePrint = (talk: ToolboxTalk) => {
    setSelectedTalkForPrint(talk);
    setPrintDialogOpen(true);
  };

  // Save dialogs must be mounted in BOTH the list view and the create/edit view,
  // otherwise clicking "Create Toolbox Talk" in the form does nothing.
  const saveDialogs = (
    <>
      <TranslationSaveDialog
        open={showTranslationDialog}
        onOpenChange={setShowTranslationDialog}
        onConfirm={handleSaveWithTranslation}
        isTranslating={isTranslating}
        documentType="Toolbox Talk"
        isNew={!editingTalk}
      />

      <Dialog open={showSuccessDialog} onOpenChange={setShowSuccessDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Toolbox Talk Saved!</DialogTitle>
            <DialogDescription>
              Your Toolbox Talk has been saved successfully. What would you like to do next?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setShowSuccessDialog(false);
                resetForm();
              }}
            >
              View Toolbox Talks
            </Button>
            <Button
              onClick={() => {
                setShowSuccessDialog(false);
                resetForm();
                setIsCreating(true);
              }}
              className="gap-2"
            >
              <Plus className="h-4 w-4" />
              Create Another
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (isCreating) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">
            {editingTalk ? "Edit Toolbox Talk" : "Create Toolbox Talk"}
          </h3>
          <Button variant="outline" onClick={resetForm}>
            Cancel
          </Button>
        </div>

        <div className="space-y-4">
          {editingTalk && signedCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning-subtle p-3">
              <p className="flex items-start gap-2 text-sm text-warning-text">
                <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {editingTalk.reference_code} has {signedCount} signature{signedCount === 1 ? "" : "s"}, so its title and wording are locked.
                  You can still change who it is for. To change the wording, create a new version; existing signatures stay with this one.
                </span>
              </p>
              <Button type="button" variant="outline" onClick={handleNewVersion} disabled={creatingVersion}>
                {creatingVersion ? "Creating…" : "Create new version"}
              </Button>
            </div>
          )}

          <div>
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Enter toolbox talk title"
              disabled={!!editingTalk && signedCount > 0}
            />
          </div>

          <div>
            <Label>Content</Label>
            {editingTalk && signedCount > 0 ? (
              <div
                className="rich-content prose prose-sm max-w-none rounded-md border bg-muted/30 p-4"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(content) }}
              />
            ) : (
              <RichTextEditor content={content} onChange={setContent} />
            )}
          </div>

          <div>
            <Label>User Types</Label>
            <div className="flex flex-wrap gap-2 mt-2">
              {USER_TYPES.map((type) => (
                <Button
                  key={type}
                  type="button"
                  variant={userTypes.includes(type) ? "default" : "outline"}
                  size="sm"
                  onClick={() => handleUserTypeToggle(type)}
                  className="capitalize"
                >
                  {type}
                </Button>
              ))}
            </div>
          </div>

          <UserSelector
            selectedUsers={assignedUsers}
            onSelectionChange={setAssignedUsers}
            label="Assign Specific Users (optional)"
          />

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch
                id="mandatory"
                checked={isMandatory}
                onCheckedChange={setIsMandatory}
              />
              <Label htmlFor="mandatory">Mandatory</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="published"
                checked={isPublished}
                onCheckedChange={setIsPublished}
              />
              <Label htmlFor="published">Published</Label>
            </div>
          </div>

          <Button onClick={handleSaveClick} className="gap-2">
            <Save className="h-4 w-4" />
            {editingTalk ? "Update" : "Create"} Toolbox Talk
          </Button>
        </div>

        {saveDialogs}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">Toolbox Talks ({toolboxTalks.length})</h3>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowAiDialog(true)} className="gap-2">
            <Sparkles className="h-4 w-4" />
            Generate with AI
          </Button>
          <Button onClick={() => setIsCreating(true)} className="gap-2">
            <Plus className="h-4 w-4" />
            Create Toolbox Talk
          </Button>
        </div>
      </div>

      {toolboxTalks.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            No toolbox talks created yet. Click "Create Toolbox Talk" to get started.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {toolboxTalks.map((talk) => (
            <Card key={talk.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between">
                  <div>
                    <CardTitle className="text-lg">
                      <span className="text-muted-foreground font-normal">{talk.reference_code}</span> - {talk.title}
                    </CardTitle>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {talk.user_types.map((type) => (
                        <span
                          key={type}
                          className="px-2 py-0.5 bg-primary/10 text-primary text-xs rounded-full capitalize"
                        >
                          {type}
                        </span>
                      ))}
                      {talk.is_mandatory && (
                        <span className="px-2 py-0.5 bg-destructive/10 text-destructive text-xs rounded-full">
                          Mandatory
                        </span>
                      )}
                      <span className={`px-2 py-0.5 text-xs rounded-full ${talk.is_published ? 'bg-green-500/10 text-green-600' : 'bg-muted text-muted-foreground'}`}>
                        {talk.is_published ? 'Published' : talk.scheduled_publish_date ? `Scheduled for ${ukDate(talk.scheduled_publish_date)}` : 'Draft'}
                      </span>
                      {talk.template_id && (
                        <span className="px-2 py-0.5 bg-primary/10 text-primary text-xs rounded-full">From bank</span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handlePrint(talk)}
                    >
                      <Printer className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleEdit(talk)}
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(talk.id)}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  Created: {new Date(talk.created_date).toLocaleDateString()}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ToolboxTalkPrintDialog
        open={printDialogOpen}
        onOpenChange={setPrintDialogOpen}
        toolboxTalk={selectedTalkForPrint}
      />

      {saveDialogs}

      <Dialog open={showAiDialog} onOpenChange={setShowAiDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              Generate Toolbox Talk with AI
            </DialogTitle>
            <DialogDescription>
              Describe the topic and we'll generate a full Toolbox Talk for you to review and edit.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label htmlFor="ai-topic">Topic / Subject</Label>
              <Textarea
                id="ai-topic"
                placeholder="e.g. Working safely around moving vehicles on site"
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                rows={3}
              />
            </div>
            <div>
              <Label>Who is this for?</Label>
              <div className="flex flex-wrap gap-2 mt-2">
                {["all", ...USER_TYPES].map((type) => (
                  <Button
                    key={type}
                    type="button"
                    variant={
                      type === "all"
                        ? aiUserTypes.includes("all") ? "default" : "outline"
                        : aiUserTypes.includes(type) ? "default" : "outline"
                    }
                    size="sm"
                    onClick={() => handleAiUserTypeToggle(type)}
                    className="capitalize"
                  >
                    {type === "all" ? "All Staff" : type}
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAiDialog(false)} disabled={isGenerating}>
              Cancel
            </Button>
            <Button onClick={handleAiGenerate} disabled={isGenerating} className="gap-2">
              {isGenerating ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary-foreground"></div>
                  Generating...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Generate
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
