import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium apple-press disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas cursor-pointer select-none",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-ink hover:opacity-92 shadow-[0_1px_2px_rgba(0,122,255,0.22)]",
        secondary:
          "bg-surface-subtle text-ink border border-border hover:bg-surface-hover",
        outline:
          "bg-surface/90 text-ink border border-border hover:bg-surface-subtle shadow-[0_1px_2px_rgba(0,0,0,0.04)]",
        ghost: "text-ink-secondary hover:bg-surface-subtle/80 hover:text-ink",
        destructive: "bg-system-red text-white hover:opacity-92",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 px-3.5 text-xs",
        icon: "h-10 w-10",
        "icon-sm": "h-8 w-8 rounded-lg",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
