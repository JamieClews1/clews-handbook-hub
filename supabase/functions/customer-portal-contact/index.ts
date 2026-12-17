import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { Resend } from "https://esm.sh/resend@2.0.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.1";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.25.76";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));
const requestSchema = z.object({
  customerId: z.string().uuid(),
  subject: z.enum(["general", "billing", "collection", "rebate", "report", "complaint", "other"]),
  message: z.string().min(10).max(2000),
  urgency: z.enum(["low", "normal", "high"]).default("normal"),
});
const subjectLabels: Record<string, string> = { general: "General enquiry", billing: "Billing and invoices", collection: "Collection schedule", rebate: "Rebate query", report: "Report issue", complaint: "Complaint", other: "Other" };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);
  try {
    const parsed = requestSchema.safeParse(await req.json());
    if (!parsed.success) return response({ error: "Please check your message and try again.", fields: parsed.error.flatten() }, 400);
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return response({ error: "Please sign in again." }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user?.email) return response({ error: "Please sign in again." }, 401);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: membership } = await admin.from("customer_portal_memberships").select("id, customers(customer_name)").eq("user_id", user.id).eq("customer_id", parsed.data.customerId).maybeSingle();
    if (!membership) return response({ error: "This customer account is not linked to your sign-in." }, 403);
    const customer = Array.isArray(membership.customers) ? membership.customers[0] : membership.customers;
    const customerName = customer?.customer_name;
    if (!customerName) return response({ error: "Customer account unavailable" }, 403);
    const { customerId, subject, message, urgency } = parsed.data;
    const subjectLabel = subjectLabels[subject];
    const { data: enquiry, error: insertError } = await admin.from("enquiries").insert({ customer_id: customerId, customer_name: customerName, user_email: user.email, subject: subjectLabel, message, urgency, status: "new" }).select("id").single();
    if (insertError) throw insertError;
    const emailSubject = `${urgency === "high" ? "[URGENT] " : ""}Customer Portal: ${subjectLabel} - ${customerName}`;
    const email = await resend.emails.send({
      from: "Customer Portal <noreply@noreply.clewsrecycling.co.uk>",
      to: ["orders@clewsrecycling.co.uk"],
      reply_to: user.email,
      subject: emailSubject,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto"><h1 style="font-size:22px">Customer portal request</h1><p><strong>Customer:</strong> ${escapeHtml(customerName)}</p><p><strong>From:</strong> ${escapeHtml(user.email)}</p><p><strong>Subject:</strong> ${escapeHtml(subjectLabel)}</p><p><strong>Reference:</strong> enquiry ${escapeHtml(enquiry.id)}</p><div style="white-space:pre-wrap;border:1px solid #e3e8e5;padding:16px;border-radius:8px">${escapeHtml(message)}</div><p style="color:#586864;font-size:13px">Reply directly to this email to respond to the customer.</p></div>`,
    });
    if (email.error) {
      console.error("Customer portal email failed", email.error);
      return response({ error: "Your message was saved, but the office notification was delayed. Please call if it is urgent." }, 502);
    }
    return response({ success: true, enquiryId: enquiry.id });
  } catch (error) {
    console.error("Customer portal contact failed", error instanceof Error ? error.message : "Unknown error");
    return response({ error: "Your message could not be sent. Please try again." }, 500);
  }
});
