import { invoke } from "@tauri-apps/api/core";

export type InventoryMovementType = "adjustment_in" | "adjustment_out";

export interface InventoryMovementRecord {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  movementType: string;
  quantity: number;
  unitCostCents: number | null;
  notes: string | null;
  userName: string | null;
  createdAt: string;
}

export interface InventoryAdjustmentRequest {
  idempotencyKey: string;
  productId: string;
  movementType: InventoryMovementType;
  quantity: number;
  notes: string | null;
}

export interface InventoryAdjustmentResult {
  movement: InventoryMovementRecord;
  quantityOnHand: number;
}

export function listInventoryMovements(
  sessionToken: string,
  search = "",
): Promise<InventoryMovementRecord[]> {
  return invoke("list_inventory_movements", { sessionToken, search });
}

export function adjustInventory(
  sessionToken: string,
  request: InventoryAdjustmentRequest,
): Promise<InventoryAdjustmentResult> {
  return invoke("adjust_inventory", { sessionToken, request });
}
