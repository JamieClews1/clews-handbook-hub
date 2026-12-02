import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "get_bank_talk",
  title: "Read a banked Toolbox Talk",
  description: "Read the full wording and details of one banked Toolbox Talk by its id from list_bank_talks.",
  inputSchema: { id: z.string().uuid().describe("The banked talk's id.") },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ id }, ctx) => {
    if (!ctx.isAuthenticated()) throw new ToolError("Not signed in.");
    const { data, error } = await supabaseForUser(ctx)
      .from("toolbox_talk_templates")
      .select("id, title, summary, body, category, suggested_audience, season, duration_minutes, default_mandatory, source_ref, status, times_used, last_used_at")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new ToolError("The talk could not be read.");
    if (!data) throw new ToolError("No banked talk with that id (only managers can see the bank).");
    const talk = {
      id: String(data.id), title: String(data.title), summary: String(data.summary ?? ""), body_html: String(data.body ?? ""),
      category: String(data.category), audience: ((data.suggested_audience ?? []) as string[]).map(String),
      season: String(data.season), duration_minutes: data.duration_minutes == null ? null : Number(data.duration_minutes),
      mandatory: Boolean(data.default_mandatory), source_ref: data.source_ref == null ? null : String(data.source_ref),
      status: String(data.status), times_used: Number(data.times_used ?? 0),
      last_used_at: data.last_used_at == null ? null : String(data.last_used_at),
    };
    return { content: [{ type: "text", text: `${talk.title} [${talk.status}]\n\n${talk.body_html}` }], structuredContent: { talk } };
  },
});
