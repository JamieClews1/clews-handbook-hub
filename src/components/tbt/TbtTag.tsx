import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const tbtTag = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[14px] font-semibold leading-5 [&_svg]:size-3.5",
  {
    variants: {
      variant: {
        ok: "bg-tbt-ok-bg text-tbt-ok",
        warn: "bg-tbt-warn-bg text-tbt-warn",
        bad: "bg-tbt-bad-bg text-tbt-bad",
        info: "bg-tbt-info-bg text-tbt-info",
        neutral: "bg-tbt-panel text-tbt-mute",
        claude: "bg-tbt-claude-bg text-tbt-claude",
        dark: "bg-tbt-ink text-white",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

export type TbtTagVariant = NonNullable<VariantProps<typeof tbtTag>["variant"]>;

/** Status tag in sign colours. Always pass a word: colour is never the only signal. */
export function TbtTag({ variant, className, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof tbtTag>) {
  return <span className={cn(tbtTag({ variant }), className)} {...props} />;
}
