import { invoke } from "@tauri-apps/api/core";

export interface ProductRecord {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  description: string | null;
  categoryId: string | null;
  categoryName: string | null;
  brandId: string | null;
  brandName: string | null;
  costCents: number | null;
  priceCents: number;
  quantity: number;
  minimumQuantity: number;
  unit: string;
  taxRateId: string | null;
  taxRateBasisPoints: number;
  priceIncludesTax: boolean;
  active: boolean;
}

export interface ProductOption {
  id: string;
  name: string;
}

export interface TaxRateOption {
  id: string;
  name: string;
  rateBasisPoints: number;
  isExempt: boolean;
}

export interface ProductSettings {
  inventoryTrackingEnabled: boolean;
  allowNegativeStock: boolean;
  taxesEnabled: boolean;
  pricesIncludeTax: boolean;
  defaultTaxRateBasisPoints: number;
  currencyCode: string;
  businessName: string;
  businessTaxId: string | null;
  businessPhone: string | null;
  businessAddress: string | null;
  businessPostalCode: string | null;
  businessCity: string | null;
  businessState: string | null;
  receiptLogoDataUri: string | null;
  receiptHeaderMessage: string | null;
  receiptFooterMessage: string | null;
  receiptPaperWidthMm: 58 | 80;
  receiptPrinterName: string | null;
  receiptAutoPrint: boolean;
  taxRates: TaxRateOption[];
}

export interface ProductDraft {
  name: string;
  sku: string;
  barcode: string | null;
  description: string | null;
  categoryId: string | null;
  brandId: string | null;
  costCents: number;
  priceCents: number;
  taxRateId: string;
  priceIncludesTax: boolean;
  unit: string;
  minimumQuantity: number;
}

export async function listProducts(
  sessionToken: string,
  search = "",
  includeInactive = false,
): Promise<ProductRecord[]> {
  return invoke("list_products", { sessionToken, search, includeInactive });
}

export function listProductCategories(sessionToken: string): Promise<ProductOption[]> {
  return invoke("list_product_categories", { sessionToken });
}

export function listProductBrands(sessionToken: string): Promise<ProductOption[]> {
  return invoke("list_product_brands", { sessionToken });
}

export function getProductSettings(sessionToken: string): Promise<ProductSettings> {
  return invoke("get_product_settings", { sessionToken });
}

export function createProduct(
  sessionToken: string,
  product: ProductDraft,
  initialQuantity: number,
): Promise<ProductRecord> {
  return invoke("create_product", {
    sessionToken,
    request: { ...product, initialQuantity },
  });
}

export function updateProduct(
  sessionToken: string,
  productId: string,
  product: ProductDraft,
): Promise<ProductRecord> {
  return invoke("update_product", {
    sessionToken,
    request: { productId, ...product },
  });
}

export function deactivateProduct(sessionToken: string, productId: string): Promise<void> {
  return invoke("deactivate_product", { sessionToken, productId });
}

export function createProductCategory(
  sessionToken: string,
  name: string,
): Promise<ProductOption> {
  return invoke("create_product_category", { sessionToken, request: { name } });
}

export function createProductBrand(
  sessionToken: string,
  name: string,
): Promise<ProductOption> {
  return invoke("create_product_brand", { sessionToken, request: { name } });
}
