import { talkPdf } from "./preview";
import { parseSignature } from "./signature";
import { fromEarlierPage } from "./talk-record";
import { GROUP_LABEL, languageLabel, londonDateTime, type TbtSession, type TbtSignature } from "./data";
import type { TbtTalk, TbtVersion } from "./studio";

/** The talk as delivered, followed by the register of who signed in that session. */
export function sessionPdf(
  talk: TbtTalk, version: TbtVersion, session: TbtSession, signatures: TbtSignature[],
  names: Record<string, string>, missed: string[],
) {
  return registerPdf(talk, version, [
    `Delivered ${londonDateTime(session.date_time)}${session.site ? ` · ${session.site}` : ""}${session.group_label ? ` · ${session.group_label}` : ""}`,
    `Delivered by: ${session.delivered_by ? names[session.delivered_by] ?? "Recorded" : "Not recorded"} · Teams: ${session.audience_groups.map(g => GROUP_LABEL[g] ?? g).join(", ") || "—"} · ${
      fromEarlierPage(session) ? "Signed on screen on the earlier Toolbox Talks page" : session.source === "legacy_paper" ? "Entered from a paper sheet" : session.source === "remote" ? "Read and signed individually" : "Live session"}`,
  ], signatures, names, missed, [
    ...(session.questions_raised?.trim() ? [`Questions raised: ${session.questions_raised.trim()}`] : []),
    ...(Array.isArray(session.actions) ? session.actions : []).map(a => {
      const action = a as { text?: string; owner_id?: string; due?: string };
      return `Action: ${action.text ?? ""}${action.owner_id ? ` — ${names[action.owner_id] ?? ""}` : ""}${action.due ? ` — due ${action.due}` : ""}`;
    }),
  ]);
}

/** The talk's current wording followed by every sign-off on that version, whichever session or page it was taken on. */
export function talkRecordPdf(
  talk: TbtTalk, version: TbtVersion, sessionCount: number, signatures: TbtSignature[], names: Record<string, string>, missed: string[],
) {
  return registerPdf(talk, version, [
    `Every sign-off recorded for this version · ${sessionCount} ${sessionCount === 1 ? "session" : "sessions"} · Teams: ${talk.audience_groups.map(g => GROUP_LABEL[g] ?? g).join(", ") || "—"}`,
  ], signatures, names, missed, []);
}

/** Talk wording, then a register of signatures. Rows are measured so nothing is clipped. */
function registerPdf(
  talk: TbtTalk, version: TbtVersion, headLines: string[], signatures: TbtSignature[],
  names: Record<string, string>, missed: string[], extraNotes: string[],
) {
  const doc = talkPdf(talk, version);
  const rowHeight = 14;
  let y = 0;
  const head = (first: boolean) => {
    doc.addPage();
    doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(21, 23, 26);
    doc.text(`TBT-${talk.number} · Sign-off register${first ? "" : " (continued)"}`, 14, 16);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    y = 22;
    if (first) {
      const lines = [
        `${talk.title} · Version ${version.version_no}`,
        ...headLines,
      ];
      for (const line of lines) for (const l of doc.splitTextToSize(line, 182) as string[]) { doc.text(l, 14, y); y += 4.5; }
      y += 2;
    }
    doc.setFillColor(21, 23, 26); doc.rect(14, y, 182, 7, "F");
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold");
    doc.text("Name", 16, y + 5); doc.text("Company", 72, y + 5); doc.text("Lang", 108, y + 5); doc.text("Signed", 120, y + 5); doc.text("Signature", 158, y + 5);
    doc.setTextColor(21, 23, 26); doc.setFont("helvetica", "normal");
    y += 7;
  };
  head(true);
  const ordered = [...signatures].sort((a, b) => a.signed_at.localeCompare(b.signed_at));
  for (const s of ordered) {
    if (y + rowHeight > 280) head(false);
    const name = s.user_id ? names[s.user_id] ?? "Staff member" : `${s.guest_name ?? "Visitor"} (visitor)`;
    doc.text((doc.splitTextToSize(name, 54) as string[]).slice(0, 2), 16, y + 6);
    doc.text((doc.splitTextToSize(s.user_id ? "Clews Recycling" : s.guest_company ?? "—", 34) as string[]).slice(0, 2), 72, y + 6);
    doc.text(languageLabel(s.language), 108, y + 6);
    doc.text((doc.splitTextToSize(londonDateTime(s.signed_at), 36) as string[]).slice(0, 2), 120, y + 6);
    const sig = parseSignature(s.signature_svg);
    const box = { x: 158, y: y + 1.5, w: 36, h: rowHeight - 3 };
    if (sig.kind === "image") {
      try { doc.addImage(sig.dataUrl, sig.dataUrl.includes("image/jpeg") ? "JPEG" : "PNG", box.x, box.y, box.w, box.h); } catch { doc.text("On file", box.x, y + 6); }
    } else if (sig.kind === "paths") {
      const scale = Math.min(box.w / sig.width, box.h / sig.height);
      doc.setLineWidth(0.3); doc.setDrawColor(21, 23, 26);
      for (const stroke of sig.strokes)
        for (let i = 1; i < stroke.length; i++)
          doc.line(box.x + stroke[i - 1].x * scale, box.y + stroke[i - 1].y * scale, box.x + stroke[i].x * scale, box.y + stroke[i].y * scale);
    } else doc.text(s.method === "paper_entry" ? "On paper sheet" : "—", box.x, y + 6);
    doc.setDrawColor(217, 220, 214); doc.setLineWidth(0.2); doc.line(14, y + rowHeight, 196, y + rowHeight);
    y += rowHeight;
  }
  if (!ordered.length) { doc.text("No signatures were recorded in this session.", 16, y + 6); y += 10; }
  y += 6;
  const notes = [
    `${ordered.length} signed${missed.length ? ` · ${missed.length} not signed: ${missed.join(", ")}` : ""}`,
    ...extraNotes,
  ];
  doc.setFontSize(9);
  for (const note of notes) for (const l of doc.splitTextToSize(note, 182) as string[]) {
    if (y > 284) { doc.addPage(); y = 16; }
    doc.text(l, 14, y); y += 4.5;
  }
  return doc;
}
