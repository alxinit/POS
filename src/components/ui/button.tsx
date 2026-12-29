import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "destructive" | "outline" | "secondary" | "ghost" | "link";
  size?: "default" | "sm" | "lg" | "icon";
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "default", asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(
          "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-medina-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
          {
            "bg-medina-600 text-white hover:bg-medina-700 active:bg-medina-800 shadow-soft":
              variant === "default",
            "bg-red-600 text-white hover:bg-red-700 active:bg-red-800 shadow-soft":
              variant === "destructive",
            "border border-surface-300 bg-transparent hover:bg-surface-100 active:bg-surface-200":
              variant === "outline",
            "bg-surface-100 text-surface-700 hover:bg-surface-200 active:bg-surface-300":
              variant === "secondary",
            "bg-transparent hover:bg-surface-100 active:bg-surface-200":
              variant === "ghost",
            "text-medina-600 underline-offset-4 hover:underline":
              variant === "link",
            "h-10 px-4 py-2.5": size === "default",
            "h-9 rounded-xl px-3 text-xs": size === "sm",
            "h-11 rounded-xl px-8 text-base": size === "lg",
            "h-10 w-10": size === "icon",
          },
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button };