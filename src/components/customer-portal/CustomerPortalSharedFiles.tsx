import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { portalDate } from "@/lib/customer-portal";
import { CUSTOMER_SHARED_FILES_BUCKET, formatSharedFileSize, sharedFilePath, validateSharedFile } from "@/lib/customer-shared-files";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PortalError, PortalLoading } from "./PortalStates";

type SharedFile = {
  id: string;
  customer_id: string;
  file_name: string;
  description: string | null;
  storage_path: string;
  file_size: number;
  mime_type: string | null;
  created_at: string;
};

const PAGE_SIZE = 200;

async function fetchSharedFiles(customerId: string): Promise<SharedFile[]> {
  const files: SharedFile[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("customer_shared_files")
      .select("id, customer_id, file_name, description, storage_path, file_size, mime_type, created_at")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    files.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return files;
  }
}

export function CustomerPortalSharedFiles({ customerId, customerName, canManage }: { customerId: string; customerName: string; canManage: boolean }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<SharedFile | null>(null);

  const filesQuery = useQuery({
    queryKey: ["customer-shared-files", customerId],
    queryFn: () => fetchSharedFiles(customerId),
  });

  const uploadMutation = useMutation({
    mutationFn: async ({ file, notes }: { file: File; notes: string }) => {
      const validationError = validateSharedFile(file);
      if (validationError) throw new Error(validationError);
      const storagePath = sharedFilePath(customerId, file.name);
      const { error: uploadError } = await supabase.storage
        .from(CUSTOMER_SHARED_FILES_BUCKET)
        .upload(storagePath, file, { contentType: file.type || "application/octet-stream" });
      if (uploadError) throw uploadError;

      const { error: insertError } = await supabase.from("customer_shared_files").insert({
        customer_id: customerId,
        file_name: file.name,
        description: notes.trim() || null,
        storage_path: storagePath,
        file_size: file.size,
        mime_type: file.type || null,
        uploaded_by: user?.id ?? null,
      });
      if (insertError) {
        await supabase.storage.from(CUSTOMER_SHARED_FILES_BUCKET).remove([storagePath]);
        throw insertError;
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["customer-shared-files", customerId] });
      setUploadOpen(false);
      setSelectedFile(null);
      setDescription("");
      setFormError(null);
      if (inputRef.current) inputRef.current.value = "";
      toast({ title: "File shared", description: `Portal users for ${customerName} can now download it.` });
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : "";
      setFormError(message.includes("smaller than 50 MB") || message.includes("empty") ? message : "The file could not be shared. Please try again.");
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (file: SharedFile) => {
      const { error: deleteRowError } = await supabase.from("customer_shared_files").delete().eq("id", file.id);
      if (deleteRowError) throw deleteRowError;
      const { error: deleteFileError } = await supabase.storage.from(CUSTOMER_SHARED_FILES_BUCKET).remove([file.storage_path]);
      if (deleteFileError) throw new Error("Portal access was removed, but the stored copy could not be deleted.");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["customer-shared-files", customerId] });
      setRemoving(null);
      toast({ title: "Shared file removed" });
    },
    onError: (error) => {
      setRemoving(null);
      toast({ title: "The file was not fully removed", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
      void queryClient.invalidateQueries({ queryKey: ["customer-shared-files", customerId] });
    },
  });

  const download = async (file: SharedFile) => {
    setDownloadingId(file.id);
    try {
      const { data, error } = await supabase.storage
        .from(CUSTOMER_SHARED_FILES_BUCKET)
        .createSignedUrl(file.storage_path, 60, { download: file.file_name });
      if (error || !data?.signedUrl) throw error ?? new Error("No download address");
      window.location.assign(data.signedUrl);
    } catch {
      toast({ title: "Could not download this file", description: "Please try again.", variant: "destructive" });
    } finally {
      setDownloadingId(null);
    }
  };

  const chooseFile = (file: File | null) => {
    setSelectedFile(file);
    setFormError(file ? validateSharedFile(file) : null);
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="text-xl">Shared files</CardTitle>
          <CardDescription className="mt-1">
            {canManage ? `Files here can be downloaded by every portal user for ${customerName}.` : "Reports and other files shared with you by Clews Recycling."}
          </CardDescription>
        </div>
        {canManage && <Button onClick={() => setUploadOpen(true)}><Upload className="h-4 w-4" /> Share a file</Button>}
      </CardHeader>
      <CardContent>
        {filesQuery.isLoading ? <PortalLoading rows={2} label="Loading shared files" /> : filesQuery.error ? (
          <PortalError message="Shared files could not be loaded." onRetry={() => filesQuery.refetch()} />
        ) : filesQuery.data?.length ? (
          <ul className="divide-y divide-border rounded-[10px] border border-border">
            {filesQuery.data.map((file) => (
              <li key={file.id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className="rounded-lg bg-primary-subtle p-2 text-primary"><FileText className="h-5 w-5" /></div>
                  <div className="min-w-0">
                    <p className="break-words font-semibold">{file.file_name}</p>
                    {file.description && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{file.description}</p>}
                    <p className="mt-1 text-sm text-muted-foreground">Shared {portalDate(file.created_at)} · {formatSharedFileSize(file.file_size)}</p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="outline" size="sm" disabled={downloadingId === file.id} onClick={() => download(file)}>
                    {downloadingId === file.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download
                  </Button>
                  {canManage && <Button variant="ghost" size="sm" className="text-destructive" aria-label={`Remove ${file.file_name}`} onClick={() => setRemoving(file)}><Trash2 className="h-4 w-4" /> Remove</Button>}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-[10px] border border-dashed border-border px-5 py-8 text-center">
            <FileText className="mx-auto h-7 w-7 text-muted-foreground" />
            <p className="mt-3 font-medium">No shared files yet</p>
            <p className="mt-1 text-sm text-muted-foreground">{canManage ? "Share a report or document to make it available here." : "Files shared by Clews Recycling will appear here."}</p>
          </div>
        )}
      </CardContent>

      <Dialog open={uploadOpen} onOpenChange={(open) => { if (!uploadMutation.isPending) { setUploadOpen(open); setFormError(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share a file with {customerName}</DialogTitle>
            <DialogDescription>Every user with access to this customer portal will be able to download it. Maximum file size: 50 MB.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (selectedFile) uploadMutation.mutate({ file: selectedFile, notes: description }); else setFormError("Choose a file to share."); }}>
            <div className="space-y-2">
              <Label htmlFor="shared-file">File</Label>
              <Input ref={inputRef} id="shared-file" type="file" onChange={(event) => chooseFile(event.target.files?.[0] ?? null)} />
              {selectedFile && <p className="text-sm text-muted-foreground">{selectedFile.name} · {formatSharedFileSize(selectedFile.size)}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="shared-file-description">Description <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Textarea id="shared-file-description" value={description} maxLength={500} onChange={(event) => setDescription(event.target.value)} placeholder="What does this file contain?" rows={3} />
            </div>
            {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={uploadMutation.isPending} onClick={() => setUploadOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!selectedFile || !!formError || uploadMutation.isPending}>
                {uploadMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Share file
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!removing} onOpenChange={(open) => { if (!open && !removeMutation.isPending) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this shared file?</AlertDialogTitle>
            <AlertDialogDescription>{removing?.file_name} will no longer be available to {customerName}'s portal users.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeMutation.isPending}>Keep file</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={removeMutation.isPending} onClick={(event) => { event.preventDefault(); if (removing) removeMutation.mutate(removing); }}>
              {removeMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Remove file
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
