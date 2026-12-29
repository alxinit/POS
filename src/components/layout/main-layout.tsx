"use client";

import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { toast } from "sonner";
import { Sidebar } from "./sidebar";
import { Header } from "./header";
import { Toaster } from "@/components/ui/toast";
import { getProductSettings } from "@/services/product-service";
import { useAuthStore } from "@/stores/auth-store";
import { useCurrencyStore } from "@/stores/currency-store";

export function MainLayout() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const currencyCode = useCurrencyStore((state) => state.currencyCode);
  const setCurrencyCode = useCurrencyStore((state) => state.setCurrencyCode);
  const setBusinessPresentation = useCurrencyStore((state) => state.setBusinessPresentation);

  useEffect(() => {
    if (!sessionToken) return;
    let active = true;
    getProductSettings(sessionToken)
      .then((settings) => {
        if (!active) return;
        setCurrencyCode(settings.currencyCode);
        setBusinessPresentation(
          settings.businessName,
          {
            taxId: settings.businessTaxId,
            phone: settings.businessPhone,
            address: settings.businessAddress,
            postalCode: settings.businessPostalCode,
            city: settings.businessCity,
            state: settings.businessState,
          },
          {
            logoDataUri: settings.receiptLogoDataUri,
            headerMessage: settings.receiptHeaderMessage,
            footerMessage: settings.receiptFooterMessage,
            paperWidthMm: settings.receiptPaperWidthMm,
            autoPrint: settings.receiptAutoPrint,
          },
        );
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : typeof error === "string" ? error : String(error);
        toast.error("No se pudo cargar la moneda del negocio", { description: message });
      });
    return () => {
      active = false;
    };
  }, [sessionToken, setCurrencyCode, setBusinessPresentation]);

  return (
    <div className="min-h-screen bg-surface-50" data-currency={currencyCode}>
      <Sidebar />
      <div className="transition-all duration-300 ml-64">
        <Header />
        <main className="p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
      <Toaster position="top-right" richColors />
    </div>
  );
}