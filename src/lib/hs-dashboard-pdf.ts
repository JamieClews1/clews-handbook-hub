import jsPDF from "jspdf";
import { formatDate } from "@/lib/coshh";
import { TEAMS, type HsDashboard } from "@/lib/hs-dashboard";

/** A plain A4 summary of the overview as it stands on screen; it reads the figures only. */
export function downloadHsReport(dash: HsDashboard, meta: { today: string; team: string }) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const left = 15, width = 180, bottom = 280;
  let y = 18;
  const room = (h: number) => { if (y + h > bottom) { doc.addPage(); y = 18; } };
  const heading = (text: string) => { room(14); y += 4; doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(20); doc.text(text, left, y); y += 2; doc.setDrawColor(200).line(left, y, left + width, y); y += 5; };
  const line = (text: string, opts: { bold?: boolean; indent?: number } = {}) => {
    doc.setFont("helvetica", opts.bold ? "bold" : "normal").setFontSize(10).setTextColor(40);
    const rows = doc.splitTextToSize(text, width - (opts.indent ?? 0)) as string[];
    room(rows.length * 5);
    doc.text(rows, left + (opts.indent ?? 0), y);
    y += rows.length * 5;
  };

  doc.setFont("helvetica", "bold").setFontSize(18).text("Health & Safety report", left, y); y += 7;
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(90).text(`Clews Recycling Ltd · Unit 17, Hunters Lane · ${formatDate(meta.today)} · ${meta.team}`, left, y); y += 8;

  heading("Summary");
  line(`Compliance score: ${dash.score === null ? "not available" : `${dash.score}%`} (${dash.onTime} of ${dash.total} checks, reviews and sign-offs on time)`, { bold: true });
  line(`Overdue items: ${dash.overdue}   ·   Walk around jobs due in 7 days: ${dash.dueSoon}   ·   Signatures owed: ${dash.signaturesOwed}   ·   Open jobs with no owner: ${dash.unassigned}`);

  heading("By area");
  for (const m of dash.modules) line(`${m.label} [${m.rag.toUpperCase()}]: ${m.headline} — ${m.detail}`);

  heading("Act now");
  if (!dash.act.length) line("Nothing needs action.");
  for (const a of dash.act) line(`• ${a.label} — ${a.module} · ${a.due} · ${a.owner}`);

  heading("Coming up in the next 30 days");
  if (!dash.upcoming.length) line("Nothing scheduled.");
  for (const u of dash.upcoming) line(`• ${formatDate(u.date)}  ${u.title} (${u.detail})`);

  heading("Sign-off by team (% of required signatures)");
  const show = (v: number | null) => (v === null ? "—" : `${v}%`);
  for (const r of dash.signOff) line(`${r.label}: all staff ${show(r.cells.all)} · ${TEAMS.map(t => `${t} ${show(r.cells[t])}`).join(" · ")}`);

  heading("Near misses");
  line(`${dash.nearMiss.total} reports on record, ${dash.nearMiss.pending} awaiting review${dash.nearMiss.pending ? ` (oldest ${dash.nearMiss.oldestDays} days)` : ""}.`);
  line(`${dash.nearMiss.year} by month: ${dash.nearMiss.byMonth.map(m => `${m.name} ${m.count}`).join(", ")}`);

  heading("COSHH register");
  for (const a of dash.coshh.listed) line(`• ${a.reference_code ?? ""} ${a.substance} — ${a.location || "location not recorded"} · review due ${formatDate(a.review_due)} · risk after controls: ${a.risk_rating ?? "not rated"}${a.status === "duplicate" ? " · duplicate file" : ""}`);
  if (dash.coshh.notAssessed.length) line(`Not yet assessed: ${dash.coshh.notAssessed.map(a => a.substance).join(", ")}.`);

  doc.save(`Health-and-Safety-report-${meta.today}.pdf`);
}
