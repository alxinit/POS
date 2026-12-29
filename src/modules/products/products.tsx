import * as React from "react";
import { z } from "zod";
import { Building2, Edit2, Loader2, Package, Plus, Search, Tag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createProduct,
  createProductBrand,
  createProductCategory,
  deactivateProduct,
  getProductSettings,
  listProductBrands,
  listProductCategories,
  listProducts,
  updateProduct,
  type ProductDraft,
  type ProductOption,
  type ProductRecord,
  type ProductSettings,
} from "@/services/product-service";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency as formatAmount } from "@/lib/utils";

const productFormSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio.").max(160),
  sku: z.string().trim().min(1, "El SKU es obligatorio.").max(64),
  barcode: z.string().trim().max(128),
  description: z.string().trim().max(1000),
  categoryId: z.string().min(1, "Selecciona una categoría."),
  brandId: z.string(),
  cost: z.string().regex(/^\d+(?:[.,]\d{1,2})?$/, "Ingresa un costo válido."),
  price: z.string().regex(/^\d+(?:[.,]\d{1,2})?$/, "Ingresa un precio válido."),
  initialQuantity: z.string().regex(/^\d+(?:\.\d{1,4})?$/, "Ingresa una existencia válida."),
  minimumQuantity: z.string().regex(/^\d+(?:\.\d{1,4})?$/, "Ingresa un mínimo válido."),
  unit: z.string().trim().min(1, "La unidad es obligatoria.").max(32),
  taxRateId: z.string().min(1, "Selecciona una tasa de impuesto."),
});

type ProductFormState = {
  name: string;
  sku: string;
  barcode: string;
  description: string;
  categoryId: string;
  brandId: string;
  cost: string;
  price: string;
  initialQuantity: string;
  minimumQuantity: string;
  unit: string;
  taxRateId: string;
  priceIncludesTax: boolean;
};

type NamedEntity = "category" | "brand";

const emptyForm: ProductFormState = {
  name: "",
  sku: "",
  barcode: "",
  description: "",
  categoryId: "",
  brandId: "",
  cost: "0",
  price: "",
  initialQuantity: "0",
  minimumQuantity: "0",
  unit: "pieza",
  taxRateId: "",
  priceIncludesTax: true,
};

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

function currencyToCents(value: string): number {
  return Math.round(Number(value.replace(",", ".")) * 100);
}

function centsToInput(value: number | null): string {
  return value === null ? "" : (value / 100).toFixed(2);
}

function quantityToInput(value: number): string {
  return String(value);
}

function formatCurrency(cents: number | null): string {
  if (cents === null) return "—";
  return formatAmount(cents / 100);
}

function formatQuantity(value: number): string {
  return new Intl.NumberFormat("es-MX", { maximumFractionDigits: 4 }).format(value);
}

function productToForm(product: ProductRecord): ProductFormState {
  return {
    name: product.name,
    sku: product.sku,
    barcode: product.barcode ?? "",
    description: product.description ?? "",
    categoryId: product.categoryId ?? "",
    brandId: product.brandId ?? "",
    cost: centsToInput(product.costCents),
    price: centsToInput(product.priceCents),
    initialQuantity: "0",
    minimumQuantity: quantityToInput(product.minimumQuantity),
    unit: product.unit,
    taxRateId: product.taxRateId ?? "",
    priceIncludesTax: product.priceIncludesTax,
  };
}

function makeProductDraft(values: ProductFormState): ProductDraft {
  return {
    name: values.name.trim(),
    sku: values.sku.trim(),
    barcode: values.barcode.trim() || null,
    description: values.description.trim() || null,
    categoryId: values.categoryId || null,
    brandId: values.brandId || null,
    costCents: currencyToCents(values.cost),
    priceCents: currencyToCents(values.price),
    taxRateId: values.taxRateId,
    priceIncludesTax: values.priceIncludesTax,
    unit: values.unit.trim(),
    minimumQuantity: Number(values.minimumQuantity),
  };
}

export function Products() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const [products, setProducts] = React.useState<ProductRecord[]>([]);
  const [categories, setCategories] = React.useState<ProductOption[]>([]);
  const [brands, setBrands] = React.useState<ProductOption[]>([]);
  const [settings, setSettings] = React.useState<ProductSettings | null>(null);
  const [search, setSearch] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("");
  const [includeInactive, setIncludeInactive] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [catalogError, setCatalogError] = React.useState<string | null>(null);
  const [settingsError, setSettingsError] = React.useState<string | null>(null);
  const [productDialogOpen, setProductDialogOpen] = React.useState(false);
  const [editingProduct, setEditingProduct] = React.useState<ProductRecord | null>(null);
  const [form, setForm] = React.useState<ProductFormState>(emptyForm);
  const [entityDialog, setEntityDialog] = React.useState<NamedEntity | null>(null);
  const [entityName, setEntityName] = React.useState("");
  const [savingEntity, setSavingEntity] = React.useState(false);

  React.useEffect(() => {
    if (!sessionToken) {
      setCatalogError("Inicia sesión para consultar el catálogo.");
      setLoading(false);
      return;
    }

    let active = true;
    Promise.all([
      listProductCategories(sessionToken),
      listProductBrands(sessionToken),
      getProductSettings(sessionToken),
    ])
      .then(([loadedCategories, loadedBrands, loadedSettings]) => {
        if (!active) return;
        setCategories(loadedCategories);
        setBrands(loadedBrands);
        setSettings(loadedSettings);
        setSettingsError(null);
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        const message = getErrorMessage(loadError);
        setSettingsError(message);
        toast.error("No se pudo cargar la configuración del catálogo", { description: message });
      });

    return () => {
      active = false;
    };
  }, [sessionToken]);

  React.useEffect(() => {
    if (!sessionToken) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      setLoading(true);
      listProducts(sessionToken, search.trim(), includeInactive)
        .then((loadedProducts) => {
          if (!active) return;
          setProducts(loadedProducts);
          setCatalogError(null);
        })
        .catch((loadError: unknown) => {
          if (!active) return;
          const message = getErrorMessage(loadError);
          setCatalogError(message);
          toast.error("No se pudieron cargar los productos", { description: message });
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [sessionToken, search, includeInactive]);

  const visibleProducts = products.filter((product) =>
    categoryFilter ? product.categoryId === categoryFilter : true,
  );

  function openNewProduct() {
    const defaultTaxRate = settings?.taxRates.find(
      (rate) => rate.rateBasisPoints === settings.defaultTaxRateBasisPoints && !rate.isExempt,
    ) ?? settings?.taxRates[0];
    setEditingProduct(null);
    setForm({
      ...emptyForm,
      categoryId: categories[0]?.id ?? "",
      taxRateId: defaultTaxRate?.id ?? "",
      priceIncludesTax: settings?.pricesIncludeTax ?? true,
    });
    setProductDialogOpen(true);
  }

  function openEditProduct(product: ProductRecord) {
    setEditingProduct(product);
    setForm(productToForm(product));
    setProductDialogOpen(true);
  }

  async function reloadProducts() {
    if (!sessionToken) return;
    setProducts(await listProducts(sessionToken, search.trim(), includeInactive));
  }

  async function handleSaveProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken) return;

    const result = productFormSchema.safeParse(form);
    if (!result.success) {
      toast.error(result.error.issues[0]?.message ?? "Revisa los datos del producto.");
      return;
    }
    if (!Number.isSafeInteger(currencyToCents(form.cost)) || !Number.isSafeInteger(currencyToCents(form.price))) {
      toast.error("El costo o el precio están fuera del rango permitido.");
      return;
    }

    setSaving(true);
    try {
      const draft = makeProductDraft(form);
      if (editingProduct) {
        await updateProduct(sessionToken, editingProduct.id, draft);
        toast.success("Producto actualizado");
      } else {
        await createProduct(sessionToken, draft, Number(form.initialQuantity));
        toast.success("Producto registrado");
      }
      setProductDialogOpen(false);
    } catch (saveError: unknown) {
      const message = getErrorMessage(saveError);
      toast.error("No se pudo guardar el producto", { description: message });
      return;
    } finally {
      setSaving(false);
    }
    try {
      await reloadProducts();
    } catch (refreshError: unknown) {
      toast.error("El producto se guardó, pero no se pudo actualizar la lista", {
        description: getErrorMessage(refreshError),
      });
    }
  }

  async function handleDeactivate(product: ProductRecord) {
    if (!sessionToken || !window.confirm(`¿Desactivar "${product.name}"?`)) return;
    try {
      await deactivateProduct(sessionToken, product.id);
      toast.success("Producto desactivado");
    } catch (deactivateError: unknown) {
      const message = getErrorMessage(deactivateError);
      toast.error("No se pudo desactivar el producto", { description: message });
      return;
    }
    try {
      await reloadProducts();
    } catch (refreshError: unknown) {
      toast.error("El producto se desactivó, pero no se pudo actualizar la lista", {
        description: getErrorMessage(refreshError),
      });
    }
  }

  async function handleCreateEntity(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken || !entityDialog) return;
    const name = entityName.trim();
    if (!name) {
      toast.error("Escribe un nombre.");
      return;
    }

    setSavingEntity(true);
    try {
      let entity: ProductOption;
      if (entityDialog === "category") {
        entity = await createProductCategory(sessionToken, name);
        setCategories((current) => [...current, entity]);
        setForm((current) => ({ ...current, categoryId: entity.id }));
      } else {
        entity = await createProductBrand(sessionToken, name);
        setBrands((current) => [...current, entity]);
        setForm((current) => ({ ...current, brandId: entity.id }));
      }
      toast.success(entityDialog === "category" ? "Categoría creada" : "Marca creada");
      setEntityDialog(null);
      setEntityName("");
    } catch (createError: unknown) {
      const message = getErrorMessage(createError);
      toast.error("No se pudo crear el registro", { description: message });
    } finally {
      setSavingEntity(false);
    }
  }

  const categoryName = (product: ProductRecord) => product.categoryName || "Sin categoría";

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Productos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Administra el catálogo, precios y existencias desde tu base de datos local.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setEntityDialog("category"); setEntityName(""); }}>
              <Tag className="mr-2 h-4 w-4" />
              Nueva categoría
            </Button>
            <Button variant="outline" onClick={() => { setEntityDialog("brand"); setEntityName(""); }}>
              <Building2 className="mr-2 h-4 w-4" />
              Nueva marca
            </Button>
            <Button onClick={openNewProduct} disabled={!settings}>
              <Plus className="mr-2 h-4 w-4" />
              Nuevo producto
            </Button>
        </div>
      </div>

      {(catalogError || settingsError) && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {catalogError || settingsError}
        </div>
      )}

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Package className="h-5 w-5 text-primary" />
              Catálogo de productos
              <Badge variant="secondary">{visibleProducts.length}</Badge>
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-52 flex-1 sm:flex-initial">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar nombre, SKU o código"
                  className="pl-9"
                  aria-label="Buscar productos"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                aria-label="Filtrar por categoría"
              >
                <option value="">Todas las categorías</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
              <label className="flex items-center gap-2 px-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(event) => setIncludeInactive(event.target.checked)}
                  className="accent-primary"
                />
                Inactivos
              </label>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-3 font-medium">Producto</th>
                  <th className="px-3 py-3 font-medium">SKU / Código</th>
                  <th className="px-3 py-3 font-medium">Categoría</th>
                  <th className="px-3 py-3 text-right font-medium">Costo</th>
                  <th className="px-3 py-3 text-right font-medium">Precio</th>
                  <th className="px-3 py-3 text-right font-medium">Existencia</th>
                  <th className="px-3 py-3 font-medium">Estado</th>
                  <th className="px-3 py-3 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-muted-foreground">
                      <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                      Cargando productos…
                    </td>
                  </tr>
                ) : visibleProducts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-muted-foreground">
                      {search || categoryFilter ? "No hay productos que coincidan con la búsqueda." : "Aún no hay productos registrados."}
                    </td>
                  </tr>
                ) : visibleProducts.map((product) => (
                  <tr key={product.id} className="transition-colors hover:bg-muted/40">
                    <td className="px-3 py-3">
                      <div className="font-medium">{product.name}</div>
                      <div className="text-xs text-muted-foreground">{product.brandName || "Sin marca"} · {product.unit}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div>{product.sku}</div>
                      <div className="text-xs text-muted-foreground">{product.barcode || "Sin código de barras"}</div>
                    </td>
                    <td className="px-3 py-3">{categoryName(product)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatCurrency(product.costCents)}</td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums">{formatCurrency(product.priceCents)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {settings?.inventoryTrackingEnabled ? `${formatQuantity(product.quantity)} ${product.unit}` : "Sin seguimiento"}
                      {settings?.inventoryTrackingEnabled && product.quantity <= product.minimumQuantity && product.active && (
                        <div className="text-xs text-amber-600">Mínimo: {formatQuantity(product.minimumQuantity)}</div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <Badge variant={!product.active ? "secondary" : product.quantity <= product.minimumQuantity ? "destructive" : "success"}>
                        {!product.active ? "Inactivo" : product.quantity <= product.minimumQuantity ? "Stock bajo" : "Activo"}
                      </Badge>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Editar ${product.name}`}
                          onClick={() => openEditProduct(product)}
                          disabled={!product.active}
                        >
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Desactivar ${product.name}`}
                          onClick={() => void handleDeactivate(product)}
                          disabled={!product.active}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={productDialogOpen} onOpenChange={setProductDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingProduct ? "Editar producto" : "Registrar producto"}</DialogTitle>
            <DialogDescription>
              Los cambios se guardan en la base de datos local y se validan en el backend.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveProduct} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="product-name">Nombre</Label>
                <Input id="product-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength={160} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="product-sku">SKU</Label>
                <Input id="product-sku" value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} maxLength={64} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="product-barcode">Código de barras</Label>
                <Input id="product-barcode" value={form.barcode} onChange={(event) => setForm({ ...form, barcode: event.target.value })} maxLength={128} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="product-category">Categoría</Label>
                <select id="product-category" value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Seleccionar categoría</option>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="product-brand">Marca</Label>
                <select id="product-brand" value={form.brandId} onChange={(event) => setForm({ ...form, brandId: event.target.value })} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Sin marca</option>
                  {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
                </select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="product-description">Descripción</Label>
                <Input id="product-description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={1000} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="product-cost">Costo (MXN)</Label>
                <Input id="product-cost" type="number" min="0" step="0.01" value={form.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="product-price">Precio de venta (MXN)</Label>
                <Input id="product-price" type="number" min="0" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} required />
              </div>
              {settings?.inventoryTrackingEnabled && !editingProduct && (
                <div className="space-y-2">
                  <Label htmlFor="product-initial-quantity">Existencia inicial</Label>
                  <Input id="product-initial-quantity" type="number" min="0" step="0.0001" value={form.initialQuantity} onChange={(event) => setForm({ ...form, initialQuantity: event.target.value })} required />
                </div>
              )}
              {settings?.inventoryTrackingEnabled && (
                <div className="space-y-2">
                  <Label htmlFor="product-minimum-quantity">Stock mínimo</Label>
                  <Input id="product-minimum-quantity" type="number" min="0" step="0.0001" value={form.minimumQuantity} onChange={(event) => setForm({ ...form, minimumQuantity: event.target.value })} required />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="product-unit">Unidad</Label>
                <Input id="product-unit" value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} maxLength={32} required />
              </div>
              {settings?.taxesEnabled && (
                <div className="space-y-2">
                  <Label htmlFor="product-tax-rate">Impuesto</Label>
                  <select id="product-tax-rate" value={form.taxRateId} onChange={(event) => setForm({ ...form, taxRateId: event.target.value })} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                    <option value="">Seleccionar impuesto</option>
                    {settings.taxRates.map((rate) => (
                      <option key={rate.id} value={rate.id}>
                        {rate.name} {rate.isExempt ? "(exento)" : `(${(rate.rateBasisPoints / 100).toFixed(2)}%)`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {settings?.taxesEnabled && (
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input type="checkbox" checked={form.priceIncludesTax} onChange={(event) => setForm({ ...form, priceIncludesTax: event.target.checked })} className="accent-primary" />
                  El precio incluye impuestos
                </label>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setProductDialogOpen(false)} disabled={saving}>Cancelar</Button>
              <Button type="submit" disabled={saving || !sessionToken}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingProduct ? "Guardar cambios" : "Registrar producto"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={entityDialog !== null} onOpenChange={(open) => { if (!open) setEntityDialog(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{entityDialog === "category" ? "Nueva categoría" : "Nueva marca"}</DialogTitle>
            <DialogDescription>El registro se guardará en el catálogo local.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateEntity} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-entity-name">Nombre</Label>
              <Input id="new-entity-name" value={entityName} onChange={(event) => setEntityName(event.target.value)} maxLength={100} required autoFocus />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEntityDialog(null)} disabled={savingEntity}>Cancelar</Button>
              <Button type="submit" disabled={savingEntity || !sessionToken}>
                {savingEntity && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Crear
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
