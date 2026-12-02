import { supabase } from "@/integrations/supabase/client";

/** Call the Toolbox Talks Claude service. The Claude key stays on the server; failures come back as plain messages. */
export async function tbtClaude<T = Record<string, unknown>>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke("tbt-claude", { body: { action, ...payload } });
  if (error) {
    let message = `${action === "translate" ? "DeepL" : "Claude"} could not complete this request. Please try again.`;
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      const body = await context.json().catch(() => null);
      if (body && typeof body.error === "string") message = body.error;
    }
    throw new Error(message);
  }
  if (data && typeof data === "object" && "error" in data && typeof data.error === "string") throw new Error(data.error);
  return data as T;
}
