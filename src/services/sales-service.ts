import { invoke } from "@tauri-apps/api/core";

export type PaymentMethod = "cash" | "card" | "transfer";

export interface SaleLineRequest {
  productId: string;
  quantity: number;
  discountCents: number;
}

export interface PaymentRequest {
  method: PaymentMethod;
  amountCents: number;
  cashReceivedCents: number | null;
  reference: string | null;
}

export interface CreateSaleRequest {
  idempotencyKey: string;
  items: SaleLineRequest[];
  saleDiscountCents: number;
  payments: PaymentRequest[];
  customerId: string | null;
  customerName: string | null;
}

export interface ReverseSaleRequest {
  idempotencyKey: string;
  kind: "void" | "refund";
  reason: string;
}

export interface ReturnSaleLineRequest {
  saleItemId: string;
  quantity: number;
}

export interface ReturnSaleRequest {
  idempotencyKey: string;
  reason: string;
  items: ReturnSaleLineRequest[];
}

export interface SaleItemRecord {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPriceCents: number;
  discountCents: number;
  taxCents: number;
  lineTotalCents: number;
  priceIncludesTax: boolean | null;
  returnedQuantity: number;
  remainingQuantity: number;
}

export interface SaleReturnItemRecord {
  saleItemId: string;
  productName: string;
  sku: string;
  quantity: number;
  amountCents: number;
  discountCents: number;
  taxCents: number;
}

export interface SaleReturnPaymentRecord {
  method: PaymentMethod;
  amountCents: number;
}

export interface SaleReturnRecord {
  id: string;
  kind: "partial" | "void" | "refund";
  userName: string;
  reason: string;
  amountCents: number;
  discountCents: number;
  taxCents: number;
  createdAt: string;
  items: SaleReturnItemRecord[];
  payments: SaleReturnPaymentRecord[];
}

export interface PaymentRecord {
  method: PaymentMethod;
  amountCents: number;
  cashReceivedCents: number | null;
  changeCents: number;
  reference: string | null;
}

export interface SaleRecord {
  id: string;
  receiptNumber: string;
  userId: string;
  userName: string;
  customerId: string | null;
  customerName: string | null;
  cashSessionId: string | null;
  status: "completed" | "voided" | "refunded";
  returnStatus: "active" | "partial" | "returned" | "voided";
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  createdAt: string;
  items: SaleItemRecord[];
  payments: PaymentRecord[];
  returns: SaleReturnRecord[];
}

export function createSale(
  sessionToken: string,
  request: CreateSaleRequest,
): Promise<SaleRecord> {
  return invoke("create_sale", { sessionToken, request });
}

export function listSales(sessionToken: string): Promise<SaleRecord[]> {
  return invoke("list_sales", { sessionToken });
}

export function getSale(sessionToken: string, saleId: string): Promise<SaleRecord> {
  return invoke("get_sale", { sessionToken, saleId });
}

export function reverseSale(
  sessionToken: string,
  saleId: string,
  request: ReverseSaleRequest,
): Promise<SaleRecord> {
  return invoke("reverse_sale", { sessionToken, saleId, request });
}

export function returnSale(
  sessionToken: string,
  saleId: string,
  request: ReturnSaleRequest,
): Promise<SaleRecord> {
  return invoke("return_sale", { sessionToken, saleId, request });
}
