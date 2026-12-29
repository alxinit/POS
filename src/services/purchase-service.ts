import { invoke } from "@tauri-apps/api/core";

export interface PurchaseItemRequest {
  productId: string;
  quantity: number;
  unitCostCents: number;
}

export interface PurchaseRequest {
  idempotencyKey: string;
  supplierId: string | null;
  notes: string | null;
  items: PurchaseItemRequest[];
}

export interface PurchaseRecord {
  id: string;
  supplierId: string | null;
  supplierName: string | null;
  userName: string;
  status: string;
  subtotalCents: number;
  totalCents: number;
  notes: string | null;
  createdAt: string;
  itemCount: number;
}

export interface PurchaseItemRecord {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitCostCents: number;
  lineTotalCents: number;
}

export interface PurchaseDetails {
  purchase: PurchaseRecord;
  items: PurchaseItemRecord[];
}

export function listPurchases(sessionToken: string, search = ""): Promise<PurchaseRecord[]> {
  return invoke("list_purchases", { sessionToken, search });
}

export function getPurchase(sessionToken: string, purchaseId: string): Promise<PurchaseDetails> {
  return invoke("get_purchase", { sessionToken, purchaseId });
}

export function receivePurchase(
  sessionToken: string,
  request: PurchaseRequest,
): Promise<PurchaseDetails> {
  return invoke("receive_purchase", { sessionToken, request });
}
