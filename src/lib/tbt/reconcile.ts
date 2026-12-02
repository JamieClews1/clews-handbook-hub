export interface ReconcileRow { number: number; title: string; before: number; after: number; match: boolean }

/** Compare sign-off totals per talk number between the earlier Toolbox Talks page and the new records. */
export function reconcile(
  talks: readonly { number: number; title: string }[],
  before: ReadonlyMap<number, number>,
  after: ReadonlyMap<number, number>,
): { rows: ReconcileRow[]; before: number; after: number; allMatch: boolean } {
  const rows = talks
    .map(t => ({ number: t.number, title: t.title, before: before.get(t.number) ?? 0, after: after.get(t.number) ?? 0 }))
    .filter(r => r.before > 0 || r.after > 0)
    .map(r => ({ ...r, match: r.before === r.after }))
    .sort((a, b) => a.number - b.number);
  return { rows, before: rows.reduce((n, r) => n + r.before, 0), after: rows.reduce((n, r) => n + r.after, 0), allMatch: rows.every(r => r.match) };
}

export const talkNumberOf = (reference: string | null) => Number(/(\d+)/.exec(reference ?? "")?.[1] ?? NaN);
