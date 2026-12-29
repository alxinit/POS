"use client";

import * as React from "react";
import { NavLink } from "react-router-dom";
import { cn } from "@/lib/utils";

interface SidebarLinkProps {
  href: string;
  icon: React.ElementType;
  label: string;
  collapsed: boolean;
  isActive: boolean;
}

export function SidebarLink({ href, icon: Icon, label, collapsed, isActive }: SidebarLinkProps) {
  return (
    <NavLink
      to={href}
      className={({ isActive: active }) =>
        cn(
          "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200",
          active
            ? "bg-medina-50 text-medina-700 shadow-sm"
            : "text-surface-600 hover:bg-surface-100 hover:text-surface-900",
          collapsed && "justify-center px-2"
        )
      }
      title={collapsed ? label : undefined}
      aria-label={label}
    >
      <Icon className={cn("h-5 w-5 flex-shrink-0", collapsed && "mx-auto")} aria-hidden="true" />
      {!collapsed && <span>{label}</span>}
      {isActive && !collapsed && (
        <span className="absolute right-2 h-6 w-0.5 bg-medina-500 rounded-full" />
      )}
    </NavLink>
  );
}