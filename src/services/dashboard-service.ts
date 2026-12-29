import { invoke } from "@tauri-apps/api/core";

export interface DashboardLowStockProduct {
  productId: string;
  name: string;
  sku: string;
  quantity: number;
  minimumQuantity: number;
  unit: string;
}

export interface DashboardRecentSale {
  id: string;
  receiptNumber: string;
  customerName: string | null;
  totalCents: number;
  createdAt: string;
  itemCount: number;
}

export interface DashboardDailySales {
  day: string;
  totalCents: number;
}

export interface DashboardTopProduct {
  productId: string;
  name: string;
  quantitySold: number;
}

export interface DashboardSummary {
  salesTodayCents: number;
  salesYesterdayCents: number;
  transactionsToday: number;
  itemsSoldToday: number;
  activeProducts: number;
  activeCustomers: number;
  lowStockCount: number;
  lowStockProducts: DashboardLowStockProduct[];
  recentSales: DashboardRecentSale[];
  salesByDay: DashboardDailySales[];
  topProducts: DashboardTopProduct[];
  openCashSessions: number;
  expectedCashCents: number;
}

export function getDashboardSummary(sessionToken: string): Promise<DashboardSummary> {
  return invoke("get_dashboard_summary", { sessionToken });
}
