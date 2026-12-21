import { useEffect, useId, useState, type FormEvent } from "react";
import { User, MapPin, Key, Mail, Loader2, Eye, EyeOff, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { supabase } from "@/integrations/supabase/client";
import { withTimeout } from "@/lib/with-timeout";
import { describePasswordError, MIN_PASSWORD_LENGTH, validatePasswordChange, type PasswordProblem } from "@/lib/customer-password";

type Site = {
  id: string;
  site_name: string;
};

type CustomerPortalProfileProps = {
  userEmail: string;
  customerName: string;
  managedSites: Site[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
  /** Open straight on the password form (used by the "Change password" menu item). */
  startOnPassword?: boolean;
};

export const CustomerPortalProfile = ({
  userEmail,
  customerName,
  managedSites,
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
  startOnPassword = false,
}: CustomerPortalProfileProps) => {
  const ids = useId();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<PasswordProblem | null>(null);
  const [changed, setChanged] = useState(false);

  const clearForm = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setReveal(false);
    setProblem(null);
  };

  // Every time the dialog opens it starts clean, on the view that was asked for.
  useEffect(() => {
    if (open) {
      clearForm();
      setChanged(false);
      setShowPasswordForm(startOnPassword);
    }
  }, [open, startOnPassword]);

  const setOpen = (value: boolean) => {
    if (busy) return; // never close halfway through a change
    setInternalOpen(value);
    onOpenChange?.(value);
  };

  const handleChangePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const invalid = validatePasswordChange(currentPassword, newPassword, confirmPassword);
    if (invalid) { setProblem(invalid); return; }
    setBusy(true);
    setProblem(null);
    try {
      // 1. Prove the person at the keyboard knows the current password. This also renews the
      //    sign-in, so the change is accepted however long the portal has been open.
      let step: "verify" | "update" = "verify";
      try {
        const verified = await withTimeout(supabase.auth.signInWithPassword({ email: userEmail, password: currentPassword }), 15000, "Password check");
        if (verified.error) throw verified.error;
        // 2. Save the new password.
        step = "update";
        const updated = await withTimeout(
          supabase.auth.updateUser({ password: newPassword, current_password: currentPassword } as Parameters<typeof supabase.auth.updateUser>[0]),
          15000,
          "Password update",
        );
        if (updated.error) throw updated.error;
      } catch (error) {
        setProblem(describePasswordError(error as { code?: string; status?: number; message?: string }, step));
        return;
      }
      // 3. Sign out any other device still using the old password. Never fail the change over this.
      try { await withTimeout(supabase.auth.signOut({ scope: "others" }), 8000, "Sign out other devices"); } catch { /* ignore */ }
      clearForm();
      setShowPasswordForm(false);
      setChanged(true);
    } finally {
      setBusy(false);
    }
  };

  const errorId = `${ids}-error`;
  const fieldProps = (field: PasswordProblem["field"]) => ({
    type: reveal ? "text" : "password",
    disabled: busy,
    "aria-invalid": problem?.field === field || undefined,
    "aria-describedby": problem?.field === field ? errorId : undefined,
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!hideTrigger && <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Open account details">
          <User className="h-5 w-5" />
        </Button>
      </DialogTrigger>}
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <User className="h-5 w-5" />
            Account details
          </DialogTitle>
          <DialogDescription>
            Your sign-in details, sites and password
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-muted-foreground">Sign-in details</h3>
            <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-3">
              <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="break-all text-sm font-medium">{userEmail}</p>
                <p className="text-xs text-muted-foreground">{customerName}</p>
              </div>
            </div>
          </div>

          <Separator />

          <div className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <MapPin className="h-4 w-4" />
              Sites you can see
            </h3>
            {managedSites.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {managedSites.map((site) => (
                  <Badge key={site.id} variant="secondary">{site.site_name}</Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No sites assigned to your account</p>
            )}
          </div>

          <Separator />

          <div className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Key className="h-4 w-4" />
              Password
            </h3>

            {changed && (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span><strong>Your password has been changed.</strong> Use your new password next time you sign in. Any other device signed in to this account has been signed out.</span>
              </div>
            )}

            {!showPasswordForm ? (
              <Button variant="outline" size="sm" onClick={() => { setChanged(false); clearForm(); setShowPasswordForm(true); }}>
                <Key className="mr-2 h-4 w-4" />
                Change password
              </Button>
            ) : (
              <form className="space-y-4 rounded-lg border p-4" onSubmit={handleChangePassword} noValidate>
                {/* Lets password managers attach the new password to the right account. */}
                <input type="text" name="username" autoComplete="username" value={userEmail} readOnly hidden />
                <div className="space-y-2">
                  <Label htmlFor={`${ids}-current`}>Current password</Label>
                  <Input id={`${ids}-current`} autoComplete="current-password" value={currentPassword} onChange={(e) => { setCurrentPassword(e.target.value); setProblem(null); }} {...fieldProps("current")} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${ids}-new`}>New password</Label>
                  <Input id={`${ids}-new`} autoComplete="new-password" value={newPassword} onChange={(e) => { setNewPassword(e.target.value); setProblem(null); }} {...fieldProps("next")} />
                  <p className="text-xs text-muted-foreground">At least {MIN_PASSWORD_LENGTH} characters.</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${ids}-confirm`}>Confirm new password</Label>
                  <Input id={`${ids}-confirm`} autoComplete="new-password" value={confirmPassword} onChange={(e) => { setConfirmPassword(e.target.value); setProblem(null); }} {...fieldProps("confirm")} />
                </div>
                <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={() => setReveal((v) => !v)} aria-pressed={reveal} disabled={busy}>
                  {reveal ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                  {reveal ? "Hide passwords" : "Show passwords"}
                </Button>
                {problem && <p id={errorId} role="alert" className="text-sm font-medium text-destructive">{problem.message}</p>}
                <div className="flex gap-2">
                  <Button type="submit" size="sm" disabled={busy}>
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {busy ? "Saving…" : "Save new password"}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { clearForm(); setShowPasswordForm(false); }}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
