import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";
import {
  ACTIONS, PROMPT_VERSION, REWRITE_STYLES, SECTIONS, anonymise, claudeErrorMessage, cleanChanges, cleanContent,
  cleanSources, cleanTitle, draftRows, modelFor, systemBlocks, toolFor, type SectionKey, type TbtClaudeAction,
} from "./logic.ts";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const uuid = z.string().uuid();
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("write_from_idea"), idea_id: uuid.optional(), topic: z.string().trim().max(300).optional(),
    audience: z.enum(["drivers", "yard", "all_staff"]).optional(), format: z.enum(["shared", "separate", "drivers_only", "yard_only", "all_staff"]).optional(),
    notes: z.string().trim().max(2000).optional() }),
  z.object({ action: z.literal("write_from_event"), event_text: z.string().trim().min(20).max(6000),
    audience: z.enum(["drivers", "yard", "all_staff"]).optional() }),
  z.object({ action: z.literal("check_standard"), version_id: uuid }),
  z.object({ action: z.literal("rewrite_section"), version_id: uuid, section: z.enum(SECTIONS),
    style: z.enum(["simpler", "shorter", "firmer", "site", "custom"]), instruction: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal("check_facts"), version_id: uuid }),
  z.object({ action: z.literal("translate"), version_id: uuid, languages: z.array(z.enum(["pl", "uk", "ro"])).min(1).max(3) }),
  z.object({ action: z.literal("convert_upload"), text: z.string().trim().max(60000).optional(),
    pdf_base64: z.string().max(7_000_000).optional(), filename: z.string().max(200).optional() }),
  z.object({ action: z.literal("suggest_ideas"), audience: z.enum(["drivers", "yard", "all_staff"]).optional(),
    area: z.string().trim().max(100).optional(), notes: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal("bank_gaps") }),
  z.object({ action: z.literal("ask"), version_id: uuid, text: z.string().trim().min(3).max(2000) }),
]);

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}

/** 120-second limit and one retry when Claude is rate-limited or overloaded. */
async function callClaude(key: string, body: unknown) {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120_000);
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify(body),
      });
      if ((res.status === 429 || res.status === 529) && attempt === 0) {
        await res.body?.cancel();
        await new Promise(r => setTimeout(r, 3000));
        continue;
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Configuration unavailable." }, 503);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Please sign in." }, 401);
  // Every read and every talk change runs as the signed-in person, so the database rules decide what is allowed.
  const db = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
  const { data: claims, error: claimsError } = await db.auth.getClaims(authorization.slice(7));
  const userId = claims?.claims?.sub as string | undefined;
  if (claimsError || !userId) return json({ error: "Please sign in again." }, 401);
  const { data: canAuthor } = await db.rpc("tbt_can_author", { _user_id: userId });
  if (!canAuthor) return json({ error: "Only Toolbox Talks authors can use Claude." }, 403);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "The request was not understood.", fields: parsed.error.flatten().fieldErrors }, 400);
  const input = parsed.data;
  const action: TbtClaudeAction = input.action;
  if (!ACTIONS.includes(action)) return json({ error: "Unknown action." }, 400);

  const claudeKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!claudeKey) return json({ error: "The Claude connection is not set up." }, 503);
  // The only thing written outside the person's own permissions is the audit row for the call.
  const audit = createClient(url, service);

  try {
    const [settings, standard, library] = await Promise.all([
      db.from("tbt_settings").select("key,value").in("key", ["models", "company_profile"]),
      db.from("tbt_standard").select("version,sections,rules").eq("active", true).maybeSingle(),
      db.from("tbt_talks").select("id,number,title,status,audience_format,area").neq("status", "retired").order("number"),
    ]);
    if (settings.error) throw settings.error;
    if (library.error) throw library.error;
    const setting = (key: string) => (settings.data ?? []).find(s => s.key === key)?.value as Record<string, string> | undefined;
    const model = modelFor(action, setting("models") ?? {});
    if (!model) return json({ error: "No Claude model is set in the Toolbox Talks settings." }, 503);
    const libraryText = (library.data ?? []).map(t => `TBT-${t.number} ${t.title} (${t.audience_format}${t.area ? ", " + t.area : ""}, ${t.status})`).join("\n") || "No talks yet.";

    const loadVersion = async (versionId: string) => {
      const { data: v, error } = await db.from("tbt_talk_versions").select("*").eq("id", versionId).maybeSingle();
      if (error) throw error;
      if (!v) throw new Response(JSON.stringify({ error: "That version could not be found." }), { status: 404 });
      const { data: t } = await db.from("tbt_talks").select("id,number,title,audience_format,duration_minutes,paired_talk_id,source_idea_id").eq("id", v.talk_id).maybeSingle();
      return { v, t };
    };
    const versionText = (v: Record<string, unknown>, t: Record<string, unknown> | null) =>
      JSON.stringify({ title: t?.title, audience_format: t?.audience_format, duration_minutes: t?.duration_minutes, ...cleanContent(v), sources: v.sources });

    let task = "";
    let ideaId: string | null = null, area: string | null = null, versionId: string | null = null, talkId: string | null = null;
    let userContent: unknown = null;
    let maxTokens = 4096;

    if (input.action === "write_from_idea") {
      let idea: Record<string, unknown> | null = null;
      if (input.idea_id) {
        const { data, error } = await db.from("tbt_ideas").select("*").eq("id", input.idea_id).maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: "That idea could not be found." }, 404);
        if (data.talk_id) return json({ error: "This idea already has a talk.", talk_id: data.talk_id }, 409);
        idea = data; ideaId = data.id; area = data.area;
      } else if (!input.topic) return json({ error: "Give a topic or choose an idea." }, 400);
      const { data: laws } = idea
        ? await db.from("tbt_law_items").select("title,effective,meaning,status_note,verification,source_url").contains("linked_idea_codes", [idea.code as string])
        : { data: [] };
      task = `Write a new toolbox talk.\nIdea: ${JSON.stringify(idea ?? { topic: input.topic, audience: input.audience, format: input.format })}\n` +
        (input.format ? `Requested format: ${input.format}\n` : "") + (input.notes ? `Extra notes from the author: ${input.notes}\n` : "") +
        `Linked law items (say the date may change when verification is "check" or "planned"): ${JSON.stringify(laws ?? [])}\n` +
        `Existing talks, do not repeat them:\n${libraryText}`;
      maxTokens = 6000;
    } else if (input.action === "write_from_event") {
      task = `Write a new toolbox talk from this event. Personal details have been removed; never add any back. Put what happened, without names, in "why".\n` +
        `Event: ${anonymise(input.event_text)}\nAudience: ${input.audience ?? "decide from the event"}\nExisting talks, do not repeat them:\n${libraryText}`;
      maxTokens = 6000;
    } else if (input.action === "convert_upload") {
      if (!input.text && !input.pdf_base64) return json({ error: "Paste the talk or attach a file." }, 400);
      task = `Convert this existing toolbox talk into the house sections. Keep its meaning and facts; do not add new facts. ` +
        `If the title contains a TBT number, leave the number out. File name: ${input.filename ?? "pasted text"}\nExisting talks:\n${libraryText}`;
      userContent = input.pdf_base64
        ? [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: input.pdf_base64 } }, { type: "text", text: task }]
        : `${task}\n\nTalk text:\n${input.text}`;
      maxTokens = 6000;
    } else if (input.action === "suggest_ideas") {
      const [{ data: ideas }, { data: laws }] = await Promise.all([
        db.from("tbt_ideas").select("code,topic,audience,area"),
        db.from("tbt_law_items").select("title,effective,verification"),
      ]);
      task = `Suggest up to 10 new talk ideas for our drivers and yard. Skip anything already covered.\nFilters: ${JSON.stringify({ audience: input.audience, area: input.area, notes: input.notes })}\n` +
        `Ideas bank:\n${(ideas ?? []).map(i => `${i.code} ${i.topic} (${i.audience}, ${i.area ?? ""})`).join("\n")}\nLibrary:\n${libraryText}\nLaw watch: ${JSON.stringify(laws ?? [])}`;
    } else if (input.action === "bank_gaps") {
      const from = new Date(); from.setUTCDate(1);
      const to = new Date(from); to.setUTCMonth(to.getUTCMonth() + 3);
      const [{ data: bank }, { data: slots }] = await Promise.all([
        db.from("tbt_bank").select("number,title,status,season_tags,area"),
        db.from("tbt_plan_slots").select("month,theme,note,kind,talk_id,idea_id").gte("month", from.toISOString().slice(0, 10)).lt("month", to.toISOString().slice(0, 10)),
      ]);
      task = `Compare the talk bank with the next 3 months of the seasonal plan and the season in England (today is ${new Date().toISOString().slice(0, 10)}). ` +
        `Suggest up to 3 talks worth keeping ready in the bank, for example for sudden weather or an incident.\nBank: ${JSON.stringify(bank ?? [])}\nPlan: ${JSON.stringify(slots ?? [])}\nLibrary:\n${libraryText}`;
    } else {
      const { v, t } = await loadVersion(input.version_id);
      versionId = v.id; talkId = v.talk_id;
      const current = versionText(v, t);
      if (input.action === "check_standard") {
        task = `Check this talk against every rule of the writing standard. Give one entry per rule, with a short fix for each failure.\nTalk: ${current}`;
      } else if (input.action === "check_facts") {
        task = `List every factual claim in this talk (statistics, dates, legal requirements, case details). Web search is not available, so mark a claim verified only when the talk already gives a source web address for it; otherwise mark it unverified and put the best place to check in "label".\nTalk: ${current}`;
      } else if (input.action === "rewrite_section") {
        const how = input.style === "custom" ? (input.instruction || "Improve it.") : REWRITE_STYLES[input.style];
        task = `Rewrite only the "${input.section}" section. ${how} Keep the facts and keep to the writing standard. Return only that section in "changes".\nTalk: ${current}`;
      } else if (input.action === "ask") {
        task = `The author asks: ${input.text}\nAnswer in "explanation". If wording should change, put the replacement sections in "changes"; otherwise leave "changes" empty.\nTalk: ${current}\nLibrary:\n${libraryText}`;
      } else if (input.action === "translate") {
        task = `Translate this talk into: ${input.languages.join(", ")} (pl = Polish, uk = Ukrainian, ro = Romanian). Use plain, natural wording a driver or yard worker would use. ` +
          `Keep the same structure and the same number of items in every list. For each language also give a plain English back-translation of the whole talk so a reviewer can check the meaning.\nTalk: ${current}`;
        maxTokens = 16000;
      }
    }

    const tool = toolFor(action);
    const request = {
      model, max_tokens: maxTokens,
      system: systemBlocks(standard.data ?? null, setting("company_profile")),
      tools: [tool], tool_choice: { type: "tool", name: tool.name },
      messages: [{ role: "user", content: userContent ?? task }],
    };
    const inputHash = await sha256(JSON.stringify({ model, task, pdf: input.action === "convert_upload" ? input.pdf_base64?.length ?? 0 : 0 }));
    const started = Date.now();
    const log = async (row: Record<string, unknown>) => {
      const { data, error } = await audit.from("tbt_ai_runs").insert({
        action, model, prompt_version: PROMPT_VERSION, input_hash: inputHash, requested_by: userId, created_by: userId,
        talk_id: talkId, idea_id: ideaId, latency_ms: Date.now() - started, ...row,
      }).select("id").single();
      if (error) console.error("tbt_ai_runs insert failed", error.message);
      return data?.id as string | undefined;
    };

    let res: Response;
    try {
      res = await callClaude(claudeKey, request);
    } catch (e) {
      const timedOut = e instanceof DOMException && e.name === "AbortError";
      await log({ status: "error", error: timedOut ? "timeout" : "network" });
      return json({ error: timedOut ? "Claude took longer than two minutes. Please try again." : "Claude could not be reached. Please try again." }, 504);
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const reason = String(err?.error?.message ?? "");
      console.error("Claude error", res.status, reason);
      await log({ status: "error", error: `${res.status} ${reason}`.slice(0, 500) });
      return json({ error: claudeErrorMessage(res.status, reason) }, res.status === 429 ? 429 : 502);
    }
    const result = await res.json();
    const block = (result.content ?? []).find((b: { type: string }) => b.type === "tool_use");
    const usage = { tokens_in: result.usage?.input_tokens ?? null, tokens_out: result.usage?.output_tokens ?? null };
    if (!block?.input) {
      await log({ status: "error", error: "no tool output", ...usage });
      return json({ error: "Claude returned nothing usable. Please try again." }, 502);
    }
    const out = block.input as Record<string, unknown>;
    const runId = await log({ status: "ok", output: out, ...usage });
    const meta = { run_id: runId ?? null, model, prompt_version: PROMPT_VERSION };

    if (input.action === "write_from_idea" || input.action === "write_from_event" || input.action === "convert_upload") {
      // New talks start as drafts. Nothing here sets a status: only a named person can move a talk on.
      const rows = draftRows(out, { ownerId: userId, ideaId, area });
      const { data: talk, error: talkError } = await db.from("tbt_talks").insert(rows.talk).select("id,number,title").single();
      if (talkError) throw talkError;
      const { data: version, error: versionError } = await db.from("tbt_talk_versions")
        .insert({ ...rows.version, talk_id: talk.id, ai_run_id: runId ?? null }).select("id").single();
      if (versionError) throw versionError;
      const { error: linkError } = await db.from("tbt_talks").update({ current_version_id: version.id }).eq("id", talk.id);
      if (linkError) throw linkError;
      if (ideaId) {
        const { error: ideaError } = await db.from("tbt_ideas").update({ talk_id: talk.id, status: "drafting" }).eq("id", ideaId);
        if (ideaError) throw ideaError;
      }
      if (runId) await audit.from("tbt_ai_runs").update({ talk_id: talk.id }).eq("id", runId);
      return json({ ...meta, talk_id: talk.id, number: talk.number, title: talk.title, overlaps: rows.overlaps });
    }
    if (input.action === "check_standard") {
      const checks = (Array.isArray(out.checks) ? out.checks : []).slice(0, 30);
      return json({ ...meta, checks, summary: typeof out.summary === "string" ? out.summary : "" });
    }
    if (input.action === "check_facts") return json({ ...meta, sources: cleanSources(out.sources) });
    if (input.action === "rewrite_section" || input.action === "ask") {
      const only = input.action === "rewrite_section" ? input.section as SectionKey : undefined;
      return json({ ...meta, explanation: typeof out.explanation === "string" ? out.explanation : "", changes: cleanChanges(out.changes, only) });
    }
    if (input.action === "translate") {
      const { data: existing } = await db.from("tbt_talk_translations").select("language,status").eq("version_id", versionId!);
      const saved: string[] = [], skipped: string[] = [];
      for (const raw of (Array.isArray(out.translations) ? out.translations : []) as Record<string, unknown>[]) {
        const language = String(raw.language);
        if (!(input.languages as string[]).includes(language)) continue;
        // An approved translation is never overwritten by a machine draft.
        if ((existing ?? []).some(e => e.language === language && e.status === "approved")) { skipped.push(language); continue; }
        const c = (raw.content ?? {}) as Record<string, unknown>;
        const row = {
          version_id: versionId!, language, source: "claude", status: "draft",
          content: { title: cleanTitle(c.title), ...cleanContent(c) },
          back_translation: typeof raw.back_translation === "string" ? raw.back_translation.slice(0, 20000) : null,
        };
        const { error } = await db.from("tbt_talk_translations").upsert(row, { onConflict: "version_id,language" });
        if (error) throw error;
        saved.push(language);
      }
      return json({ ...meta, saved, skipped });
    }
    if (input.action === "suggest_ideas") return json({ ...meta, ideas: (Array.isArray(out.ideas) ? out.ideas : []).slice(0, 10) });
    return json({ ...meta, gaps: (Array.isArray(out.gaps) ? out.gaps : []).slice(0, 3) });
  } catch (e) {
    if (e instanceof Response) return new Response(await e.text(), { status: e.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    console.error("tbt-claude failed", e);
    const message = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "";
    return json({ error: message && message.length < 200 ? message : "The request could not be completed." }, 500);
  }
});
