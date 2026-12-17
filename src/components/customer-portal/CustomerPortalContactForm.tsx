import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Send, CheckCircle, Phone, Mail } from "lucide-react";
import { z } from "zod";

const contactSchema = z.object({ subject: z.string().min(1, "Please select a subject"), message: z.string().min(10, "Message must be at least 10 characters").max(2000, "Message is too long") });

interface Props { customerId: string; customerName: string; reference?: string | null }

export function CustomerPortalContactForm({ customerId, customerName, reference }: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setSubmitted(false);
    if (reference) {
      setSubject(reference.startsWith("invoice") ? "billing" : "collection");
      setMessage(`I'd like help with ${reference}.\n\n`);
    }
  }, [reference]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrors({});
    const result = contactSchema.safeParse({ subject, message });
    if (!result.success) {
      const next: Record<string, string> = {};
      result.error.errors.forEach((error) => { if (error.path[0]) next[String(error.path[0])] = error.message; });
      setErrors(next);
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.functions.invoke("customer-portal-contact", { body: { customerId, customerName, subject, message, urgency: "normal" } });
      if (error) throw error;
      setSubmitted(true);
      toast({ title: "Message sent", description: "Your request has been sent to our customer service team." });
    } catch {
      toast({ title: "Message could not be sent", description: "Please try again, or call us if you need help now.", variant: "destructive" });
    } finally { setLoading(false); }
  };

  if (submitted) return <div className="space-y-4 py-8 text-center"><CheckCircle className="mx-auto h-10 w-10 text-primary" /><div><h3 className="text-lg font-semibold">Message sent</h3><p className="mt-1 text-sm text-muted-foreground">Our customer service team will respond to your enquiry.</p></div><Button variant="outline" onClick={() => { setSubmitted(false); setMessage(""); }}>Send another message</Button></div>;

  return (
    <div className="space-y-6">
      {reference && <div className="rounded-[10px] bg-primary-subtle p-3 text-sm">About: <span className="font-semibold">{reference}</span></div>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2"><Label htmlFor="contact-subject">Subject</Label><Select value={subject} onValueChange={setSubject}><SelectTrigger id="contact-subject" className={errors.subject ? "border-destructive" : ""}><SelectValue placeholder="Select a subject" /></SelectTrigger><SelectContent><SelectItem value="general">General enquiry</SelectItem><SelectItem value="billing">Billing and invoices</SelectItem><SelectItem value="collection">Collection schedule</SelectItem><SelectItem value="rebate">Rebate query</SelectItem><SelectItem value="report">Report issue</SelectItem><SelectItem value="complaint">Complaint</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent></Select>{errors.subject && <p className="text-sm text-destructive">{errors.subject}</p>}</div>
        <div className="space-y-2"><Label htmlFor="contact-message">Message</Label><Textarea id="contact-message" placeholder="Tell us what you need help with" rows={6} value={message} onChange={(event) => setMessage(event.target.value)} className={errors.message ? "border-destructive" : ""} />{errors.message && <p className="text-sm text-destructive">{errors.message}</p>}<p className="text-sm text-muted-foreground text-right">{message.length}/2000</p></div>
        <Button type="submit" disabled={loading}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send message</Button>
      </form>
      <div className="border-t pt-5"><h4 className="font-semibold">Other ways to contact us</h4><div className="mt-3 space-y-2 text-sm text-muted-foreground"><p className="flex items-center gap-2"><Phone className="h-4 w-4" /> 01788 541549</p><p className="flex items-center gap-2"><Mail className="h-4 w-4" /> orders@clewsrecycling.co.uk</p></div></div>
    </div>
  );
}
