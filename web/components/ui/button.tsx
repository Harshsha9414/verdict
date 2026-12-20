import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[6px] text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ink/15 focus-visible:ring-offset-2 focus-visible:ring-offset-paper disabled:pointer-events-none disabled:opacity-35",
  {
    variants: {
      variant: {
        default: "bg-ink text-paper hover:bg-[#2a2a30]",
        outline: "border border-line-strong bg-panel text-ink hover:bg-[#f4f3ef]",
        ghost: "text-ink-2 hover:bg-ink/[0.045] hover:text-ink",
        link: "text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink",
        accent: "bg-accent text-paper hover:bg-[#7d4410]",
      },
      size: {
        sm: "h-7 px-2.5 text-[12px]",
        default: "h-9 px-3.5",
        lg: "h-11 px-5 text-[13.5px]",
        icon: "h-7 w-7",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
