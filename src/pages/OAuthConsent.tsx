import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ShieldCheck } from "lucide-react";

interface AuthorizationDetails {
  client?: { name?: string | null } | null;
  redirect_url?: string | null;
  redirect_to?: string | null;
}
interface OAuthResult { data: AuthorizationDetails | null; error: { message: string } | null }
interface OAuthApi {
  getAuthorizationDetails(id: string): Promise<OAuthResult>;
  approveAuthorization(id: string): Promise<OAuthResult>;
  denyAuthorization(id: string): Promise<OAuthResult>;
}
// The sign-in library's assistant-connection methods are newer than its published types.
const oauth = (supabase.auth as unknown as { oauth: OAuthApi }).oauth;

/** Where a signed-in person approves (or refuses) an assistant such as Claude connecting as them. */
export default function OAuthConsent() {
  const [params] = useSearchParams();
  const authorizationId = params.get("authorization_id") ?? "";
  const [details, setDetails] = useState<AuthorizationDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!authorizationId) return setError("This link is missing its request details. Start the connection again from Claude.");
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session) {
        const next = window.location.pathname + window.location.search;
        window.location.href = "/auth?next=" + encodeURIComponent(next);
        return;
      }
      if (!oauth) return setError("Connecting assistants isn't available yet. Please try again later.");
      const { data, error: err } = await oauth.getAuthorizationDetails(authorizationId);
      if (!active) return;
      if (err) return setError("This connection request has expired or was already used. Start it again from Claude.");
      const immediate = data?.redirect_url ?? data?.redirect_to;
      if (immediate && !data?.client) { window.location.href = immediate; return; }
      setDetails(data ?? {});
    })().catch(() => { if (active) setError("The connection request couldn't be loaded. Check your connection and try again."); });
    return () => { active = false; };
  }, [authorizationId]);

  async function decide(approve: boolean) {
    setBusy(true);
    try {
      const { data, error: err } = approve
        ? await oauth.approveAuthorization(authorizationId)
        : await oauth.denyAuthorization(authorizationId);
      const target = data?.redirect_url ?? data?.redirect_to;
      if (err || !target) {
        setBusy(false);
        return setError("That didn't go through. Start the connection again from Claude.");
      }
      window.location.href = target;
    } catch {
      setBusy(false);
      setError("That didn't go through. Check your connection and try again.");
    }
  }

  const name = details?.client?.name || "An assistant";
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
            <ShieldCheck className="h-5 w-5 text-primary" />
          </div>
          <CardTitle>{error ? "Connection not completed" : details ? `Connect ${name} to the portal` : "Loading…"}</CardTitle>
          {details && !error && (
            <CardDescription>
              {name} will be able to read Toolbox Talks and save draft talks to the bank as you. It cannot publish a talk — that stays with a manager in the portal.
            </CardDescription>
          )}
        </CardHeader>
        <CardContent>
          {error ? (
            <p role="alert" className="text-sm text-destructive">{error}</p>
          ) : details ? (
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={busy} onClick={() => decide(false)}>Don't allow</Button>
              <Button disabled={busy} onClick={() => decide(true)}>Allow</Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground" aria-busy="true">Checking the request…</p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
