import { parseCoshhRows, type CoshhAssessment } from "@/lib/coshh";

/** Reads a Word (.docx) COSHH form into assessment fields for staff to check before saving. */
export async function readCoshhWordFile(file: File): Promise<Partial<CoshhAssessment>> {
  if (!/\.docx$/i.test(file.name)) throw new Error("Choose a Word .docx file. Older .doc files need saving as .docx first.");
  const mammoth = await import("mammoth");
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
  const html = new DOMParser().parseFromString(value, "text/html");
  const rows = Array.from(html.querySelectorAll("tr")).map(tr => Array.from(tr.children).map(td => td.textContent ?? ""));
  const fields = parseCoshhRows(rows);
  if (!fields.substance) throw new Error("No “Substance used” box was found in this file, so it does not look like a COSHH assessment.");
  return fields;
}
