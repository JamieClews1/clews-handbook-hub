import { jsPDF } from "jspdf";
import {
  DECLARATION,
  expectations,
  type TbtTalk,
  type TbtVersion,
} from "./studio";
/** Measure actual wrapped lines before rendering; never silently truncate a talk. */
export function talkPdf(talk: TbtTalk, version: TbtVersion) {
  const doc = new jsPDF();
  const css = getComputedStyle(document.documentElement);
  const rgb = (token: string): [number, number, number] => {
    const [h, s, l] = css
      .getPropertyValue(token)
      .trim()
      .split(/\s+/)
      .map(parseFloat);
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const f = (n: number) => {
      const k = (n + h / 30) % 12;
      return Math.round(
        255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
      );
    };
    return [f(0), f(8), f(4)];
  };
  const e = expectations(version.expectations);
  doc.setFontSize(15);
  const titleLines = doc.splitTextToSize(
    talk.title || "Untitled talk",
    182,
  ) as string[];
  const contentStart = 48 + Math.max(0, titleLines.length - 1) * 6;
  const sections = [
    ["1  Why we are talking about this", [version.why]],
    ["2  Key hazards", version.key_hazards.map((s) => `- ${s}`)],
    [
      "3  What we expect from you",
      Object.entries(e).flatMap(([key, values]) =>
        values.length
          ? [
              key === "emergency_steps"
                ? "Emergency steps"
                : key.charAt(0).toUpperCase() + key.slice(1),
              ...values.map((s, i) =>
                key === "emergency_steps" ? `${i + 1}. ${s}` : `- ${s}`,
              ),
            ]
          : [],
      ),
    ],
    ["4  Key messages", version.key_messages.map((s, i) => `${i + 1}. ${s}`)],
    [
      "5  Discussion questions",
      version.discussion_questions.map((s, i) => `${i + 1}. ${s}`),
    ],
    ["6  Declaration and sign-off", [DECLARATION]],
  ] as [string, string[]][];
  const layout = (size: number) => {
    doc.setFontSize(size);
    const lineHeight = size * 0.3528 * 1.22;
    const blocks = sections.map(([title, text]) => ({
      title,
      lines: text.flatMap(
        (s) => doc.splitTextToSize(s || "—", 182) as string[],
      ),
    }));
    let y = contentStart,
      pages = 1;
    for (const b of blocks) {
      const height = 8 + b.lines.length * lineHeight + 4;
      if (height > 224) return { pages: 99, blocks, lineHeight };
      if (y + height > 272) {
        pages++;
        y = 32;
      }
      y += height;
    }
    if (y + 55 > 272) pages++;
    return { pages, blocks, lineHeight };
  };
  let fontSize = 11,
    measured = layout(fontSize);
  while (measured.pages > 2 && fontSize > 9) {
    fontSize -= 0.5;
    measured = layout(fontSize);
  }
  if (measured.pages > 2)
    throw new Error(
      "This talk exceeds two A4 pages. Shorten the sections before approval.",
    );
  let page = 1,
    y = contentStart;
  const header = () => {
    doc.setFillColor(...rgb("--tbt-primary"));
    doc.rect(0, 0, 210, 20, "F");
    doc.setTextColor(...rgb("--tbt-surface"));
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("CLEWS RECYCLING — TOOLBOX TALK", 14, 12);
    doc.setTextColor(...rgb("--tbt-ink"));
    doc.setFontSize(10);
    doc.text(
      `TBT-${talk.number} | English | Version ${version.version_no}`,
      14,
      27,
    );
  };
  const footer = () => {
    doc.setFontSize(8);
    doc.setTextColor(...rgb("--tbt-mute"));
    doc.text(
      `Clews Recycling | TBT-${talk.number} | Page ${page} of ${measured.pages}`,
      14,
      288,
    );
  };
  header();
  doc.setFontSize(15);
  doc.text(titleLines, 14, 35);
  doc.setFontSize(9);
  doc.text(
    `Duration: approx. ${talk.duration_minutes} minutes | Audience: ${talk.audience_groups.join(", ")}`,
    14,
    contentStart - 4,
  );
  for (const b of measured.blocks) {
    const height = 8 + b.lines.length * measured.lineHeight + 4;
    if (y + height > 272) {
      footer();
      doc.addPage();
      page++;
      header();
      y = 32;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(fontSize + 1);
    doc.setTextColor(...rgb("--tbt-primary"));
    doc.text(b.title, 14, y);
    y += 8;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(fontSize);
    doc.setTextColor(...rgb("--tbt-ink"));
    for (const line of b.lines) {
      doc.text(line, 14, y);
      y += measured.lineHeight;
    }
    y += 4;
  }
  if (y + 55 > 272) {
    footer();
    doc.addPage();
    page++;
    header();
    y = 32;
  }
  doc.setFontSize(9);
  doc.text(
    "Name                                      Signature                                      Date",
    14,
    y,
  );
  y += 6;
  doc.setDrawColor(...rgb("--tbt-line"));
  for (let i = 0; i < 10; i++) {
    doc.line(14, y, 196, y);
    y += 4.5;
  }
  footer();
  return doc;
}
