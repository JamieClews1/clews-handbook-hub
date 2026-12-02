interface LawRow { id: string; title: string; effective: string | null; verification: string; linked_idea_codes: string[] | null; last_checked: string | null }
interface IdeaRow { id: string; code: string; topic: string; talk_id: string | null; audience: string }

/** The law watch item Claude should flag: marked "check" with a linked idea nobody has written, the longest unchecked first.
 *  Returns null when nothing qualifies, and the panel is hidden. */
export function lawSuggestion<L extends LawRow, I extends IdeaRow>(law: readonly L[], ideas: readonly I[]): { law: L; ideas: I[] } | null {
  const hits = law
    .filter(l => l.verification === "check")
    .map(l => ({ law: l, ideas: ideas.filter(i => !i.talk_id && (l.linked_idea_codes ?? []).includes(i.code)) }))
    .filter(x => x.ideas.length > 0)
    .sort((a, b) => (a.law.last_checked ?? "").localeCompare(b.law.last_checked ?? ""));
  return hits[0] ?? null;
}

interface SlotRow { week: number | null; talk_id: string | null }
/** The written talk planned for this week; with no week set on any slot, the first written talk of the month. */
export function thisWeeksTalk<S extends SlotRow, T extends { id: string; current_version_id: string | null }>(slots: readonly S[], talks: readonly T[], week: number): T | null {
  const written = slots.flatMap(s => {
    const talk = talks.find(t => t.id === s.talk_id && t.current_version_id);
    return talk ? [{ slot: s, talk }] : [];
  });
  return (written.find(x => x.slot.week === week) ?? written.find(x => x.slot.week == null))?.talk ?? null;
}
