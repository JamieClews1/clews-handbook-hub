import { useEffect, useRef, useState } from "react";
import { Loader2, Send, Sparkles } from "lucide-react";
import { AssistantMarkdown } from "@/components/assistant/AssistantMarkdown";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Message = { role: "user" | "assistant"; content: string };

export function CustomerPortalAskOne({ customerId, selectedSiteId, initialQuestion = "" }: { customerId: string; selectedSiteId: string; initialQuestion?: string }) {
  const [input, setInput] = useState(initialQuestion);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setInput(initialQuestion); }, [initialQuestion]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest" }); }, [messages, loading]);

  const ask = async (question = input) => {
    const clean = question.trim();
    if (!clean || loading) return;
    setInput("");
    setError(null);
    const next = [...messages, { role: "user" as const, content: clean }];
    setMessages([...next, { role: "assistant", content: "" }]);
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please sign in again.");
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/customer-ask-one`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ customerId, siteId: selectedSiteId, messages: next.slice(-8) }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "Ask One is unavailable just now.");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") continue;
          try {
            const event = JSON.parse(payload);
            if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
              setMessages((current) => current.map((message, index) => index === current.length - 1 ? { ...message, content: message.content + event.delta } : message));
            } else if (event.type === "response.failed" || event.type === "error") {
              throw new Error("Ask One could not finish this answer.");
            }
          } catch (parseError) {
            if (parseError instanceof Error && parseError.message.includes("could not finish")) throw parseError;
          }
        }
      }
      setMessages((current) => current.map((message, index) => index === current.length - 1 && !message.content ? { ...message, content: "I could not find an answer in the available portal data. Please ask the office for help." } : message));
    } catch (cause) {
      setMessages((current) => current.filter((_, index) => index !== current.length - 1));
      setError(cause instanceof Error ? cause.message : "Ask One is unavailable just now.");
      setInput(clean);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3"><Sparkles className="mt-1 h-5 w-5 text-primary" /><div><h2 className="text-lg font-semibold">Ask One</h2><p className="text-sm text-muted-foreground">Quick answers about your own jobs, bookings and invoices. Read only.</p></div></div>
      {messages.length > 0 && <div className="max-h-96 space-y-3 overflow-y-auto rounded-[10px] border bg-muted/30 p-4">{messages.map((message, index) => <div key={index} className={message.role === "user" ? "ml-8 rounded-[10px] bg-primary-subtle p-3" : "mr-8 rounded-[10px] bg-card p-3"}>{message.role === "assistant" && message.content ? <div className="text-sm"><AssistantMarkdown>{message.content}</AssistantMarkdown></div> : <p className="whitespace-pre-wrap text-sm">{message.content || (loading ? "Looking at your portal data…" : "")}</p>}</div>)}<div ref={endRef} /></div>}
      {error && <div className="rounded-[10px] border border-destructive/30 bg-destructive-subtle p-3 text-sm" role="alert"><p>{error}</p><Button className="mt-2" size="sm" variant="outline" onClick={() => ask(input)}>Try again</Button></div>}
      <form onSubmit={(event) => { event.preventDefault(); void ask(); }} className="flex items-end gap-2">
        <Textarea aria-label="Ask One a question" value={input} onChange={(event) => setInput(event.target.value)} placeholder="For example, how much wood did we send in November?" rows={2} disabled={loading} />
        <Button type="submit" size="icon" disabled={loading || !input.trim()} aria-label="Send question">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</Button>
      </form>
    </div>
  );
}
