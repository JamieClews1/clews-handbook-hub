export interface StandardRule { name: string; rule: string }

/** Read the saved section or general rules, whatever shape is missing. */
export function standardRows(value: unknown): StandardRule[] {
  return (Array.isArray(value) ? value : []).flatMap(raw => {
    const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const name = typeof o.name === "string" ? o.name : typeof o.section === "string" ? o.section : "";
    const rule = typeof o.rule === "string" ? o.rule : "";
    return name || rule ? [{ name, rule }] : [];
  });
}

/** A new version needs at least one section, and every row needs both a name and a rule. Returns the problem, or null. */
export function validStandard(sections: StandardRule[], rules: StandardRule[]): string | null {
  if (sections.length === 0) return "Add at least one section rule.";
  if ([...sections, ...rules].some(r => !r.name.trim() || !r.rule.trim())) return "Every row needs a name and a rule.";
  return null;
}

/** Talks whose titles share the most meaningful words with this one: the "no repeats" check that needs no AI. */
export function closestTalks<T extends { id: string; title: string | null }>(title: string, others: readonly T[], limit = 3): T[] {
  const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3 && !STOP.has(w)));
  const mine = words(title);
  if (mine.size === 0) return [];
  return others
    .map(t => ({ t, score: [...words(t.title ?? "")].filter(w => mine.has(w)).length }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => x.t);
}
const STOP = new Set(["with", "from", "that", "this", "your", "staff", "drivers", "yard", "talk", "safety", "safely", "work", "working"]);
