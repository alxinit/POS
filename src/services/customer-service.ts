import { invoke } from "@tauri-apps/api/core";
import type { SaleRecord } from "@/services/sales-service";

export interface CustomerRequest {
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  taxId: string | null;
  notes: string | null;
}

export interface CustomerRecord extends CustomerRequest {
  id: string;
  active: boolean;
  createdAt: string;
  purchaseCount: number;
  lifetimeSpentCents: number;
}

export interface CustomerOption {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
}

export function listCustomers(
  sessionToken: string,
  search = "",
  includeInactive = false,
): Promise<CustomerRecord[]> {
  return invoke("list_customers", { sessionToken, search, includeInactive });
}

export function searchPosCustomers(
  sessionToken: string,
  search: string,
): Promise<CustomerOption[]> {
  return invoke("search_pos_customers", { sessionToken, search });
}

export function createCustomer(
  sessionToken: string,
  request: CustomerRequest,
): Promise<CustomerRecord> {
  return invoke("create_customer", { sessionToken, request });
}

export function updateCustomer(
  sessionToken: string,
  customerId: string,
  request: CustomerRequest,
): Promise<CustomerRecord> {
  return invoke("update_customer", { sessionToken, customerId, request });
}

export function deactivateCustomer(sessionToken: string, customerId: string): Promise<void> {
  return invoke("deactivate_customer", { sessionToken, customerId });
}

export function listCustomerSales(sessionToken: string, customerId: string): Promise<SaleRecord[]> {
  return invoke("list_customer_sales", { sessionToken, customerId });
}
