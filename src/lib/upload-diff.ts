/**
 * Data Uploads re-send the whole Skiptrak/Midweigh export each time, so almost
 * every row is already stored unchanged. Rewriting unchanged rows burns the
 * database's disk budget (it stalled the portal), so only new or changed rows
 * are written.
 */

function normalise(value: unknown): unknown {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed !== "" && /^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
    return trimmed;
  }
  if (Array.isArray(value)) return value.map(normalise);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = normalise((value as Record<string, unknown>)[key]);
      if (v !== null) out[key] = v;
    }
    return out;
  }
  return value;
}

/** True when any field being uploaded differs from the stored row (or the row is new). */
export function rowNeedsWrite(
  incoming: Record<string, unknown>,
  existing: Record<string, unknown> | undefined | null,
): boolean {
  if (!existing) return true;
  for (const key of Object.keys(incoming)) {
    if (JSON.stringify(normalise(incoming[key])) !== JSON.stringify(normalise(existing[key]))) return true;
  }
  return false;
}

/**
 * Jobs whose waste name/EWC staff corrected in the portal (waste stream
 * standardisation) keep the corrected values when the same job is uploaded
 * again from an export that still carries the old wording.
 */
export function keepCorrectedWaste<T extends { ewc?: string | null; waste_description?: string | null }>(
  incoming: T,
  existing: { ewc?: string | null; waste_description?: string | null; waste_corrected_at?: string | null } | undefined | null,
): T {
  if (!existing?.waste_corrected_at) return incoming;
  return { ...incoming, ewc: existing.ewc ?? null, waste_description: existing.waste_description ?? null };
}

/**
 * The stored spreadsheet row after an upload: columns the new file carries take
 * the file's value (blank included), and columns the file does not have at all
 * keep what was stored. An export saved with a reduced column layout therefore
 * cannot wipe charges, order numbers or other details it never contained.
 */
export function mergeUploadedRaw(
  existing: Record<string, unknown> | null | undefined,
  incoming: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const stored = existing && typeof existing === "object" && !Array.isArray(existing) ? existing : {};
  return { ...stored, ...(incoming ?? {}) };
}

// "Order mo" is how the current Skiptrak export spells its order number heading.
const ORDER_PO_HEADING = /^(order\s*mo\.?|(order\s*\/\s*po|po\s*\/\s*order)(\s*(no|number)\.?)?)$/i;

/**
 * Midweigh exports carry the customer's order number under "Order/PO" and the
 * current Skiptrak export under "Order mo". Every screen, report and database
 * search reads the uploaded order number from "Order No", so the value is also stored there at
 * upload: one place recognises the heading and no reader needs a new alias.
 * The original column is kept, and a row with its own "Order No" is untouched.
 */
export function withUploadedOrderNumber<T extends Record<string, unknown>>(row: T): T {
  const heading = Object.keys(row).find((key) => ORDER_PO_HEADING.test(key.trim()));
  if (!heading) return row;
  const own = row["Order No"];
  if (own != null && String(own).trim() !== "") return row;
  const text = row[heading] == null ? "" : String(row[heading]).trim();
  return { ...row, "Order No": text || null };
}

/**
 * Midweigh's newer layout writes 0 in "Cost" for a ticket that has not been
 * priced, where it used to leave the cell blank. A stored 0 would read as a
 * real £0 charge, so totals would stop saying "to confirm"; unpriced stays blank.
 */
export function withUnpricedMidweighCost<T extends Record<string, unknown>>(row: T): T {
  if (!("Cost" in row)) return row;
  const cost = row.Cost;
  const zero = cost === 0 || (typeof cost === "string" && cost.trim() !== "" && Number(cost) === 0);
  return zero ? { ...row, Cost: null } : row;
}
