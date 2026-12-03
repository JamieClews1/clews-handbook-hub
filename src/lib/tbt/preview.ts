import { jsPDF } from "jspdf";
import {
  DECLARATION,
  expectations,
  type Expectations,
  type TbtTalk,
  type TbtVersion,
} from "./studio";
import { DECLARATIONS, LANGUAGES, type TalkContent, type TbtLanguage } from "./data";

type PdfLabels = { why: string; hazards: string; expect: string; messages: string; questions: string; declaration: string; shared: string; drivers: string; yard: string; emergency_steps: string; name: string; signature: string; date: string };
/** Printed headings in each language; the wording under them comes from the saved translation. */
export const PDF_LABELS: Record<TbtLanguage, PdfLabels> = {
  en: { why: "Why we are talking about this", hazards: "Key hazards", expect: "What we expect from you", messages: "Key messages", questions: "Discussion questions", declaration: "Declaration and sign-off", shared: "Shared", drivers: "Drivers", yard: "Yard", emergency_steps: "Emergency steps", name: "Name", signature: "Signature", date: "Date" },
  pl: { why: "Dlaczego o tym rozmawiamy", hazards: "Główne zagrożenia", expect: "Czego od Ciebie oczekujemy", messages: "Najważniejsze informacje", questions: "Pytania do dyskusji", declaration: "Oświadczenie i podpis", shared: "Wszyscy", drivers: "Kierowcy", yard: "Plac", emergency_steps: "Postępowanie w sytuacji awaryjnej", name: "Imię i nazwisko", signature: "Podpis", date: "Data" },
  uk: { why: "Чому ми про це говоримо", hazards: "Основні небезпеки", expect: "Чого ми очікуємо від вас", messages: "Ключові повідомлення", questions: "Питання для обговорення", declaration: "Заява та підпис", shared: "Усі", drivers: "Водії", yard: "Майданчик", emergency_steps: "Дії в надзвичайній ситуації", name: "Ім'я та прізвище", signature: "Підпис", date: "Дата" },
  ro: { why: "De ce vorbim despre asta", hazards: "Principalele pericole", expect: "Ce așteptăm de la dumneavoastră", messages: "Mesaje-cheie", questions: "Întrebări pentru discuție", declaration: "Declarație și semnătură", shared: "Toți", drivers: "Șoferi", yard: "Curte", emergency_steps: "Pași în caz de urgență", name: "Nume", signature: "Semnătură", date: "Data" },
};
/** A saved translation to print instead of the English: the caller registers a font that covers its alphabet on `doc` first. */
export type TalkPdfTranslation = { language: TbtLanguage; content: TalkContent; doc: jsPDF; font: string };
/** Measure actual wrapped lines before rendering; never silently truncate a talk. */
export function talkPdf(talk: TbtTalk, version: TbtVersion, translation?: TalkPdfTranslation) {
  const doc = translation?.doc ?? new jsPDF();
  const font = translation?.font ?? "helvetica";
  const language = translation?.language ?? "en";
  const L = PDF_LABELS[language];
  const c = translation?.content;
  doc.setFont(font, "bold");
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
  const e = c?.expectations ?? expectations(version.expectations);
  doc.setFontSize(15);
  const titleLines = doc.splitTextToSize(
    c?.title || talk.title || "Untitled talk",
    182,
  ) as string[];
  const contentStart = 48 + Math.max(0, titleLines.length - 1) * 6;
  const sections = [
    [`1  ${L.why}`, [c?.why || version.why]],
    [`2  ${L.hazards}`, (c?.key_hazards ?? version.key_hazards).map((s) => `- ${s}`)],
    [
      `3  ${L.expect}`,
      Object.entries(e).flatMap(([key, values]) =>
        values.length
          ? [
              L[key as keyof Expectations],
              ...values.map((s, i) =>
                key === "emergency_steps" ? `${i + 1}. ${s}` : `- ${s}`,
              ),
            ]
          : [],
      ),
    ],
    [`4  ${L.messages}`, (c?.key_messages ?? version.key_messages).map((s, i) => `${i + 1}. ${s}`)],
    [
      `5  ${L.questions}`,
      (c?.discussion_questions ?? version.discussion_questions).map((s, i) => `${i + 1}. ${s}`),
    ],
    [`6  ${L.declaration}`, [translation ? DECLARATIONS[language] : DECLARATION]],
  ] as [string, string[]][];
  const layout = (size: number) => {
    doc.setFont(font, "normal");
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
  // English must fit two pages before approval; a translation runs longer, so it may shrink further and take a third page rather than fail.
  while (measured.pages > 2 && fontSize > (translation ? 8 : 9)) {
    fontSize -= 0.5;
    measured = layout(fontSize);
  }
  if (measured.pages > (translation ? 4 : 2))
    throw new Error(
      "This talk exceeds two A4 pages. Shorten the sections before approval.",
    );
  let page = 1,
    y = contentStart;
  const header = () => {
    doc.setFillColor(...rgb("--tbt-primary"));
    doc.rect(0, 0, 210, 20, "F");
    doc.setTextColor(...rgb("--tbt-surface"));
    doc.setFont(font, "bold");
    doc.setFontSize(13);
    doc.text("CLEWS RECYCLING — TOOLBOX TALK", 14, 12);
    doc.setTextColor(...rgb("--tbt-ink"));
    doc.setFontSize(10);
    doc.text(
      `TBT-${talk.number} | ${LANGUAGES.find((l) => l.code === language)?.name ?? "English"} | Version ${version.version_no}`,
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
    doc.setFont(font, "bold");
    doc.setFontSize(fontSize + 1);
    doc.setTextColor(...rgb("--tbt-primary"));
    doc.text(b.title, 14, y);
    y += 8;
    doc.setFont(font, "normal");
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
    L.name,
    14,
    y,
  );
  doc.text(L.signature, 82, y);
  doc.text(L.date, 160, y);
  y += 6;
  doc.setDrawColor(...rgb("--tbt-line"));
  for (let i = 0; i < 10; i++) {
    doc.line(14, y, 196, y);
    y += 4.5;
  }
  footer();
  return doc;
}
