import { Sparkles } from "lucide-react";
import { TbtButton } from "@/components/tbt/TbtButton";
import { TbtCard, TbtCardTitle } from "@/components/tbt/TbtCard";
import { TbtDataTable } from "@/components/tbt/TbtDataTable";
import { TbtTag, type TbtTagVariant } from "@/components/tbt/TbtTag";

const TAGS: { variant: TbtTagVariant; label: string }[] = [
  { variant: "ok", label: "Published" },
  { variant: "warn", label: "Awaiting approval" },
  { variant: "bad", label: "High priority" },
  { variant: "info", label: "Drafting" },
  { variant: "neutral", label: "Retired" },
  { variant: "claude", label: "Written with Claude" },
  { variant: "dark", label: "Mandatory" },
];

const ROWS = TAGS.slice(0, 3).map(t => ({ ...t, use: t.variant === "ok" ? "Published, Ready, Signed" : t.variant === "warn" ? "Draft, Awaiting approval, needs review" : "High priority, mandatory gaps" }));

/** The module's building blocks on one card, so the look can be checked against the design while pages are built. */
export function TbtComponentSamples() {
  return (
    <TbtCard className="space-y-5 p-5 sm:p-6">
      <TbtCardTitle>Buttons, tags and tables</TbtCardTitle>
      <div className="flex flex-wrap gap-3">
        <TbtButton>Primary</TbtButton>
        <TbtButton variant="secondary">Secondary</TbtButton>
        <TbtButton variant="hivis">Run this week's talk</TbtButton>
        <TbtButton variant="claude"><Sparkles />Write with Claude</TbtButton>
        <TbtButton variant="ghost">Ghost</TbtButton>
      </div>
      <div className="flex flex-wrap gap-2">
        {TAGS.map(t => <TbtTag key={t.variant} variant={t.variant}>{t.label}</TbtTag>)}
      </div>
      <TbtDataTable
        caption="Status tag examples"
        rows={ROWS}
        rowKey={r => r.variant}
        columns={[
          { key: "tag", header: "Tag", cell: r => <TbtTag variant={r.variant}>{r.label}</TbtTag> },
          { key: "use", header: "Used for", cell: r => r.use },
        ]}
      />
    </TbtCard>
  );
}
