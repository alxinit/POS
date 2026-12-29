import { invoke } from "@tauri-apps/api/core";

export interface SetupRequest {
  business: {
    commercialName: string;
    legalName: string;
    taxId: string;
    phone: string;
    email: string;
    address: string;
    postalCode: string;
    city: string;
    state: string;
    countryCode: string;
  };
  industries: Array<{ code: string; customName: string }>;
  tax: {
    countryCode: string;
    currencyCode: string;
    taxesEnabled: boolean;
    pricesIncludeTax: boolean;
    defaultTaxRateBasisPoints: number;
  };
  inventory: {
    trackingEnabled: boolean;
    defaultUnit: string;
    lowStockAlertsEnabled: boolean;
    allowNegativeStock: boolean;
    barcodeFormat: string;
  };
  receipt: {
    logoPath: string;
    logoDataUri: string | null;
    headerMessage: string;
    footerMessage: string;
    paperWidthMm: number;
    printerName: string;
    autoPrint: boolean;
  };
  administrator: {
    name: string;
    username: string;
    password: string;
    passwordConfirmation: string;
  };
}

export function readSetupStatus(): Promise<boolean> {
  return invoke<boolean>("is_setup_complete");
}

export function saveInitialSetup(request: SetupRequest): Promise<{
  administratorId: string;
  administratorUsername: string;
}> {
  return invoke("complete_initial_setup", { request });
}
