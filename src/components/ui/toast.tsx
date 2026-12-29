"use client";

import { Toaster as Sonner } from "sonner";
import { cn } from "@/lib/utils";

type ToasterProps = React.ComponentPropsWithoutRef<typeof Sonner>;

export function Toaster({ className, ...props }: ToasterProps) {
  return (
    <Sonner
      className={cn("group", className)}
      toastOptions={{
        classNames: {
          toast: "group toast group-[.toast]:bg-white group-[.toast]:border group-[.toast]:border-surface-200 group-[.toast]:shadow-elevated group-[.toast]:rounded-2xl group-[.toast]:p-4",
          description: "group-[.toast]:text-surface-500 group-[.toast]:text-sm",
          actionButton: "group-[.toast]:bg-medina-600 group-[.toast]:text-white group-[.toast]:hover:bg-medina-700",
          cancelButton: "group-[.toast]:bg-surface-100 group-[.toast]:text-surface-700 group-[.toast]:hover:bg-surface-200",
        },
      }}
      {...props}
    />
  );
}