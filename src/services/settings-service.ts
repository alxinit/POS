import { invoke } from "@tauri-apps/api/core";

export interface BusinessSettings {
  commercialName: string;
  legalName: string | null;
  taxId: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  state: string | null;
  countryCode: string;
}

export interface TaxSettings {
  countryCode: string;
  currencyCode: string;
  taxesEnabled: boolean;
  pricesIncludeTax: boolean;
  defaultTaxRateBasisPoints: number;
}

export interface InventorySettings {
  trackingEnabled: boolean;
  defaultUnit: string;
  lowStockAlertsEnabled: boolean;
  allowNegativeStock: boolean;
  barcodeFormat: string;
}

export interface ReceiptSettings {
  logoPath: string | null;
  logoDataUri: string | null;
  headerMessage: string | null;
  footerMessage: string | null;
  paperWidthMm: 58 | 80;
  printerName: string | null;
  autoPrint: boolean;
}

export interface SettingsRecord {
  business: BusinessSettings;
  tax: TaxSettings;
  inventory: InventorySettings;
  receipt: ReceiptSettings;
}

export function getBusinessSettings(sessionToken: string): Promise<SettingsRecord> {
  return invoke("get_business_settings", { sessionToken });
}

export function updateBusinessSettings(
  sessionToken: string,
  request: SettingsRecord,
): Promise<SettingsRecord> {
  return invoke("update_business_settings", { sessionToken, request });
}
