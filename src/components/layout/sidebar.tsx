"use client";

import * as React from "react";
import { useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Box,
  Users,
  Truck,
  Receipt,
  ShoppingBag,
  Calculator,
  BarChart3,
  UserCog,
  Settings,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SidebarLink } from "./sidebar-link";
import { useAuthStore } from "@/stores/auth-store";

const navigation = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "Punto de Venta", href: "/pos", icon: ShoppingCart },
  { name: "Productos", href: "/products", icon: Package },
  { name: "Inventario", href: "/inventory", icon: Box },
  { name: "Clientes", href: "/customers", icon: Users },
  { name: "Proveedores", href: "/suppliers", icon: Truck },
  { name: "Ventas", href: "/sales", icon: Receipt },
  { name: "Compras", href: "/purchases", icon: ShoppingBag },
  { name: "Caja Registradora", href: "/cash-register", icon: Calculator },
  { name: "Reportes", href: "/reports", icon: BarChart3 },
  { name: "Usuarios", href: "/users", icon: UserCog },
  { name: "Configuración", href: "/settings", icon: Settings },
] as const;

export function Sidebar() {
  const [collapsed, setCollapsed] = React.useState(false);
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const visibleNavigation = user?.role === "admin"
    ? navigation
    : navigation.filter((item) => item.href === "/pos" || item.href === "/cash-register" || item.href === "/sales");

  return (
    <aside
      className={cn(
        "fixed left-0 top-0 z-40 h-screen border-r border-surface-200 bg-white transition-all duration-300 flex flex-col",
        collapsed ? "w-16" : "w-64"
      )}
    >
      <div className="flex h-16 items-center justify-between px-4 border-b border-surface-200">
        {!collapsed && (
          <h1 className="text-xl font-bold text-medina-700 tracking-tight">MEDINA POS</h1>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-surface-500 hover:bg-surface-100 hover:text-surface-700 transition-colors"
          aria-label={collapsed ? "Expandir menú" : "Colapsar menú"}
        >
          {collapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 scrollbar-thin" aria-label="Navegación principal">
        <ul className="space-y-1" role="list">
          {visibleNavigation.map((item) => (
            <li key={item.name}>
              <SidebarLink
                href={item.href}
                icon={item.icon}
                label={item.name}
                collapsed={collapsed}
                isActive={location.pathname === item.href}
              />
            </li>
          ))}
        </ul>
      </nav>

      <div className="p-3 border-t border-surface-200">
        {!collapsed && (
          <div className="rounded-xl bg-medina-50 p-3 text-xs text-medina-700">
            <p className="font-medium">MEDINA POS v0.1.0</p>
            <p className="mt-1 opacity-70">Sistema profesional de punto de venta</p>
          </div>
        )}
      </div>
    </aside>
  );
}