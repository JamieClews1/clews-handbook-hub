import * as React from "react";
import { cn } from "@/lib/utils";

/** Toolbox Talks card: 10px radius, 1px line border. */
export const TbtCard = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("rounded-[10px] border border-tbt-line bg-tbt-surface text-tbt-ink", className)} {...props} />
));
TbtCard.displayName = "TbtCard";

export function TbtCardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("font-tbt-heading text-[22px] font-bold leading-7 text-tbt-ink", className)} {...props} />;
}
