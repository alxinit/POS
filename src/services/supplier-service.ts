import { invoke } from "@tauri-apps/api/core";

export interface SupplierRequest {
  name: string;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  address: string | null;
  notes: string | null;
}

export interface SupplierRecord extends SupplierRequest {
  id: string;
  active: boolean;
  createdAt: string;
  purchaseCount: number;
  totalPurchaseCents: number;
}

export function listSuppliers(
  sessionToken: string,
  search = "",
  includeInactive = false,
): Promise<SupplierRecord[]> {
  return invoke("list_suppliers", { sessionToken, search, includeInactive });
}

export function createSupplier(
  sessionToken: string,
  request: SupplierRequest,
): Promise<SupplierRecord> {
  return invoke("create_supplier", { sessionToken, request });
}

export function updateSupplier(
  sessionToken: string,
  supplierId: string,
  request: SupplierRequest,
): Promise<SupplierRecord> {
  return invoke("update_supplier", { sessionToken, supplierId, request });
}

export function deactivateSupplier(sessionToken: string, supplierId: string): Promise<void> {
  return invoke("deactivate_supplier", { sessionToken, supplierId });
}
