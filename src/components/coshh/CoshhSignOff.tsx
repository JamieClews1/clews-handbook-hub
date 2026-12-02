import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SignaturePad } from "@/components/SignaturePad";
import { TEAM_LABELS, briefing, formatDate, type CoshhAssessment, type CoshhSignature, type CoshhStaff } from "@/lib/coshh";

interface Props {
  assessment: CoshhAssessment;
  signatures: CoshhSignature[];
  staff: CoshhStaff[];
  userId: string | undefined;
  fullName: string | null;
  savedSignature: string | null;
  canManage: boolean;
}

/** Operative sign-off for one assessment: sign for yourself, and (managers) see who still has to. */
export function CoshhSignOff({ assessment, signatures, staff, userId, fullName, savedSignature, canManage }: Props) {
  const queryClient = useQueryClient();
  const [signing, setSigning] = useState(false);
  const [tracker, setTracker] = useState(false);
  const since = assessment.assessed_on ?? "0000-00-00";
  const mine = signatures.filter(s => s.assessment_id === assessment.id && s.user_id === userId && s.signed_at.slice(0, 10) >= since).map(s => s.signed_at).sort().pop();
  const progress = briefing(assessment, staff, signatures);
  const teams = assessment.user_types.map(t => TEAM_LABELS[t] ?? t).join(" and ") || "no team";

  const sign = useMutation({
    mutationFn: async (image: string) => {
      if (!userId) throw new Error("Sign in again to sign this assessment.");
      const { error } = await supabase.from("coshh_signatures").insert({ assessment_id: assessment.id, user_id: userId, employee_name: fullName, signature_image: image });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["coshh"] });
      queryClient.invalidateQueries({ queryKey: ["hs-dashboard"] });
      setSigning(false);
      toast.success("Sign-off recorded");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 p-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Operative sign-off</p>
        <p className="text-sm">Assigned to {teams}{assessment.linked_rams ? ` · linked to ${assessment.linked_rams}` : ""}{canManage && progress.required > 0 ? ` · ${progress.signed} of ${progress.required} signed` : ""}</p>
        {mine && <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-success"><CheckCircle2 className="h-4 w-4" />You signed on {formatDate(mine)}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!mine && <Button onClick={() => setSigning(true)}>Sign that I have been shown this</Button>}
        {canManage && <Button variant="outline" onClick={() => setTracker(true)}>Signature tracker</Button>}
      </div>

      <Dialog open={signing} onOpenChange={setSigning}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Sign: {assessment.substance}</DialogTitle>
            <DialogDescription>By signing you confirm you have been shown this COSHH assessment and understand the risks, the controls, the PPE and the first aid measures.</DialogDescription>
          </DialogHeader>
          {savedSignature && (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-sm font-medium">Your saved signature</p>
              <img src={savedSignature} alt="Your saved signature" className="h-16 rounded bg-white" />
              <Button disabled={sign.isPending} onClick={() => sign.mutate(savedSignature)}>Sign with saved signature</Button>
            </div>
          )}
          <div className="space-y-2">
            {savedSignature && <p className="text-sm text-muted-foreground">Or draw a new one:</p>}
            <SignaturePad onSave={image => sign.mutate(image)} onCancel={() => setSigning(false)} />
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={tracker} onOpenChange={setTracker}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Signature tracker: {assessment.substance}</DialogTitle>
            <DialogDescription>{progress.signed} of {progress.required} current staff in {teams} have signed since the assessment dated {formatDate(assessment.assessed_on)}.</DialogDescription>
          </DialogHeader>
          {progress.required === 0 ? <p className="text-muted-foreground">No current staff are in the assigned teams.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 font-medium">Name</th><th className="py-2 font-medium">Team</th><th className="py-2 font-medium">Signed</th></tr></thead>
              <tbody>
                {[...progress.rows].sort((a, b) => Number(!!a.signed_at) - Number(!!b.signed_at) || a.name.localeCompare(b.name)).map(r => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="py-2">{r.name}</td>
                    <td className="py-2 text-muted-foreground">{r.user_types.map(t => TEAM_LABELS[t] ?? t).join(", ")}</td>
                    <td className={r.signed_at ? "py-2 text-success" : "py-2 font-semibold text-destructive"}>{r.signed_at ? formatDate(r.signed_at) : "Not signed"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
