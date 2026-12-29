import * as React from "react";
import { z } from "zod";
import { ArrowDownToLine, ArrowUpFromLine, Loader2, Package, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { adjustInventory, listInventoryMovements, type InventoryMovementRecord, type InventoryMovementType } from "@/services/inventory-service";
import { getProductSettings, listProducts, type ProductRecord, type ProductSettings } from "@/services/product-service";
import { useAuthStore } from "@/stores/auth-store";
import { formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const adjustmentSchema = z.object({
  quantity: z.coerce.number().finite().positive().max(1_000_000, "La cantidad máxima es 1,000,000."),
  notes: z.string().trim().max(500, "Las notas admiten hasta 500 caracteres."),
});

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

function movementLabel(type: string): string {
  if (type === "adjustment_in" || type === "opening" || type === "purchase" || type === "return") return "Entrada";
  if (type === "adjustment_out" || type === "sale") return "Salida";
  return type;
}

export function Inventory() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const [products, setProducts] = React.useState<ProductRecord[]>([]);
  const [movements, setMovements] = React.useState<InventoryMovementRecord[]>([]);
  const [settings, setSettings] = React.useState<ProductSettings | null>(null);
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = React.useState<ProductRecord | null>(null);
  const [movementType, setMovementType] = React.useState<InventoryMovementType>("adjustment_in");
  const [quantity, setQuantity] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!sessionToken) {
      setLoadError("Inicia sesión para consultar el inventario.");
      setLoading(false);
      return;
    }
    let active = true;
    const timeout = window.setTimeout(() => {
      setLoading(true);
      Promise.all([
        listProducts(sessionToken, search.trim(), false),
        listInventoryMovements(sessionToken, search.trim()),
        getProductSettings(sessionToken),
      ])
        .then(([loadedProducts, loadedMovements, loadedSettings]) => {
          if (!active) return;
          setProducts(loadedProducts);
          setMovements(loadedMovements);
          setSettings(loadedSettings);
          setLoadError(null);
        })
        .catch((error: unknown) => {
          if (!active) return;
          const message = errorMessage(error);
          setLoadError(message);
          toast.error("No se pudo cargar el inventario", { description: message });
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [sessionToken, search]);

  const lowStockCount = products.filter((product) => product.quantity <= product.minimumQuantity).length;
  const inventoryEnabled = settings?.inventoryTrackingEnabled === true;

  function openAdjustment(product: ProductRecord, type: InventoryMovementType) {
    setSelectedProduct(product);
    setMovementType(type);
    setQuantity("");
    setNotes("");
    setFormError(null);
  }

  async function handleAdjustment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken || !selectedProduct) return;
    const parsed = adjustmentSchema.safeParse({ quantity, notes });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Revisa la cantidad y las notas.");
      return;
    }
    if (movementType === "adjustment_out" && parsed.data.quantity > selectedProduct.quantity) {
      setFormError("La salida supera las existencias disponibles.");
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const result = await adjustInventory(sessionToken, {
        idempotencyKey: crypto.randomUUID(),
        productId: selectedProduct.id,
        movementType,
        quantity: parsed.data.quantity,
        notes: parsed.data.notes || null,
      });
      setProducts((current) => current.map((product) => product.id === selectedProduct.id
        ? { ...product, quantity: result.quantityOnHand }
        : product));
      setSelectedProduct(null);
      toast.success(`${movementLabel(result.movement.movementType)} registrada para ${result.movement.productName}`);
      try {
        setMovements(await listInventoryMovements(sessionToken, search.trim()));
        setProducts(await listProducts(sessionToken, search.trim(), false));
      } catch (refreshError: unknown) {
        toast.error("El movimiento se guardó, pero no se pudo actualizar la vista", { description: errorMessage(refreshError) });
      }
    } catch (error: unknown) {
      const message = errorMessage(error);
      setFormError(message);
      toast.error("No se pudo ajustar el inventario", { description: message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Inventario</h1>
          <p className="mt-1 text-sm text-muted-foreground">Controla existencias y consulta cada entrada y salida.</p>
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar producto, SKU o nota" className="pl-9" aria-label="Buscar inventario" />
        </div>
      </div>

      {!inventoryEnabled && settings && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          El seguimiento de existencias está desactivado en la configuración; no se permiten ajustes.
        </div>
      )}
      {loadError && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">{loadError}</div>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="rounded-xl bg-primary/10 p-3 text-primary"><Package className="h-5 w-5" /></div>
            <div><p className="text-sm text-muted-foreground">Productos en catálogo</p><p className="text-2xl font-semibold">{loading ? "—" : products.length}</p></div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-4 p-5">
            <div className="rounded-xl bg-amber-500/10 p-3 text-amber-600"><SlidersHorizontal className="h-5 w-5" /></div>
            <div><p className="text-sm text-muted-foreground">Bajo mínimo / agotados</p><p className="text-2xl font-semibold">{loading ? "—" : lowStockCount}</p></div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Existencias actuales</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex min-h-36 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando existencias…</div>
          ) : products.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No hay productos que coincidan con la búsqueda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-3 font-medium">Producto</th>
                  <th className="px-3 py-3 font-medium">Existencia</th>
                  <th className="px-3 py-3 font-medium">Mínimo</th>
                  <th className="px-3 py-3 font-medium">Estado</th>
                  <th className="px-3 py-3 text-right font-medium">Ajuste</th>
                </tr></thead>
                <tbody className="divide-y">
                  {products.map((product) => {
                    const low = product.quantity <= product.minimumQuantity;
                    return (
                      <tr key={product.id} className="hover:bg-muted/40">
                        <td className="px-3 py-3"><div className="font-medium">{product.name}</div><div className="font-mono text-xs text-muted-foreground">{product.sku}</div></td>
                        <td className="px-3 py-3 font-semibold tabular-nums">{product.quantity} {product.unit}</td>
                        <td className="px-3 py-3 text-muted-foreground">{product.minimumQuantity} {product.unit}</td>
                        <td className="px-3 py-3"><Badge variant={low ? "warning" : "success"}>{low ? "Revisar" : "Disponible"}</Badge></td>
                        <td className="px-3 py-3">
                          <div className="flex justify-end gap-2">
                            <Button variant="outline" size="sm" disabled={!inventoryEnabled} onClick={() => openAdjustment(product, "adjustment_in")} aria-label={`Registrar entrada para ${product.name}`}>
                              <ArrowDownToLine className="mr-1 h-4 w-4" /> Entrada
                            </Button>
                            <Button variant="outline" size="sm" disabled={!inventoryEnabled || product.quantity <= 0} onClick={() => openAdjustment(product, "adjustment_out")} aria-label={`Registrar salida para ${product.name}`}>
                              <ArrowUpFromLine className="mr-1 h-4 w-4" /> Salida
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">Movimientos recientes</CardTitle></CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex min-h-28 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando movimientos…</div>
          ) : movements.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No hay movimientos que mostrar.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-3 font-medium">Fecha</th><th className="px-3 py-3 font-medium">Producto</th>
                  <th className="px-3 py-3 font-medium">Movimiento</th><th className="px-3 py-3 text-right font-medium">Cantidad</th>
                  <th className="px-3 py-3 font-medium">Usuario / nota</th>
                </tr></thead>
                <tbody className="divide-y">
                  {movements.map((movement) => (
                    <tr key={movement.id}>
                      <td className="px-3 py-3 text-muted-foreground">{formatDateTime(movement.createdAt)}</td>
                      <td className="px-3 py-3"><div className="font-medium">{movement.productName}</div><div className="font-mono text-xs text-muted-foreground">{movement.sku}</div></td>
                      <td className="px-3 py-3"><Badge variant={movementLabel(movement.movementType) === "Entrada" ? "success" : "secondary"}>{movementLabel(movement.movementType)}</Badge></td>
                      <td className="px-3 py-3 text-right tabular-nums">{movement.quantity}</td>
                      <td className="px-3 py-3"><div>{movement.userName || "Sistema"}</div><div className="max-w-52 truncate text-xs text-muted-foreground" title={movement.notes ?? ""}>{movement.notes || "—"}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-muted-foreground">Se muestran hasta 200 movimientos recientes.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={selectedProduct !== null} onOpenChange={(open) => { if (!open) setSelectedProduct(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{movementType === "adjustment_in" ? "Registrar entrada" : "Registrar salida"}</DialogTitle>
            <DialogDescription>{selectedProduct?.name} · Existencia actual: {selectedProduct?.quantity} {selectedProduct?.unit}</DialogDescription>
          </DialogHeader>
          <form id="inventory-adjustment" onSubmit={handleAdjustment} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="adjustment-quantity">Cantidad *</Label>
              <Input id="adjustment-quantity" type="number" min="0.0001" max="1000000" step="0.0001" value={quantity} onChange={(event) => setQuantity(event.target.value)} autoFocus />
            </div>
            <div className="space-y-2">
              <Label htmlFor="adjustment-notes">Motivo / nota</Label>
              <Input id="adjustment-notes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} placeholder={movementType === "adjustment_in" ? "Recepción, corrección…" : "Merma, corrección…"} />
            </div>
            {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelectedProduct(null)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="inventory-adjustment" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {movementType === "adjustment_in" ? "Registrar entrada" : "Registrar salida"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
