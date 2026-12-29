import { invoke } from "@tauri-apps/api/core";

export interface DailySalesTotal {
  day: string;
  totalCents: number;
  transactions: number;
}

export interface PaymentMethodTotal {
  method: string;
  amountCents: number;
  transactions: number;
}

export interface ReportTopProduct {
  productId: string;
  name: string;
  sku: string;
  quantitySold: number;
  revenueCents: number;
}

export interface SalesReport {
  rangeDays: number;
  salesTotalCents: number;
  transactions: number;
  unitsSold: number;
  discountsCents: number;
  taxesCents: number;
  estimatedProfitCents: number | null;
  salesWithoutCostSnapshot: number;
  dailySales: DailySalesTotal[];
  paymentMethods: PaymentMethodTotal[];
  topProducts: ReportTopProduct[];
}

export function getSalesReport(sessionToken: string, rangeDays: number): Promise<SalesReport> {
  return invoke("get_sales_report", { sessionToken, rangeDays });
}
