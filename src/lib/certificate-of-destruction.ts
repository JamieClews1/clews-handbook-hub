/**
 * Certificate of Destruction details for any ticket (Route One, Skiptrak,
 * Midweigh or a load report). Pure helpers so the PDF and the dialog agree.
 */
export interface CertificateTicket {
  ticketNumber: string | null;
  date: string | null;
  customerName?: string | null;
  siteName?: string | null;
  sitePostcode?: string | null;
  wasteDescription?: string | null;
  ewc?: string | null;
  /** Net weight in tonnes (already normalised from KG for Midweigh). */
  weightTonnes?: number | null;
}

/** Tonnes → whole kilograms; missing or invalid weights become null, never 0. */
export function certificateWeightKg(weightTonnes: number | null | undefined): number | null {
  if (weightTonnes == null || !Number.isFinite(Number(weightTonnes))) return null;
  return Math.round(Number(weightTonnes) * 1000);
}

/** Safe PDF file name such as COD-51085-2026-12-18.pdf. */
export function certificateFileName(ticketNumber: string | null | undefined, date: string | null | undefined) {
  const clean = (value: string) => value.trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  const ticket = clean(ticketNumber ?? "") || "ticket";
  const day = clean((date ?? "").slice(0, 10));
  return `COD-${ticket}${day ? `-${day}` : ""}.pdf`;
}

export interface SavedSignatory {
  method: string;
  name: string;
  position: string;
  signature: string | null;
}

export const SIGNATORY_STORAGE_KEY = "wasteone-cod-signatory-v1";

export function readSavedSignatory(storage: Pick<Storage, "getItem"> | null | undefined): SavedSignatory | null {
  try {
    const raw = storage?.getItem(SIGNATORY_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    return {
      method: typeof value.method === "string" ? value.method : "",
      name: typeof value.name === "string" ? value.name : "",
      position: typeof value.position === "string" ? value.position : "",
      signature: typeof value.signature === "string" && value.signature.startsWith("data:image/") ? value.signature : null,
    };
  } catch {
    return null;
  }
}
