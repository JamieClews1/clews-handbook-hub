import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const tbtButton = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-[15px] font-semibold leading-none transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-tbt-primary text-white hover:bg-tbt-primary/90",
        secondary: "border border-tbt-line bg-tbt-surface text-tbt-ink hover:bg-tbt-panel",
        hivis: "bg-tbt-hivis text-tbt-ink hover:bg-tbt-hivis/85",
        claude: "bg-tbt-claude text-white hover:bg-tbt-claude/90",
        ghost: "text-tbt-ink hover:bg-tbt-panel",
      },
    },
    defaultVariants: { variant: "primary" },
  },
);

export interface TbtButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof tbtButton> {
  asChild?: boolean;
}

/** Toolbox Talks button. Every variant keeps a 44px tap target. */
export const TbtButton = React.forwardRef<HTMLButtonElement, TbtButtonProps>(
  ({ className, variant, asChild, type, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp ref={ref} type={asChild ? undefined : type ?? "button"} className={cn(tbtButton({ variant }), className)} {...props} />;
  },
);
TbtButton.displayName = "TbtButton";
