import * as React from "react";
import { FileText, Loader2, Printer, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { listSales, returnSale, reverseSale, type SaleRecord } from "@/services/sales-service";
import { useAuthStore } from "@/stores/auth-store";
import { useCurrencyStore } from "@/stores/currency-store";
import { ReceiptTicket } from "@/modules/sales/receipt-ticket";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatCurrency, formatDateTime } from "@/lib/utils";

const paymentLabels = {
  cash: "Efectivo",
  card: "Tarjeta",
  transfer: "Transferencia",
} as const;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

function paymentSummary(sale: SaleRecord): string {
  return sale.payments.map((payment) => paymentLabels[payment.method]).join(" + ");
}

function quantityUnits(quantity: number): number {
  return Math.round(quantity * 10_000);
}

function cumulativeCents(amountCents: number, cumulativeUnits: number, totalUnits: number): number {
  if (cumulativeUnits >= totalUnits) return amountCents;
  const numerator = BigInt(amountCents) * BigInt(cumulativeUnits);
  const denominator = BigInt(totalUnits);
  return Number((numerator + denominator / 2n) / denominator);
}

export function Sales() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const user = useAuthStore((state) => state.user);
  const receiptPreferences = useCurrencyStore((state) => state.receipt);
  const [sales, setSales] = React.useState<SaleRecord[]>([]);
  const [search, setSearch] = React.useState("");
  const [selectedSale, setSelectedSale] = React.useState<SaleRecord | null>(null);
  const [reversalSale, setReversalSale] = React.useState<SaleRecord | null>(null);
  const [reversalKind, setReversalKind] = React.useState<"void" | "refund">("refund");
  const [reversalReason, setReversalReason] = React.useState("");
  const [reversalKey, setReversalKey] = React.useState("");
  const [reversing, setReversing] = React.useState(false);
  const [partialReturnSale, setPartialReturnSale] = React.useState<SaleRecord | null>(null);
  const [partialReturnQuantities, setPartialReturnQuantities] = React.useState<Record<string, string>>({});
  const [partialReturnReason, setPartialReturnReason] = React.useState("");
  const [partialReturnKey, setPartialReturnKey] = React.useState("");
  const [returning, setReturning] = React.useState(false);
  const [receiptWidth, setReceiptWidth] = React.useState<58 | 80>(receiptPreferences.paperWidthMm);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!sessionToken) {
      setError("Inicia sesión para consultar las ventas.");
      setLoading(false);
      return;
    }
    let active = true;
    listSales(sessionToken)
      .then((records) => {
        if (!active) return;
        setSales(records);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        const message = errorMessage(loadError);
        setError(message);
        toast.error("No se pudo cargar el historial de ventas", { description: message });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionToken]);

  React.useEffect(() => {
    setReceiptWidth(receiptPreferences.paperWidthMm);
  }, [receiptPreferences.paperWidthMm]);

  const visibleSales = sales.filter((sale) => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return true;
    return sale.receiptNumber.toLocaleLowerCase().includes(term)
      || sale.customerName?.toLocaleLowerCase().includes(term)
      || sale.userName.toLocaleLowerCase().includes(term)
      || sale.items.some((item) => item.productName.toLocaleLowerCase().includes(term) || item.sku.toLocaleLowerCase().includes(term));
  });
  const partialRefundEstimate = React.useMemo(() => {
    if (!partialReturnSale) return 0;
    return partialReturnSale.items.reduce((total, item) => {
      const quantity = Number(partialReturnQuantities[item.id] || 0);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > item.remainingQuantity) return total;
      const totalUnits = quantityUnits(item.quantity);
      const returnedUnits = quantityUnits(item.returnedQuantity);
      const addedUnits = quantityUnits(quantity);
      return total
        + cumulativeCents(item.lineTotalCents, returnedUnits + addedUnits, totalUnits)
        - cumulativeCents(item.lineTotalCents, returnedUnits, totalUnits);
    }, 0);
  }, [partialReturnSale, partialReturnQuantities]);
  const partialReturnHasQuantity = Boolean(partialReturnSale?.items.some((item) => {
    const quantity = Number(partialReturnQuantities[item.id] || 0);
    return Number.isFinite(quantity) && quantity > 0;
  }));
  const partialReturnHasInvalidQuantity = Object.entries(partialReturnQuantities).some(([itemId, value]) => {
    const item = partialReturnSale?.items.find((saleItem) => saleItem.id === itemId);
    if (!item || !value) return false;
    const quantity = Number(value);
    return !Number.isFinite(quantity)
      || quantity < 0
      || quantity > item.remainingQuantity
      || Math.abs(quantity * 10_000 - Math.round(quantity * 10_000)) > 0.000_001;
  });

  function openReversal(sale: SaleRecord) {
    setReversalSale(sale);
    setReversalKind("refund");
    setReversalReason("");
    setReversalKey(crypto.randomUUID());
  }

  async function submitReversal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken || !reversalSale || !reversalKey || reversing) return;
    setReversing(true);
    try {
      const updatedSale = await reverseSale(sessionToken, reversalSale.id, {
        idempotencyKey: reversalKey,
        kind: reversalKind,
        reason: reversalReason.trim(),
      });
      setSales((current) => current.map((sale) => sale.id === updatedSale.id ? updatedSale : sale));
      setSelectedSale((current) => current?.id === updatedSale.id ? updatedSale : current);
      setReversalSale(null);
      setReversalKey("");
      toast.success(reversalKind === "void" ? "Venta cancelada" : "Venta devuelta", {
        description: `Folio ${updatedSale.receiptNumber}; la reversión quedó registrada.`,
      });
    } catch (reversalError: unknown) {
      const message = errorMessage(reversalError);
      toast.error("No se pudo revertir la venta", { description: message });
    } finally {
      setReversing(false);
    }
  }

  function openPartialReturn(sale: SaleRecord) {
    setPartialReturnSale(sale);
    setPartialReturnQuantities({});
    setPartialReturnReason("");
    setPartialReturnKey(crypto.randomUUID());
  }

  async function submitPartialReturn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken || !partialReturnSale || !partialReturnKey || returning) return;
    const items = partialReturnSale.items
      .map((item) => ({ saleItemId: item.id, quantity: Number(partialReturnQuantities[item.id] || 0) }))
      .filter((item) => Number.isFinite(item.quantity) && item.quantity > 0);
    if (items.length === 0 || partialReturnReason.trim().length === 0) return;
    setReturning(true);
    try {
      const updatedSale = await returnSale(sessionToken, partialReturnSale.id, {
        idempotencyKey: partialReturnKey,
        reason: partialReturnReason.trim(),
        items,
      });
      setSales((current) => current.map((sale) => sale.id === updatedSale.id ? updatedSale : sale));
      setSelectedSale((current) => current?.id === updatedSale.id ? updatedSale : current);
      setPartialReturnSale(null);
      setPartialReturnKey("");
      toast.success(updatedSale.returnStatus === "returned" ? "Venta devuelta por completo" : "Devolución parcial registrada", {
        description: `Folio ${updatedSale.receiptNumber}; reembolso ${formatCurrency(partialRefundEstimate / 100)}.`,
      });
    } catch (returnError: unknown) {
      const message = errorMessage(returnError);
      toast.error("No se pudo registrar la devolución", { description: message });
    } finally {
      setReturning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Historial de ventas</h1>
          <p className="mt-1 text-sm text-muted-foreground">Consulta operaciones registradas y vuelve a imprimir sus tickets.</p>
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar folio, cliente o producto" className="pl-9" aria-label="Buscar ventas" />
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div>}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <FileText className="h-5 w-5 text-primary" />
            Operaciones
            <Badge variant="secondary">{visibleSales.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando ventas…
            </div>
          ) : visibleSales.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              {search ? "No hay ventas que coincidan con la búsqueda." : "Todavía no hay ventas registradas."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-3 font-medium">Fecha / folio</th>
                    <th className="px-3 py-3 font-medium">Cliente</th>
                    <th className="px-3 py-3 font-medium">Cajero</th>
                    <th className="px-3 py-3 font-medium">Pago</th>
                    <th className="px-3 py-3 text-right font-medium">Total</th>
                    <th className="px-3 py-3 text-right font-medium">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visibleSales.map((sale) => (
                    <tr key={sale.id} className="transition-colors hover:bg-muted/40">
                      <td className="px-3 py-3">
                        <div>{formatDateTime(sale.createdAt)}</div>
                        <div className="font-mono text-xs text-muted-foreground">{sale.receiptNumber}</div>
                      </td>
                      <td className="px-3 py-3">{sale.customerName || "Cliente general"}</td>
                      <td className="px-3 py-3">{sale.userName}</td>
                      <td className="px-3 py-3">{paymentSummary(sale)}</td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums">
                        <div>{formatCurrency(sale.totalCents / 100)}</div>
                        {sale.status !== "completed" && (
                          <Badge variant="destructive" className="mt-1">
                            {sale.status === "voided" ? "Cancelada" : "Devuelta"}
                          </Badge>
                        )}
                        {sale.status === "completed" && sale.returnStatus === "partial" && (
                          <Badge variant="secondary" className="mt-1">Parcialmente devuelta</Badge>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" size="sm" onClick={() => setSelectedSale(sale)}>
                            <Printer className="mr-2 h-4 w-4" /> Ticket
                          </Button>
                          {user?.role === "admin" && sale.status === "completed" && (
                            <>
                              <Button variant="outline" size="sm" onClick={() => openPartialReturn(sale)}>
                                <RotateCcw className="mr-2 h-4 w-4" /> Devolver artículos
                              </Button>
                              {sale.returnStatus === "active" && (
                                <Button variant="outline" size="sm" onClick={() => openReversal(sale)}>
                                  Revertir venta
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={selectedSale !== null} onOpenChange={(open) => { if (!open) setSelectedSale(null); }}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Ticket de venta</DialogTitle>
            <DialogDescription>Folio {selectedSale?.receiptNumber}. Imprimir o guardar como PDF desde el diálogo del sistema.</DialogDescription>
          </DialogHeader>
          {selectedSale && (
            <>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Fecha</span><span>{formatDateTime(selectedSale.createdAt)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Cajero</span><span>{selectedSale.userName}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Forma de pago</span><span>{paymentSummary(selectedSale)}</span></div>
                <div className="flex justify-between font-semibold"><span>Total</span><span>{formatCurrency(selectedSale.totalCents / 100)}</span></div>
                {selectedSale.payments.filter((payment) => payment.cashReceivedCents !== null).map((payment, index) => (
                  <div key={`${payment.method}-${index}`} className="flex justify-between"><span>Cambio</span><span>{formatCurrency(payment.changeCents / 100)}</span></div>
                ))}
                {selectedSale.returns.length > 0 && (
                  <section className="space-y-2 border-t pt-3">
                    <h3 className="font-semibold">Devoluciones registradas</h3>
                    {selectedSale.returns.map((saleReturn) => (
                      <div key={saleReturn.id} className="rounded-md border p-2">
                        <div className="flex justify-between gap-2">
                          <span>{formatDateTime(saleReturn.createdAt)} · {saleReturn.userName}</span>
                          <span className="font-medium">{formatCurrency(saleReturn.amountCents / 100)}</span>
                        </div>
                        <p className="text-muted-foreground">{saleReturn.reason}</p>
                        <p className="text-xs text-muted-foreground">
                          {saleReturn.items.map((item) => (
                            `${item.productName} × ${item.quantity}`
                              + (item.discountCents > 0 ? ` · descuento ${formatCurrency(item.discountCents / 100)}` : "")
                              + (item.taxCents > 0 ? ` · IVA ${formatCurrency(item.taxCents / 100)}` : "")
                          )).join(", ")}
                        </p>
                      </div>
                    ))}
                  </section>
                )}
              </div>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="history-receipt-width" className="text-sm">Ancho del ticket</label>
                <select id="history-receipt-width" value={receiptWidth} onChange={(event) => setReceiptWidth(Number(event.target.value) as 58 | 80)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
                  <option value={58}>58 mm</option>
                  <option value={80}>80 mm</option>
                </select>
              </div>
              <ReceiptTicket sale={selectedSale} widthMm={receiptWidth} />
            </>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" /> Imprimir / Guardar PDF</Button>
            <Button onClick={() => setSelectedSale(null)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={partialReturnSale !== null}
        onOpenChange={(open) => {
          if (!open && !returning) {
            setPartialReturnSale(null);
            setPartialReturnKey("");
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <form onSubmit={submitPartialReturn} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Devolver productos</DialogTitle>
              <DialogDescription>
                Selecciona las cantidades que se devolverán de la venta {partialReturnSale?.receiptNumber}.
                Se reembolsará cada línea según el precio, descuento e IVA guardados en la venta original.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              {partialReturnSale?.items.map((item) => (
                <div key={item.id} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[1fr_8rem_8rem] sm:items-center">
                  <div>
                    <p className="font-medium">{item.productName}</p>
                    <p className="text-xs text-muted-foreground">
                      Vendidas {item.quantity} · Devueltas {item.returnedQuantity} · Disponibles {item.remainingQuantity}
                    </p>
                  </div>
                  <label className="text-xs text-muted-foreground">
                    Cantidad
                    <Input
                      type="number"
                      min="0"
                      max={item.remainingQuantity}
                      step="0.0001"
                      value={partialReturnQuantities[item.id] ?? ""}
                      onChange={(event) => setPartialReturnQuantities((current) => ({ ...current, [item.id]: event.target.value }))}
                      disabled={returning || item.remainingQuantity <= 0}
                      aria-label={`Cantidad a devolver de ${item.productName}`}
                    />
                  </label>
                  <p className="text-right text-sm font-medium tabular-nums">
                    {(() => {
                      const quantity = Number(partialReturnQuantities[item.id] || 0);
                      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > item.remainingQuantity) return formatCurrency(0);
                      const totalUnits = quantityUnits(item.quantity);
                      const returnedUnits = quantityUnits(item.returnedQuantity);
                      const addedUnits = quantityUnits(quantity);
                      const cents = cumulativeCents(item.lineTotalCents, returnedUnits + addedUnits, totalUnits)
                        - cumulativeCents(item.lineTotalCents, returnedUnits, totalUnits);
                      return formatCurrency(cents / 100);
                    })()}
                  </p>
                </div>
              ))}
            </div>
            <div className="rounded-md bg-muted/50 p-3 text-sm">
              <div className="flex justify-between font-semibold">
                <span>Reembolso estimado</span>
                <span>{formatCurrency(partialRefundEstimate / 100)}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">El backend recalcula y valida el importe antes de confirmar.</p>
            </div>
            <div className="space-y-2">
              <label htmlFor="partial-return-reason" className="text-sm font-medium">Motivo de devolución</label>
              <textarea
                id="partial-return-reason"
                value={partialReturnReason}
                onChange={(event) => setPartialReturnReason(event.target.value)}
                className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm"
                maxLength={500}
                required
                disabled={returning}
                placeholder="Describe el motivo de la devolución"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setPartialReturnSale(null); setPartialReturnKey(""); }} disabled={returning}>Volver</Button>
              <Button type="submit" variant="destructive" disabled={
                returning
                || !partialReturnHasQuantity
                || partialReturnHasInvalidQuantity
                || partialReturnReason.trim().length === 0
              }>
                {returning && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {returning ? "Procesando…" : "Confirmar devolución"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={reversalSale !== null}
        onOpenChange={(open) => {
          if (!open && !reversing) {
            setReversalSale(null);
            setReversalKey("");
          }
        }}
      >
        <DialogContent>
          <form onSubmit={submitReversal} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Cancelar o devolver venta</DialogTitle>
              <DialogDescription>
                Esta operación revierte la venta completa de {reversalSale?.receiptNumber}: reembolsa los pagos originales y reintegra las existencias cuando el control de inventario está habilitado.
                Para pagos en efectivo debe haber un turno abierto en la caja original.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <label htmlFor="sale-reversal-kind" className="text-sm font-medium">Operación</label>
              <select
                id="sale-reversal-kind"
                value={reversalKind}
                onChange={(event) => setReversalKind(event.target.value as "void" | "refund")}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                disabled={reversing}
              >
                <option value="refund">Devolver pago</option>
                <option value="void">Cancelar venta</option>
              </select>
            </div>
            <div className="space-y-2">
              <label htmlFor="sale-reversal-reason" className="text-sm font-medium">Motivo</label>
              <textarea
                id="sale-reversal-reason"
                value={reversalReason}
                onChange={(event) => setReversalReason(event.target.value)}
                className="min-h-24 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm"
                maxLength={500}
                required
                disabled={reversing}
                placeholder="Describe el motivo de la operación"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setReversalSale(null); setReversalKey(""); }} disabled={reversing}>Volver</Button>
              <Button type="submit" variant="destructive" disabled={reversing || reversalReason.trim().length === 0}>
                {reversing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {reversing ? "Procesando…" : reversalKind === "void" ? "Cancelar venta" : "Confirmar devolución"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
