import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2.5 whitespace-nowrap rounded-full px-[22px] py-[13px] text-[14px] font-medium leading-none transition-colors disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        default:
          "bg-ink text-paper hover:bg-accent disabled:bg-line-2 disabled:text-ink-2 disabled:hover:bg-line-2",
        ghost:
          "border border-line-2 bg-transparent px-[18px] py-3 text-ink hover:border-ink disabled:pointer-events-none disabled:border-line disabled:text-mute",
      },
      size: {
        default: "",
        sm: "px-4 py-2.5 text-[13px]",
        lg: "",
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
