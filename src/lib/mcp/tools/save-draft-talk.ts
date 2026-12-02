import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";
import { bankRowFromDraft, draftFromAssistant } from "../bank-draft";

export default defineTool({
  name: "save_draft_talk",
  title: "Save a draft Toolbox Talk to the bank",
  description:
    "Save a new Toolbox Talk into the bank as a Draft. It is not live: nobody is asked to sign until a manager reviews it in the portal, marks it Ready and publishes it. Managers only.",
  inputSchema: {
    title: z.string().min(3).max(200).describe("Talk title."),
    audience: z.array(z.enum(["driver", "yard", "office", "management"])).min(1).describe("Who the talk is for."),
    body_markdown: z.string().min(50).max(40000).describe(
      "The talk in Markdown (no HTML), with ## headings: Why we are talking about this, Key points, Discussion questions, Actions / what we expect.",
    ),
    category: z.enum(["Vehicles & Driving", "Yard & Plant", "Weather & Seasonal", "Health & Welfare", "PPE", "Fire", "Manual Handling", "Other"]).optional().describe("Category; defaults to Other."),
    season: z.enum(["All year", "Winter", "Spring", "Summer", "Autumn"]).optional().describe("Season; defaults to All year."),
    duration_minutes: z.number().int().min(1).max(120).optional().describe("Roughly how long the talk takes."),
    mandatory: z.boolean().optional().describe("Suggest the talk as mandatory. The manager decides when publishing."),
    summary: z.string().max(400).optional().describe("One or two sentences shown on the bank card."),
    source_ref: z.string().max(300).optional().describe("Where the content came from, e.g. an HSE guidance reference."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  handler: async (input, ctx) => {
    if (!ctx.isAuthenticated()) throw new ToolError("Not signed in.");
    const talk = draftFromAssistant(input);
    if (talk.errors.length) throw new ToolError(talk.errors.join("; "));
    const { data, error } = await supabaseForUser(ctx)
      .from("toolbox_talk_templates")
      .insert(bankRowFromDraft(talk, ctx.getUserId() ?? null))
      .select("id, title")
      .single();
    if (error) {
      throw new ToolError(
        error.code === "42501" ? "Only managers can save talks to the bank." : "The talk could not be saved to the bank.",
      );
    }
    const notes = talk.warnings.length ? ` Notes: ${talk.warnings.join("; ")}.` : "";
    return {
      content: [{ type: "text", text: `Saved "${data.title}" to the bank as a Draft. It is not live; a manager must review and publish it in the portal.${notes}` }],
      structuredContent: { id: String(data.id), title: String(data.title), status: "draft", warnings: talk.warnings },
    };
  },
});
