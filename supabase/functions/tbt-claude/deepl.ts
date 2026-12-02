import { cleanContent, cleanTitle } from "./logic.ts";

export class DeepLError extends Error {
  constructor(public status: number, public details: string) {
    super(`DeepL translation failed [${status}]: ${details}`);
  }
}

/** Translate text leaves, retaining section keys, empty groups and list positions. */
export async function translateTalk(
  version: Record<string, unknown>, title: unknown, language: "pl" | "uk" | "ro",
  key: string, request: typeof fetch = fetch,
) {
  const source = { title: cleanTitle(title), ...cleanContent(version) };
  const texts: string[] = [];
  function collect(value: unknown): void {
    if (typeof value === "string") { if (value.trim()) texts.push(value); }
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  }
  collect(source);
  const translated: string[] = [];
  for (let offset = 0; offset < texts.length; offset += 50) {
    const batch = texts.slice(offset, offset + 50);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90_000);
    try {
      const response = await request(key.endsWith(":fx") ? "https://api-free.deepl.com/v2/translate" : "https://api.deepl.com/v2/translate", {
        method: "POST", signal: controller.signal,
        headers: { Authorization: `DeepL-Auth-Key ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: batch, source_lang: "EN", target_lang: language.toUpperCase(), preserve_formatting: true }),
      });
      if (!response.ok) throw new DeepLError(response.status, await response.text());
      const data = await response.json();
      const rows: unknown[] = Array.isArray(data.translations) ? data.translations : [];
      if (rows.length !== batch.length || rows.some(row => !row || typeof row !== "object" || !("text" in row) || typeof row.text !== "string" || !row.text.trim())) {
        throw new DeepLError(502, "DeepL returned an incomplete translation. Nothing has been saved.");
      }
      translated.push(...rows.map(row => (row as { text: string }).text));
    } finally { clearTimeout(timeout); }
  }
  let index = 0;
  function rebuild(value: unknown): unknown {
    if (typeof value === "string") return value.trim() ? translated[index++] : value;
    if (Array.isArray(value)) return value.map(rebuild);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, rebuild(child)]));
    return value;
  }
  return rebuild(source) as Record<string, unknown>;
}