import { create } from "zustand";

export interface ReceiptPresentation {
  logoDataUri: string | null;
  headerMessage: string | null;
  footerMessage: string | null;
  paperWidthMm: 58 | 80;
  autoPrint: boolean;
}

export interface BusinessPresentation {
  taxId: string | null;
  phone: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  state: string | null;
}

interface CurrencyState {
  currencyCode: string;
  businessName: string;
  business: BusinessPresentation;
  receipt: ReceiptPresentation;
  setCurrencyCode: (currencyCode: string) => void;
  setBusinessPresentation: (
    businessName: string,
    business: BusinessPresentation,
    receipt: ReceiptPresentation,
  ) => void;
}

export const useCurrencyStore = create<CurrencyState>((set) => ({
  currencyCode: "MXN",
  businessName: "MEDINA POS",
  business: {
    taxId: null,
    phone: null,
    address: null,
    postalCode: null,
    city: null,
    state: null,
  },
  receipt: {
    logoDataUri: null,
    headerMessage: null,
    footerMessage: "Gracias por su compra",
    paperWidthMm: 80,
    autoPrint: false,
  },
  setCurrencyCode: (currencyCode) => set({ currencyCode }),
  setBusinessPresentation: (businessName, business, receipt) => set({ businessName, business, receipt }),
}));
