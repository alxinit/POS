import type { SaleRecord } from "@/services/sales-service";
import { Fragment } from "react";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import { useCurrencyStore } from "@/stores/currency-store";

interface ReceiptTicketProps {
  sale: SaleRecord;
  widthMm: 58 | 80;
}

const paymentLabels = {
  cash: "Efectivo",
  card: "Tarjeta",
  transfer: "Transferencia",
} as const;

function taxSummaryLabel(sale: SaleRecord): string {
  const taxableItems = sale.items.filter((item) => item.taxCents > 0);
  if (taxableItems.some((item) => item.priceIncludesTax === null)) {
    return "IVA (desglose histórico parcial)";
  }
  const treatments = new Set(taxableItems.map((item) => item.priceIncludesTax));
  if (treatments.size > 1) return "IVA incluido / desglosado";
  if (treatments.has(true)) return "IVA incluido";
  if (treatments.has(false)) return "IVA desglosado";
  return "Impuestos";
}

export function ReceiptTicket({ sale, widthMm }: ReceiptTicketProps) {
  const businessName = useCurrencyStore((state) => state.businessName);
  const business = useCurrencyStore((state) => state.business);
  const receipt = useCurrencyStore((state) => state.receipt);
  const address = [
    business.address,
    [business.city, business.state].filter(Boolean).join(", "),
    business.postalCode ? `C.P. ${business.postalCode}` : null,
  ].filter(Boolean);

  return (
    <article
      className="ticket-print-area mx-auto hidden bg-white p-3 font-mono text-[11px] leading-relaxed text-black print:block"
      style={{ width: `${widthMm}mm` }}
    >
      <header className="text-center">
        {receipt.logoDataUri && (
          <img
            src={receipt.logoDataUri}
            alt=""
            className="mx-auto mb-2 block object-contain"
            style={{ maxWidth: widthMm === 58 ? "35mm" : "55mm", maxHeight: "18mm" }}
          />
        )}
        <p className="text-base font-bold tracking-wide">{businessName}</p>
        {business.taxId && <p>ID fiscal: {business.taxId}</p>}
        {address.map((line) => <p key={line}>{line}</p>)}
        {business.phone && <p>Tel: {business.phone}</p>}
        {receipt.headerMessage && <p>{receipt.headerMessage}</p>}
        <p>
          {sale.status === "voided"
            ? "VENTA CANCELADA"
            : sale.status === "refunded"
              ? "VENTA DEVUELTA"
              : sale.returnStatus === "partial"
                ? "VENTA PARCIALMENTE DEVUELTA"
                : "Comprobante de venta"}
        </p>
        <p className="mt-2 font-bold">{sale.receiptNumber}</p>
        <p>{formatDateTime(sale.createdAt)}</p>
        <p>Cajero: {sale.userName}</p>
        {sale.customerName && <p>Cliente: {sale.customerName}</p>}
      </header>
      <div className="my-2 border-t border-dashed border-black" />
      <div className="space-y-2">
        {sale.items.map((item) => (
          <section key={item.id}>
            <p className="font-semibold">{item.productName}</p>
            <div className="flex justify-between gap-2">
              <span>{item.quantity} × {formatCurrency(item.unitPriceCents / 100)}</span>
              <span>{formatCurrency(item.lineTotalCents / 100)}</span>
            </div>
            {item.returnedQuantity > 0 && (
              <p className="text-[10px]">
                Devueltas: {item.returnedQuantity} · Restantes: {item.remainingQuantity}
              </p>
            )}
            {item.discountCents > 0 && (
              <div className="flex justify-between">
                <span>Descuento</span>
                <span>−{formatCurrency(item.discountCents / 100)}</span>
              </div>
            )}
            {item.taxCents > 0 && (
              <p className="text-[10px]">
                {item.priceIncludesTax === null
                  ? "IVA (desglose histórico no disponible)"
                  : item.priceIncludesTax
                    ? "IVA incluido"
                    : "IVA desglosado"}
              </p>
            )}
          </section>
        ))}
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      {sale.returns.length > 0 && (
        <>
          <section className="space-y-2">
            <p className="font-bold">Devoluciones</p>
            {sale.returns.map((saleReturn) => (
              <div key={saleReturn.id}>
                <p>{formatDateTime(saleReturn.createdAt)} · {saleReturn.userName}</p>
                <p>{saleReturn.reason}</p>
                {saleReturn.items.map((item) => (
                  <div key={`${saleReturn.id}-${item.saleItemId}`}>
                    <div className="flex justify-between gap-2">
                      <span>{item.productName} × {item.quantity}</span>
                      <span>{formatCurrency(item.amountCents / 100)}</span>
                    </div>
                    {item.discountCents > 0 && (
                      <div className="flex justify-between">
                        <span>Descuento devuelto</span>
                        <span>{formatCurrency(item.discountCents / 100)}</span>
                      </div>
                    )}
                    {item.taxCents > 0 && (
                      <div className="flex justify-between">
                        <span>IVA devuelto</span>
                        <span>{formatCurrency(item.taxCents / 100)}</span>
                      </div>
                    )}
                  </div>
                ))}
                <div className="flex justify-between font-bold">
                  <span>Reembolso ({saleReturn.payments.map((payment) => paymentLabels[payment.method]).join(" + ")})</span>
                  <span>{formatCurrency(saleReturn.amountCents / 100)}</span>
                </div>
              </div>
            ))}
          </section>
          <div className="my-2 border-t border-dashed border-black" />
        </>
      )}
      <div className="space-y-1">
        <div className="flex justify-between"><span>Subtotal</span><span>{formatCurrency(sale.subtotalCents / 100)}</span></div>
        <div className="flex justify-between"><span>Descuento</span><span>−{formatCurrency(sale.discountCents / 100)}</span></div>
        <div className="flex justify-between"><span>{taxSummaryLabel(sale)}</span><span>{formatCurrency(sale.taxCents / 100)}</span></div>
        <div className="flex justify-between pt-1 text-sm font-bold"><span>TOTAL</span><span>{formatCurrency(sale.totalCents / 100)}</span></div>
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      <div className="space-y-1">
        {sale.payments.map((payment) => (
          <Fragment key={payment.method}>
            <div className="flex justify-between">
              <span>Pago ({paymentLabels[payment.method]})</span>
              <span>{formatCurrency(payment.amountCents / 100)}</span>
            </div>
            {payment.cashReceivedCents !== null && (
              <>
                <div className="flex justify-between"><span>Efectivo recibido</span><span>{formatCurrency(payment.cashReceivedCents / 100)}</span></div>
                <div className="flex justify-between font-bold"><span>Cambio</span><span>{formatCurrency(payment.changeCents / 100)}</span></div>
              </>
            )}
          </Fragment>
        ))}
      </div>
      <footer className="mt-4 text-center">
        {receipt.footerMessage && <p>{receipt.footerMessage}</p>}
        <p>{sale.receiptNumber}</p>
      </footer>
    </article>
  );
}
