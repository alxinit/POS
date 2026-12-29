import { cn } from "@/lib/utils";

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "secondary" | "destructive" | "outline" | "success" | "warning" | "info" | "medina";
}

export function Badge({ className, variant = "default", ...props }: BadgeProps) {
  return (
    <div
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors",
        {
          "bg-surface-100 text-surface-700": variant === "default" || variant === "secondary",
          "bg-red-100 text-red-800": variant === "destructive",
          "border border-surface-300 bg-transparent": variant === "outline",
          "bg-green-100 text-green-800": variant === "success",
          "bg-yellow-100 text-yellow-800": variant === "warning",
          "bg-blue-100 text-blue-800": variant === "info",
          "bg-medina-100 text-medina-800": variant === "medina",
        },
        className
      )}
      {...props}
    />
  );
}