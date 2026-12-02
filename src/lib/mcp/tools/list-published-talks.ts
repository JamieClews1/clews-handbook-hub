import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "list_published_talks",
  title: "List published Toolbox Talks",
  description: "List the Toolbox Talks already published to staff (reference, title, date, audience), to avoid writing a talk that repeats one.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (_args, ctx) => {
    if (!ctx.isAuthenticated()) throw new ToolError("Not signed in.");
    const { data, error } = await supabaseForUser(ctx)
      .from("toolbox_talks")
      .select("reference_code, title, created_date, user_types, is_mandatory")
      .eq("is_published", true)
      .order("created_date", { ascending: false })
      .limit(200);
    if (error) throw new ToolError("Published talks could not be read.");
    const talks = (data ?? []).map((t) => ({
      reference: String(t.reference_code), title: String(t.title), published: String(t.created_date),
      audience: ((t.user_types ?? []) as string[]).map(String), mandatory: Boolean(t.is_mandatory),
    }));
    const text = talks.length ? talks.map((t) => `${t.reference} · ${t.title} · ${t.published}`).join("\n") : "No published talks found.";
    return { content: [{ type: "text", text }], structuredContent: { talks } };
  },
});
