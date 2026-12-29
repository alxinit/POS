import * as React from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  Barcode,
  Banknote,
  Check,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { usePOSStore } from "@/stores/pos-store";
import { useAuthStore } from "@/stores/auth-store";
import { useCurrencyStore } from "@/stores/currency-store";
import { listProducts, getProductSettings, type ProductRecord, type ProductSettings } from "@/services/product-service";
import { createSale, type PaymentMethod, type PaymentRequest, type SaleRecord } from "@/services/sales-service";
import { getCurrentCashSession } from "@/services/cash-service";
import { searchPosCustomers, type CustomerOption } from "@/services/customer-service";
import { ReceiptTicket } from "@/modules/sales/receipt-ticket";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency, formatDateTime } from "@/lib/utils";

const paymentOptions: { id: PaymentMethod; label: string; icon: typeof Banknote }[] = [
  { id: "cash", label: "Efectivo", icon: Banknote },
  { id: "card", label: "Tarjeta", icon: CreditCard },
  { id: "transfer", label: "Transferencia", icon: Smartphone },
];

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

function parseCents(value: string): number | null {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value)) return null;
  const cents = Math.round(Number(value.replace(",", ".")) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function receiptMethod(method: PaymentMethod): string {
  return paymentOptions.find((option) => option.id === method)?.label ?? method;
}

export function POS() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const user = useAuthStore((state) => state.user);
  const receiptPreferences = useCurrencyStore((state) => state.receipt);
  const {
    cart,
    saleDiscountCents,
    checkoutKey,
    addToCart,
    removeFromCart,
    updateQuantity,
    updateDiscount,
    setSaleDiscount,
    clearCart,
    clearDiscounts,
    completeSale,
    setProcessing,
    getSubtotal,
    getDiscount,
    getTax,
    getTotal,
    getTotalCents,
    isProcessing,
  } = usePOSStore();

  const [products, setProducts] = React.useState<ProductRecord[]>([]);
  const [settings, setSettings] = React.useState<ProductSettings | null>(null);
  const [cashSession, setCashSession] = React.useState<{ id: string; userId: string } | null>(null);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [paymentDialogOpen, setPaymentDialogOpen] = React.useState(false);
  const [selectedPayment, setSelectedPayment] = React.useState<PaymentMethod>("cash");
  const [splitPayment, setSplitPayment] = React.useState(false);
  const [paymentAmounts, setPaymentAmounts] = React.useState<Record<PaymentMethod, string>>({
    cash: "",
    card: "",
    transfer: "",
  });
  const [cashReceived, setCashReceived] = React.useState("");
  const [customerName, setCustomerName] = React.useState("");
  const [customerId, setCustomerId] = React.useState<string | null>(null);
  const [customerMatches, setCustomerMatches] = React.useState<CustomerOption[]>([]);
  const [customerLookupError, setCustomerLookupError] = React.useState<string | null>(null);
  const [completedSale, setCompletedSale] = React.useState<SaleRecord | null>(null);
  const [receiptWidth, setReceiptWidth] = React.useState<58 | 80>(80);
  const [productsLoading, setProductsLoading] = React.useState(true);
  const [catalogError, setCatalogError] = React.useState<string | null>(null);
  const [configurationError, setConfigurationError] = React.useState<string | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const isAdministrator = user?.role === "admin";
  const hasOwnCashSession = cashSession !== null && cashSession.userId === user?.id;

  React.useEffect(() => {
    if (!sessionToken) return;
    let active = true;
    Promise.all([getProductSettings(sessionToken), getCurrentCashSession(sessionToken)])
      .then(([loadedSettings, loadedSession]) => {
        if (!active) return;
        setSettings(loadedSettings);
        setReceiptWidth(loadedSettings.receiptPaperWidthMm);
        setCashSession(loadedSession ? { id: loadedSession.session.id, userId: loadedSession.session.userId } : null);
        setConfigurationError(null);
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        const message = getErrorMessage(loadError);
        setConfigurationError(message);
        toast.error("No se pudo cargar la configuración del POS", { description: message });
      });
    return () => {
      active = false;
    };
  }, [sessionToken, user?.id]);

  React.useEffect(() => {
    if (!completedSale || !receiptPreferences.autoPrint) return;
    const timer = window.setTimeout(() => window.print(), 250);
    return () => window.clearTimeout(timer);
  }, [completedSale, receiptPreferences.autoPrint]);

  React.useEffect(() => {
    if (!sessionToken) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      setProductsLoading(true);
      listProducts(sessionToken, searchQuery.trim(), false)
        .then((loadedProducts) => {
          if (!active) return;
          setProducts(loadedProducts);
          setCatalogError(null);
        })
        .catch((loadError: unknown) => {
          if (!active) return;
          const message = getErrorMessage(loadError);
          setCatalogError(message);
          toast.error("No se pudo buscar en el catálogo", { description: message });
        })
        .finally(() => {
          if (active) setProductsLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [sessionToken, searchQuery]);

  React.useEffect(() => {
    const query = customerName.trim();
    if (!sessionToken || !paymentDialogOpen || query.length < 2) {
      setCustomerMatches([]);
      setCustomerLookupError(null);
      return;
    }
    let active = true;
    const timeout = window.setTimeout(() => {
      searchPosCustomers(sessionToken, query)
        .then((matches) => {
          if (!active) return;
          setCustomerMatches(matches);
          setCustomerLookupError(null);
        })
        .catch((lookupError: unknown) => {
          if (!active) return;
          setCustomerLookupError(getErrorMessage(lookupError));
          setCustomerMatches([]);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [sessionToken, paymentDialogOpen, customerName]);

  React.useEffect(() => {
    if (!isAdministrator) clearDiscounts();
  }, [clearDiscounts, isAdministrator]);

  const subtotal = getSubtotal();
  const discount = getDiscount();
  const tax = getTax();
  const total = getTotal();
  const hasTaxInclusivePrices = cart.some((item) => item.taxRateBasisPoints > 0 && item.priceIncludesTax);
  const hasTaxExclusivePrices = cart.some((item) => item.taxRateBasisPoints > 0 && !item.priceIncludesTax);
  const taxLabel = hasTaxInclusivePrices && hasTaxExclusivePrices
    ? "IVA incluido / desglosado"
    : hasTaxInclusivePrices
      ? "IVA incluido"
      : hasTaxExclusivePrices
        ? "IVA desglosado"
        : "Impuestos";
  const existingCartItems = React.useMemo(
    () => new Map(cart.map((item) => [item.productId, item])),
    [cart],
  );

  function handleAddProduct(product: ProductRecord) {
    const tracked = settings?.inventoryTrackingEnabled ?? true;
    const canSellBelowZero = settings?.allowNegativeStock ?? false;
    const stock = tracked && !canSellBelowZero ? product.quantity : Number.MAX_SAFE_INTEGER;
    const inCart = existingCartItems.get(product.id)?.quantity ?? 0;
    if (tracked && !canSellBelowZero && inCart >= stock) {
      toast.error("No hay más existencias disponibles");
      return;
    }
    addToCart({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      priceCents: product.priceCents,
      quantity: 1,
      discountCents: 0,
      taxRateBasisPoints: settings?.taxesEnabled ? product.taxRateBasisPoints : 0,
      priceIncludesTax: product.priceIncludesTax,
      stock,
    });
  }

  async function handleBarcodeEnter(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const term = searchQuery.trim().toLocaleLowerCase();
    if (!term || !sessionToken) return;
    try {
      const matches = await listProducts(sessionToken, term, false);
      const matched = matches.find(
        (product) =>
          product.barcode?.toLocaleLowerCase() === term ||
          product.sku.toLocaleLowerCase() === term,
      );
      if (!matched) {
        toast.error("No se encontró un producto con ese código.");
        return;
      }
      handleAddProduct(matched);
      setSearchQuery("");
    } catch (searchError: unknown) {
      toast.error("No se pudo leer el código de barras", {
        description: getErrorMessage(searchError),
      });
    }
  }

  async function handlePayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken || !user) return;
    if (cart.length === 0) {
      toast.error("El carrito está vacío.");
      return;
    }
    if (!hasOwnCashSession) {
      toast.error("Abre tu turno de caja antes de cobrar.");
      return;
    }

    const totalCents = getTotalCents();
    let payments: PaymentRequest[];
    if (splitPayment) {
      const allocations: { method: PaymentMethod; amountCents: number }[] = [];
      for (const method of paymentOptions) {
        const value = paymentAmounts[method.id].trim();
        if (!value) continue;
        const amountCents = parseCents(value);
        if (amountCents === null) {
          toast.error("Cada importe de pago debe tener como máximo dos decimales.");
          return;
        }
        if (amountCents > 0) allocations.push({ method: method.id, amountCents });
      }
      const allocatedCents = allocations.reduce((sum, payment) => sum + payment.amountCents, 0);
      if (!Number.isSafeInteger(allocatedCents) || allocatedCents !== totalCents) {
        toast.error("La suma de los pagos debe coincidir con el total de la venta.");
        return;
      }
      const cashAmountCents = allocations.find((payment) => payment.method === "cash")?.amountCents ?? 0;
      const receivedCents = cashAmountCents > 0 ? parseCents(cashReceived) : null;
      if (cashAmountCents > 0 && (receivedCents === null || receivedCents < cashAmountCents)) {
        toast.error("El efectivo recibido es insuficiente o no es válido.");
        return;
      }
      payments = allocations.map((payment) => ({
        ...payment,
        cashReceivedCents: payment.method === "cash" ? receivedCents : null,
        reference: null,
      }));
    } else {
      const receivedCents = selectedPayment === "cash" ? parseCents(cashReceived) : null;
      if (selectedPayment === "cash" && (receivedCents === null || receivedCents < totalCents)) {
        toast.error("El efectivo recibido es insuficiente o no es válido.");
        return;
      }
      payments = [{
        method: selectedPayment,
        amountCents: totalCents,
        cashReceivedCents: receivedCents,
        reference: null,
      }];
    }

    setProcessing(true);
    try {
      const sale = await createSale(sessionToken, {
        idempotencyKey: checkoutKey,
        items: cart.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          discountCents: isAdministrator ? item.discountCents : 0,
        })),
        saleDiscountCents: isAdministrator ? saleDiscountCents : 0,
        payments,
        customerId,
        customerName: customerName.trim() || null,
      });
      completeSale();
      setCompletedSale(sale);
      setPaymentDialogOpen(false);
      setCashReceived("");
      setSplitPayment(false);
      setPaymentAmounts({ cash: "", card: "", transfer: "" });
      setCustomerName("");
      setCustomerId(null);
      setCustomerMatches([]);
      toast.success(`Venta ${sale.receiptNumber} registrada`);
    } catch (saleError: unknown) {
      const message = getErrorMessage(saleError);
      toast.error("No se pudo completar la venta", { description: message });
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
      <section className="space-y-6" aria-label="Catálogo">
        {!hasOwnCashSession && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <span>Abre tu turno de caja antes de finalizar una venta.</span>
            <Link to="/cash-register" className="font-semibold underline underline-offset-4">Ir a caja</Link>
          </div>
        )}
        {(catalogError || configurationError) && (
          <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {catalogError || configurationError}
          </div>
        )}
        <div className="flex gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              placeholder="Buscar nombre, SKU o código de barras…"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={handleBarcodeEnter}
              className="pl-10"
              aria-label="Buscar productos"
            />
          </div>
          <Button variant="outline" size="icon" onClick={() => searchInputRef.current?.focus()} aria-label="Enfocar lector de código de barras">
            <Barcode className="h-5 w-5" />
          </Button>
        </div>

        <Card>
          <CardContent className="p-4">
            {productsLoading ? (
              <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Buscando productos…
              </div>
            ) : products.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                {searchQuery ? "No hay productos que coincidan." : "No hay productos activos en el catálogo."}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {products.map((product) => {
                  const tracked = settings?.inventoryTrackingEnabled ?? true;
                  const stock = tracked ? product.quantity : Number.MAX_SAFE_INTEGER;
                  const existingQuantity = existingCartItems.get(product.id)?.quantity ?? 0;
                  const outOfStock = tracked && !settings?.allowNegativeStock && stock <= existingQuantity;
                  return (
                    <Button
                      key={product.id}
                      variant="secondary"
                      className="h-28 flex-col items-stretch justify-between gap-1.5 p-3 text-left hover:shadow-soft"
                      onClick={() => handleAddProduct(product)}
                      disabled={outOfStock || !settings}
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        <span className="line-clamp-2 text-sm font-medium">{product.name}</span>
                        <Badge variant={outOfStock ? "destructive" : tracked && stock <= product.minimumQuantity ? "warning" : "success"} className="shrink-0 text-xs">
                          {tracked ? stock : "∞"}
                        </Badge>
                      </div>
                      <span className="text-lg font-bold text-primary">{formatCurrency(product.priceCents / 100)}</span>
                      <span className="w-full truncate text-xs text-muted-foreground">{product.sku}</span>
                    </Button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-label="Carrito de venta">
        <Card className="sticky top-20 flex h-[calc(100vh-8rem)] flex-col">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle>Carrito ({cart.length})</CardTitle>
              {cart.length > 0 && <Button variant="ghost" size="sm" onClick={clearCart}><Trash2 className="mr-1 h-4 w-4" /> Limpiar</Button>}
            </div>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto p-0">
            {cart.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-12 text-muted-foreground">
                <ShoppingCart className="mb-4 h-16 w-16 opacity-40" />
                <p className="text-lg">Carrito vacío</p>
                <p className="text-sm">Agrega productos del catálogo</p>
              </div>
            ) : (
              <div className="space-y-3 p-4">
                {cart.map((item) => (
                  <div key={item.id} className="rounded-xl bg-muted/60 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{item.name}</p>
                        <p className="font-mono text-xs text-muted-foreground">{item.sku}</p>
                      </div>
                      <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={() => removeFromCart(item.id)} aria-label={`Quitar ${item.name}`}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => updateQuantity(item.id, item.quantity - 1)} aria-label="Reducir cantidad">
                        <Minus className="h-4 w-4" />
                      </Button>
                      <Input
                        type="number"
                        min="0.0001"
                        step="0.0001"
                        value={item.quantity}
                        onChange={(event) => updateQuantity(item.id, Number(event.target.value) || 0)}
                        className="w-24 text-center"
                        aria-label={`Cantidad de ${item.name}`}
                      />
                      <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => updateQuantity(item.id, item.quantity + 1)} disabled={item.quantity >= item.stock} aria-label="Aumentar cantidad">
                        <Plus className="h-4 w-4" />
                      </Button>
                      <span className="truncate text-xs text-muted-foreground">
                        {item.stock === Number.MAX_SAFE_INTEGER
                          ? settings?.inventoryTrackingEnabled && settings.allowNegativeStock ? "Permite stock negativo" : "Sin seguimiento"
                          : `Stock ${item.stock}`}
                      </span>
                    </div>
                    {isAdministrator && (
                      <div className="mt-2 flex items-center gap-2">
                        <Label htmlFor={`discount-${item.id}`} className="w-16 text-xs text-muted-foreground">Desc.</Label>
                        <Input
                          id={`discount-${item.id}`}
                          type="number"
                          min="0"
                          step="0.01"
                          value={(item.discountCents / 100).toFixed(2)}
                          onChange={(event) => updateDiscount(item.id, Math.round(Number(event.target.value) * 100) || 0)}
                          className="w-28"
                        />
                        <span className="text-xs text-muted-foreground">IVA {(item.taxRateBasisPoints / 100).toFixed(2)}%</span>
                      </div>
                    )}
                    <div className="mt-2 flex items-end justify-between">
                      <span className="text-xs text-muted-foreground">{formatCurrency(item.priceCents / 100)} c/u</span>
                      <span className="font-semibold">{formatCurrency((item.priceCents * item.quantity - item.discountCents) / 100)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
          {cart.length > 0 && (
            <CardContent className="space-y-3 border-t p-4">
              <div className="flex justify-between text-sm"><span className="text-muted-foreground">Subtotal</span><span className="font-medium">{formatCurrency(subtotal)}</span></div>
              {discount > 0 && <div className="flex justify-between text-sm text-green-700"><span>Descuento</span><span className="font-medium">−{formatCurrency(discount)}</span></div>}
              {isAdministrator && (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <Label htmlFor="sale-discount" className="text-muted-foreground">Descuento de venta</Label>
                  <Input id="sale-discount" type="number" min="0" step="0.01" value={(saleDiscountCents / 100).toFixed(2)} onChange={(event) => setSaleDiscount(Math.round(Number(event.target.value) * 100) || 0)} className="w-28" />
                </div>
              )}
              <div className="flex justify-between text-sm"><span className="text-muted-foreground">{taxLabel}</span><span className="font-medium">{formatCurrency(tax)}</span></div>
              <Separator />
              <div className="flex justify-between text-lg font-bold"><span>Total</span><span className="text-primary">{formatCurrency(total)}</span></div>
              <Button className="w-full" size="lg" onClick={() => setPaymentDialogOpen(true)} disabled={isProcessing || !hasOwnCashSession}>
                {isProcessing ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Procesando…</> : <><CreditCard className="mr-2 h-5 w-5" /> Cobrar {formatCurrency(total)}</>}
              </Button>
            </CardContent>
          )}
        </Card>
      </section>

      <Dialog open={paymentDialogOpen} onOpenChange={setPaymentDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Procesar pago</DialogTitle>
            <DialogDescription>Total a cobrar: {formatCurrency(total)}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePayment} className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {!splitPayment && paymentOptions.map((method) => (
                <Button
                  key={method.id}
                  type="button"
                  variant={selectedPayment === method.id ? "default" : "outline"}
                  className="h-20 flex-col gap-1.5"
                  onClick={() => setSelectedPayment(method.id)}
                >
                  <method.icon className="h-6 w-6" />
                  <span className="text-sm">{method.label}</span>
                </Button>
              ))}
            </div>
            <label htmlFor="split-payment" className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                id="split-payment"
                type="checkbox"
                checked={splitPayment}
                onChange={(event) => {
                  const enabled = event.currentTarget.checked;
                  setSplitPayment(enabled);
                  if (enabled) {
                    setPaymentAmounts({
                      cash: "",
                      card: "",
                      transfer: "",
                      [selectedPayment]: (getTotalCents() / 100).toFixed(2),
                    });
                  } else {
                    setPaymentAmounts({ cash: "", card: "", transfer: "" });
                  }
                }}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              Dividir el pago entre métodos
            </label>
            {splitPayment && (
              <div className="space-y-3">
                {paymentOptions.map((method) => (
                  <div key={method.id} className="space-y-1">
                    <Label htmlFor={`split-${method.id}`}>{method.label}</Label>
                    <Input
                      id={`split-${method.id}`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={paymentAmounts[method.id]}
                      onChange={(event) => setPaymentAmounts((current) => ({
                        ...current,
                        [method.id]: event.target.value,
                      }))}
                    />
                  </div>
                ))}
              </div>
            )}
            {((!splitPayment && selectedPayment === "cash") || (splitPayment && (parseCents(paymentAmounts.cash) ?? 0) > 0)) && (
              <div className="space-y-2">
                <Label htmlFor="cash-received">Efectivo recibido</Label>
                <Input
                  id="cash-received"
                  type="number"
                  min={splitPayment ? (parseCents(paymentAmounts.cash) ?? 0) / 100 : 0}
                  step="0.01"
                  value={cashReceived}
                  onChange={(event) => setCashReceived(event.target.value)}
                  className="text-center text-2xl font-bold"
                  required
                />
                {cashReceived && parseCents(cashReceived) !== null && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Cambio</span>
                    <span className="font-bold text-green-700">{formatCurrency((parseCents(cashReceived)! - (splitPayment ? parseCents(paymentAmounts.cash) ?? 0 : getTotalCents())) / 100)}</span>
                  </div>
                )}
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="customer-name">Cliente (opcional)</Label>
              <Input
                id="customer-name"
                value={customerName}
                onChange={(event) => {
                  setCustomerName(event.target.value);
                  setCustomerId(null);
                }}
                placeholder="Buscar cliente o escribir un nombre"
                maxLength={120}
                autoComplete="off"
              />
              {customerId && <p className="text-xs text-primary">Cliente registrado seleccionado; la compra aparecerá en su historial.</p>}
              {customerLookupError && <p role="alert" className="text-xs text-destructive">No se pudo buscar clientes: {customerLookupError}</p>}
              {!customerId && customerMatches.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-md border bg-background p-1">
                  {customerMatches.map((customer) => (
                    <button
                      key={customer.id}
                      type="button"
                      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
                      onClick={() => {
                        setCustomerId(customer.id);
                        setCustomerName(customer.name);
                        setCustomerMatches([]);
                      }}
                    >
                      <span>{customer.name}</span>
                      <span className="ml-3 truncate text-xs text-muted-foreground">{customer.phone || customer.email || ""}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setPaymentDialogOpen(false)} disabled={isProcessing}>
                <X className="mr-2 h-4 w-4" /> Cancelar
              </Button>
              <Button type="submit" className="flex-1" disabled={isProcessing || !hasOwnCashSession}>
                {isProcessing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                Confirmar pago
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={completedSale !== null} onOpenChange={(open) => { if (!open) setCompletedSale(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Venta completada</DialogTitle>
            <DialogDescription>Folio {completedSale?.receiptNumber}</DialogDescription>
          </DialogHeader>
          {completedSale && (
            <>
              <div className="max-h-[60vh] space-y-3 overflow-y-auto text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Fecha</span><span>{formatDateTime(completedSale.createdAt)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Cajero</span><span>{completedSale.userName}</span></div>
                <Separator />
                {completedSale.items.map((item) => (
                  <div key={item.id} className="flex justify-between gap-4">
                    <span>{item.quantity} × {item.productName}</span>
                    <span className="shrink-0">{formatCurrency(item.lineTotalCents / 100)}</span>
                  </div>
                ))}
                <Separator />
                <div className="flex justify-between"><span>Subtotal</span><span>{formatCurrency(completedSale.subtotalCents / 100)}</span></div>
                <div className="flex justify-between"><span>Descuento</span><span>−{formatCurrency(completedSale.discountCents / 100)}</span></div>
                <div className="flex justify-between"><span>Impuestos</span><span>{formatCurrency(completedSale.taxCents / 100)}</span></div>
                <div className="flex justify-between text-base font-bold"><span>Total</span><span>{formatCurrency(completedSale.totalCents / 100)}</span></div>
                {completedSale.payments.map((payment) => (
                  <React.Fragment key={payment.method}>
                    <div className="flex justify-between"><span>Pago ({receiptMethod(payment.method)})</span><span>{formatCurrency(payment.amountCents / 100)}</span></div>
                    {payment.cashReceivedCents !== null && (
                      <>
                        <div className="flex justify-between"><span>Efectivo recibido</span><span>{formatCurrency(payment.cashReceivedCents / 100)}</span></div>
                        <div className="flex justify-between font-semibold"><span>Cambio</span><span>{formatCurrency(payment.changeCents / 100)}</span></div>
                      </>
                    )}
                  </React.Fragment>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="receipt-width" className="text-sm">Ancho del ticket</Label>
                <select id="receipt-width" value={receiptWidth} onChange={(event) => setReceiptWidth(Number(event.target.value) as 58 | 80)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
                  <option value={58}>58 mm</option>
                  <option value={80}>80 mm</option>
                </select>
              </div>
              <ReceiptTicket sale={completedSale} widthMm={receiptWidth} />
            </>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => window.print()}>Imprimir / Guardar PDF</Button>
            <Button onClick={() => setCompletedSale(null)}>Listo</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
