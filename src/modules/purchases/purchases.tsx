import * as React from "react";
import { z } from "zod";
import { Eye, Loader2, Plus, Search, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { getProductSettings, listProducts, type ProductRecord } from "@/services/product-service";
import { listSuppliers, type SupplierRecord } from "@/services/supplier-service";
import { getPurchase, listPurchases, receivePurchase, type PurchaseDetails, type PurchaseRecord } from "@/services/purchase-service";
import { useAuthStore } from "@/stores/auth-store";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const lineSchema = z.object({
  productId: z.string().min(1, "Selecciona un producto."),
  quantity: z.coerce.number().finite().positive().max(1_000_000, "La cantidad máxima es 1,000,000."),
  unitCost: z.coerce.number().finite().min(0, "El costo no puede ser negativo.").max(1_000_000, "El costo máximo es $1,000,000.00."),
});
const purchaseSchema = z.object({
  supplierId: z.string(),
  notes: z.string().trim().max(500, "Las notas admiten hasta 500 caracteres."),
});

interface DraftLine {
  productId: string;
  quantity: string;
  unitCost: string;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

export function Purchases() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const [purchases, setPurchases] = React.useState<PurchaseRecord[]>([]);
  const [products, setProducts] = React.useState<ProductRecord[]>([]);
  const [suppliers, setSuppliers] = React.useState<SupplierRecord[]>([]);
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [inventoryEnabled, setInventoryEnabled] = React.useState(false);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [supplierId, setSupplierId] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [draftLine, setDraftLine] = React.useState<DraftLine>({ productId: "", quantity: "1", unitCost: "" });
  const [lines, setLines] = React.useState<DraftLine[]>([]);
  const [lineError, setLineError] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = React.useState("");
  const [details, setDetails] = React.useState<PurchaseDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = React.useState(false);

  React.useEffect(() => {
    if (!sessionToken) {
      setLoadError("Inicia sesión para consultar las compras.");
      setLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      Promise.all([
        listPurchases(sessionToken, search.trim()),
        listProducts(sessionToken, "", false),
        listSuppliers(sessionToken, "", false),
        getProductSettings(sessionToken),
      ])
        .then(([loadedPurchases, loadedProducts, loadedSuppliers, settings]) => {
          if (!active) return;
          setPurchases(loadedPurchases);
          setProducts(loadedProducts);
          setSuppliers(loadedSuppliers);
          setInventoryEnabled(settings.inventoryTrackingEnabled);
          setLoadError(null);
        })
        .catch((error: unknown) => {
          if (!active) return;
          const message = errorMessage(error);
          setLoadError(message);
          toast.error("No se pudieron cargar las compras", { description: message });
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [sessionToken, search]);

  function openCreateDialog() {
    setIdempotencyKey(crypto.randomUUID());
    setSupplierId("");
    setNotes("");
    setLines([]);
    setLineError(null);
    setFormError(null);
    setDraftLine({ productId: "", quantity: "1", unitCost: "" });
    setDialogOpen(true);
  }

  function selectProduct(productId: string) {
    const product = products.find((item) => item.id === productId);
    setDraftLine((current) => ({
      ...current,
      productId,
      unitCost: product?.costCents == null ? "" : (product.costCents / 100).toFixed(2),
    }));
    setLineError(null);
  }

  function addLine() {
    const parsed = lineSchema.safeParse(draftLine);
    if (!parsed.success) {
      setLineError(parsed.error.issues[0]?.message ?? "Revisa el producto, la cantidad y el costo.");
      return;
    }
    if (lines.some((line) => line.productId === parsed.data.productId)) {
      setLineError("Ese producto ya está agregado; edita la cantidad en el renglón existente.");
      return;
    }
    setIdempotencyKey(crypto.randomUUID());
    setLines((current) => [...current, {
      productId: parsed.data.productId,
      quantity: String(parsed.data.quantity),
      unitCost: parsed.data.unitCost.toFixed(2),
    }]);
    setDraftLine({ productId: "", quantity: "1", unitCost: "" });
    setLineError(null);
  }

  function changeLine(index: number, field: "quantity" | "unitCost", value: string) {
    setIdempotencyKey(crypto.randomUUID());
    setLines((current) => current.map((line, itemIndex) => itemIndex === index
      ? { ...line, [field]: value }
      : line));
  }

  function lineTotal(line: DraftLine): number {
    return Math.round(Number(line.quantity) * Number(line.unitCost) * 100);
  }

  const totalCents = lines.reduce((total, line) => total + lineTotal(line), 0);

  async function handleReceive(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken) return;
    const parsed = purchaseSchema.safeParse({ supplierId, notes });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Revisa los datos de la compra.");
      return;
    }
    if (!lines.length) {
      setFormError("Agrega al menos un producto.");
      return;
    }
    const validatedLines = lines.map((line) => lineSchema.safeParse(line));
    const invalidLine = validatedLines.find((result) => !result.success);
    if (invalidLine && !invalidLine.success) {
      setFormError(invalidLine.error.issues[0]?.message ?? "Revisa los productos de la compra.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const result = await receivePurchase(sessionToken, {
        idempotencyKey,
        supplierId: parsed.data.supplierId || null,
        notes: parsed.data.notes || null,
        items: validatedLines.map((result) => {
          if (!result.success) throw new Error("Una línea de la compra no es válida.");
          return {
            productId: result.data.productId,
            quantity: result.data.quantity,
            unitCostCents: Math.round(result.data.unitCost * 100),
          };
        }),
      });
      setDialogOpen(false);
      toast.success("Compra recibida e inventario actualizado");
      setDetails(result);
      try {
        setPurchases(await listPurchases(sessionToken, search.trim()));
        setLoadError(null);
      } catch (refreshError: unknown) {
        const message = errorMessage(refreshError);
        setLoadError(message);
        toast.error("La compra se guardó, pero no se pudo actualizar la lista", { description: message });
      }
    } catch (error: unknown) {
      const message = errorMessage(error);
      setFormError(message);
      toast.error("No se pudo recibir la compra", { description: message });
    } finally {
      setSaving(false);
    }
  }

  async function showDetails(purchase: PurchaseRecord) {
    if (!sessionToken) return;
    setDetails(null);
    setDetailsLoading(true);
    try {
      setDetails(await getPurchase(sessionToken, purchase.id));
    } catch (error: unknown) {
      toast.error("No se pudo cargar el detalle de la compra", { description: errorMessage(error) });
    } finally {
      setDetailsLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Compras</h1>
          <p className="mt-1 text-sm text-muted-foreground">Registra recepciones de mercancía y actualiza existencias en una sola operación.</p>
        </div>
        <Button onClick={openCreateDialog} disabled={!inventoryEnabled}><Plus className="mr-2 h-4 w-4" /> Recibir compra</Button>
      </div>

      {!inventoryEnabled && !loading && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          El seguimiento de existencias está desactivado. Actívalo en la configuración antes de recibir mercancía.
        </div>
      )}
      {loadError && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">{loadError}</div>}

      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShoppingBag className="h-5 w-5 text-primary" /> Historial <Badge variant="secondary">{purchases.length}</Badge>
          </CardTitle>
          <div className="relative sm:w-80">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Proveedor, producto o nota" className="pl-9" aria-label="Buscar compras" />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando compras…</div>
          ) : purchases.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">{search ? "No hay compras que coincidan." : "Todavía no hay compras recibidas."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-3 font-medium">Fecha / folio</th><th className="px-3 py-3 font-medium">Proveedor</th>
                  <th className="px-3 py-3 font-medium">Productos</th><th className="px-3 py-3 font-medium">Total</th>
                  <th className="px-3 py-3 font-medium">Estado</th><th className="px-3 py-3 text-right font-medium">Detalle</th>
                </tr></thead>
                <tbody className="divide-y">
                  {purchases.map((purchase) => (
                    <tr key={purchase.id} className="hover:bg-muted/40">
                      <td className="px-3 py-3"><div>{formatDateTime(purchase.createdAt)}</div><div className="max-w-48 truncate font-mono text-xs text-muted-foreground" title={purchase.id}>{purchase.id}</div></td>
                      <td className="px-3 py-3">{purchase.supplierName || "Sin proveedor"}</td>
                      <td className="px-3 py-3">{purchase.itemCount}</td>
                      <td className="px-3 py-3 font-medium">{formatCurrency(purchase.totalCents / 100)}</td>
                      <td className="px-3 py-3"><Badge variant={purchase.status === "received" ? "success" : "secondary"}>{purchase.status === "received" ? "Recibida" : purchase.status === "ordered" ? "Ordenada" : "Cancelada"}</Badge></td>
                      <td className="px-3 py-3 text-right"><Button variant="outline" size="sm" onClick={() => void showDetails(purchase)} aria-label={`Ver compra ${purchase.id}`}><Eye className="h-4 w-4" /></Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-muted-foreground">Se muestran hasta 200 compras, ordenadas por fecha reciente.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Recibir mercancía</DialogTitle>
            <DialogDescription>La recepción guarda la compra, actualiza existencias y registra el costo de compra más reciente del producto.</DialogDescription>
          </DialogHeader>
          <form id="purchase-form" onSubmit={handleReceive} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="purchase-supplier">Proveedor</Label>
                <select id="purchase-supplier" value={supplierId} onChange={(event) => { setIdempotencyKey(crypto.randomUUID()); setSupplierId(event.target.value); }} className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm">
                  <option value="">Sin proveedor especificado</option>
                  {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="purchase-notes">Notas</Label>
                <Input id="purchase-notes" value={notes} onChange={(event) => { setIdempotencyKey(crypto.randomUUID()); setNotes(event.target.value); }} maxLength={500} placeholder="Factura o referencia" />
              </div>
            </div>
            <div className="rounded-xl border p-4">
              <h3 className="mb-3 text-sm font-semibold">Agregar producto</h3>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto] sm:items-end">
                <div className="space-y-2">
                  <Label htmlFor="purchase-product">Producto</Label>
                  <select id="purchase-product" value={draftLine.productId} onChange={(event) => selectProduct(event.target.value)} className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm">
                    <option value="">Selecciona un producto</option>
                    {products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
                  </select>
                </div>
                <div className="space-y-2"><Label htmlFor="purchase-quantity">Cantidad</Label><Input id="purchase-quantity" type="number" min="0.0001" max="1000000" step="0.0001" value={draftLine.quantity} onChange={(event) => setDraftLine((current) => ({ ...current, quantity: event.target.value }))} /></div>
                <div className="space-y-2"><Label htmlFor="purchase-unit-cost">Costo unitario</Label><Input id="purchase-unit-cost" type="number" min="0" max="1000000" step="0.01" value={draftLine.unitCost} onChange={(event) => setDraftLine((current) => ({ ...current, unitCost: event.target.value }))} /></div>
                <Button type="button" variant="outline" onClick={addLine}><Plus className="mr-1 h-4 w-4" /> Agregar</Button>
              </div>
              {lineError && <p role="alert" className="mt-2 text-sm text-destructive">{lineError}</p>}
              {products.length === 0 && <p className="mt-2 text-xs text-muted-foreground">No hay productos activos para recibir.</p>}
            </div>
            {lines.length > 0 && (
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[600px] text-sm">
                  <thead><tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="px-3 py-2">Producto</th><th className="px-3 py-2">Cantidad</th><th className="px-3 py-2">Costo unitario</th><th className="px-3 py-2">Importe</th><th className="px-3 py-2"></th>
                  </tr></thead>
                  <tbody className="divide-y">
                    {lines.map((line, index) => {
                      const product = products.find((item) => item.id === line.productId);
                      return (
                        <tr key={line.productId}>
                          <td className="px-3 py-2"><div className="font-medium">{product?.name ?? "Producto"}</div><div className="text-xs text-muted-foreground">{product?.sku}</div></td>
                          <td className="w-32 px-3 py-2"><Input type="number" aria-label={`Cantidad de ${product?.name ?? "producto"}`} min="0.0001" max="1000000" step="0.0001" value={line.quantity} onChange={(event) => changeLine(index, "quantity", event.target.value)} /></td>
                          <td className="w-36 px-3 py-2"><Input type="number" aria-label={`Costo de ${product?.name ?? "producto"}`} min="0" max="1000000" step="0.01" value={line.unitCost} onChange={(event) => changeLine(index, "unitCost", event.target.value)} /></td>
                          <td className="px-3 py-2 font-medium">{formatCurrency(lineTotal(line) / 100)}</td>
                          <td className="px-3 py-2 text-right"><Button type="button" variant="ghost" size="sm" aria-label={`Quitar ${product?.name ?? "producto"}`} onClick={() => { setIdempotencyKey(crypto.randomUUID()); setLines((current) => current.filter((_, itemIndex) => itemIndex !== index)); }}><Trash2 className="h-4 w-4 text-destructive" /></Button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot><tr className="border-t bg-muted/40"><td colSpan={3} className="px-3 py-3 text-right font-semibold">Total de compra</td><td className="px-3 py-3 font-semibold">{formatCurrency(totalCents / 100)}</td><td /></tr></tfoot>
                </table>
              </div>
            )}
            {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="purchase-form" disabled={saving || !inventoryEnabled || !lines.length}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirmar recepción · {formatCurrency(totalCents / 100)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detailsLoading || details !== null} onOpenChange={(open) => { if (!open && !detailsLoading) setDetails(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>Detalle de compra</DialogTitle><DialogDescription>Productos recibidos, cantidades y costos registrados.</DialogDescription></DialogHeader>
          {detailsLoading ? <div className="flex min-h-32 items-center justify-center"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando detalle…</div> : details && (
            <div className="space-y-4">
              <div className="grid gap-2 rounded-xl bg-muted/40 p-4 text-sm sm:grid-cols-2">
                <div><span className="text-muted-foreground">Proveedor:</span> {details.purchase.supplierName || "Sin proveedor"}</div>
                <div><span className="text-muted-foreground">Fecha:</span> {formatDateTime(details.purchase.createdAt)}</div>
                <div><span className="text-muted-foreground">Registró:</span> {details.purchase.userName}</div>
                <div><span className="text-muted-foreground">Estado:</span> Recibida</div>
                {details.purchase.notes && <div className="sm:col-span-2"><span className="text-muted-foreground">Notas:</span> {details.purchase.notes}</div>}
              </div>
              <div className="divide-y rounded-xl border">
                {details.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-4 p-3 text-sm">
                    <div><div className="font-medium">{item.productName}</div><div className="text-xs text-muted-foreground">{item.sku} · {item.quantity} × {formatCurrency(item.unitCostCents / 100)}</div></div>
                    <div className="font-medium">{formatCurrency(item.lineTotalCents / 100)}</div>
                  </div>
                ))}
                <div className="flex justify-between p-3 font-semibold"><span>Total</span><span>{formatCurrency(details.purchase.totalCents / 100)}</span></div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
