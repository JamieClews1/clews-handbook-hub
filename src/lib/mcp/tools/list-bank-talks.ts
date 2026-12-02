import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "list_bank_talks",
  title: "List banked Toolbox Talks",
  description: "List the pre-written Toolbox Talks held in the bank (not live), with status and how often each has been used. Managers only.",
  inputSchema: {
    search: z.string().max(100).optional().describe("Optional words to look for in the title or summary."),
    include_archived: z.boolean().optional().describe("Include archived talks. Defaults to false."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ search, include_archived }, ctx) => {
    if (!ctx.isAuthenticated()) throw new ToolError("Not signed in.");
    const supabase = supabaseForUser(ctx);
    let query = supabase
      .from("toolbox_talk_templates")
      .select("id, title, summary, category, suggested_audience, season, duration_minutes, status, times_used, last_used_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (!include_archived) query = query.neq("status", "archived");
    const { data, error } = await query;
    if (error) throw new ToolError("The bank could not be read.");
    const q = (search ?? "").trim().toLowerCase();
    const talks = (data ?? [])
      .filter((t) => !q || `${t.title} ${t.summary}`.toLowerCase().includes(q))
      .map((t) => ({
        id: String(t.id), title: String(t.title), summary: String(t.summary ?? ""), category: String(t.category),
        audience: ((t.suggested_audience ?? []) as string[]).map(String), season: String(t.season),
        duration_minutes: t.duration_minutes == null ? null : Number(t.duration_minutes),
        status: String(t.status), times_used: Number(t.times_used ?? 0),
        last_used_at: t.last_used_at == null ? null : String(t.last_used_at),
      }));
    const text = talks.length
      ? talks.map((t) => `${t.id} · ${t.title} [${t.status}] · ${t.category} · ${t.audience.join(", ")} · used ${t.times_used}×`).join("\n")
      : "No banked talks found. Only managers can see the bank.";
    return { content: [{ type: "text", text }], structuredContent: { talks } };
  },
});
