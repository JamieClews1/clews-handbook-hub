import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AUDIENCE_LABELS } from "@/lib/toolbox-talk-list";
import { BANK_AUDIENCES } from "@/lib/toolbox-talk-bank";

/** Same reading style as a live talk's own page. */
export const TALK_PROSE = `rich-content text-muted-foreground prose prose-sm max-w-none
  prose-headings:text-foreground prose-headings:font-semibold prose-headings:mt-4 prose-headings:mb-2
  prose-h3:text-base prose-h2:text-lg prose-h1:text-xl
  prose-p:text-sm prose-p:leading-relaxed prose-p:my-1.5 prose-p:text-muted-foreground
  prose-li:text-sm prose-li:text-muted-foreground prose-li:my-0.5
  prose-ul:my-2 prose-ol:my-2 prose-strong:text-foreground`;

export const AudienceChips = ({ types }: { types: string[] }) => (
  <>
    {types.map((t) => (
      <Badge key={t} variant="outline" className="font-normal">{AUDIENCE_LABELS[t] ?? t}</Badge>
    ))}
  </>
);

/** Toggle buttons for the four audience groups, with an optional head count on each. */
export const AudiencePicker = ({ value, onChange, counts }: {
  value: string[]; onChange: (next: string[]) => void; counts?: Record<string, number>;
}) => (
  <div className="flex flex-wrap gap-2" role="group" aria-label="Audience">
    {BANK_AUDIENCES.map((t) => {
      const on = value.includes(t);
      return (
        <Button
          key={t} type="button" size="sm" variant={on ? "default" : "outline"} aria-pressed={on}
          onClick={() => onChange(on ? value.filter((v) => v !== t) : [...value, t])}
        >
          {AUDIENCE_LABELS[t]}{counts ? <span className="ml-1.5 tabular-nums opacity-80">({counts[t] ?? 0})</span> : null}
        </Button>
      );
    })}
  </div>
);
