import { test } from "node:test";
import assert from "node:assert/strict";
import { DeepLError, translateTalk } from "../../../supabase/functions/tbt-claude/deepl";

const talk = { why: "Why", key_hazards: ["Hazard one", "Hazard two"], expectations: { shared: ["Stay clear"], drivers: [], yard: ["Wait"], emergency_steps: [] }, key_messages: ["Stop"], discussion_questions: ["What next?"] };

test("DeepL translates Polish, Ukrainian and Romanian from English without Claude, preserving section lists", async () => {
  for (const language of ["pl", "uk", "ro"] as const) {
    const request: typeof fetch = async (url, options) => {
      assert.equal(url, "https://api-free.deepl.com/v2/translate");
      const body = JSON.parse(String(options?.body));
      assert.equal(body.source_lang, "EN");
      assert.equal(body.target_lang, language.toUpperCase());
      return Response.json({ translations: body.text.map((text: string) => ({ text: `${language}: ${text}` })) });
    };
    const result = await translateTalk(talk, "Safety", language, "test:fx", request);
    assert.equal(result.title, `${language}: Safety`);
    assert.deepEqual(result.key_hazards, [`${language}: Hazard one`, `${language}: Hazard two`]);
    assert.deepEqual(result.expectations, { shared: [`${language}: Stay clear`], drivers: [], yard: [`${language}: Wait`], emergency_steps: [] });
    assert.deepEqual(result.discussion_questions, [`${language}: What next?`]);
  }
});

test("DeepL translates an approved live version without changing its English wording or approval", async () => {
  const liveVersion = { ...talk, approved_at: "2026-12-03T12:00:00Z" };
  const request: typeof fetch = async (_url, options) => {
    const body = JSON.parse(String(options?.body));
    return Response.json({ translations: body.text.map((text: string) => ({ text: `pl: ${text}` })) });
  };
  const result = await translateTalk(liveVersion, "Safety", "pl", "test:fx", request);
  assert.equal(result.why, "pl: Why");
  assert.equal(liveVersion.why, "Why");
  assert.equal(liveVersion.approved_at, "2026-12-03T12:00:00Z");
});

test("DeepL Pro endpoint and provider failures retain status and details", async () => {
  const request: typeof fetch = async url => {
    assert.equal(url, "https://api.deepl.com/v2/translate");
    return new Response("Quota exceeded", { status: 456 });
  };
  await assert.rejects(translateTalk(talk, "Safety", "pl", "test", request), e => e instanceof DeepLError && e.status === 456 && e.details === "Quota exceeded");
});

test("Incomplete translations fail rather than saving English as translated content", async () => {
  await assert.rejects(translateTalk(talk, "Safety", "ro", "test", async () => Response.json({ translations: [{ text: "Only title" }] })), /incomplete translation/);
});