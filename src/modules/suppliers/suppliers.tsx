import * as React from "react";
import { z } from "zod";
import { Edit2, Loader2, Plus, Search, Truck, UserRoundX } from "lucide-react";
import { toast } from "sonner";
import { createSupplier, deactivateSupplier, listSuppliers, updateSupplier, type SupplierRecord, type SupplierRequest } from "@/services/supplier-service";
import { useAuthStore } from "@/stores/auth-store";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const supplierSchema = z.object({
  name: z.string().trim().min(1, "Escribe la razón social o nombre.").max(160, "El nombre admite hasta 160 caracteres."),
  email: z.union([z.literal(""), z.string().trim().email("Escribe un correo válido.").max(254)]),
  phone: z.string().trim().max(40, "El teléfono admite hasta 40 caracteres."),
  taxId: z.string().trim().max(32, "La identificación fiscal admite hasta 32 caracteres."),
  address: z.string().trim().max(300, "El domicilio admite hasta 300 caracteres."),
  notes: z.string().trim().max(2000, "Las notas admiten hasta 2000 caracteres."),
});

type SupplierFormValues = z.infer<typeof supplierSchema>;
const emptyForm: SupplierFormValues = { name: "", email: "", phone: "", taxId: "", address: "", notes: "" };

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

export function Suppliers() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const [suppliers, setSuppliers] = React.useState<SupplierRecord[]>([]);
  const [search, setSearch] = React.useState("");
  const [includeInactive, setIncludeInactive] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingSupplier, setEditingSupplier] = React.useState<SupplierRecord | null>(null);
  const [values, setValues] = React.useState<SupplierFormValues>(emptyForm);
  const [errors, setErrors] = React.useState<Partial<Record<keyof SupplierFormValues, string>>>({});
  const [loadError, setLoadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!sessionToken) {
      setLoadError("Inicia sesión para consultar los proveedores.");
      setLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      listSuppliers(sessionToken, search.trim(), includeInactive)
        .then((records) => {
          if (!active) return;
          setSuppliers(records);
          setLoadError(null);
        })
        .catch((error: unknown) => {
          if (!active) return;
          const message = errorMessage(error);
          setLoadError(message);
          toast.error("No se pudo cargar el directorio de proveedores", { description: message });
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [sessionToken, search, includeInactive]);

  function openCreateDialog() {
    setEditingSupplier(null);
    setValues(emptyForm);
    setErrors({});
    setDialogOpen(true);
  }

  function openEditDialog(supplier: SupplierRecord) {
    setEditingSupplier(supplier);
    setValues({
      name: supplier.name,
      email: supplier.email ?? "",
      phone: supplier.phone ?? "",
      taxId: supplier.taxId ?? "",
      address: supplier.address ?? "",
      notes: supplier.notes ?? "",
    });
    setErrors({});
    setDialogOpen(true);
  }

  function updateField(field: keyof SupplierFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken) return;
    const parsed = supplierSchema.safeParse(values);
    if (!parsed.success) {
      const nextErrors: Partial<Record<keyof SupplierFormValues, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof SupplierFormValues | undefined;
        if (field && !nextErrors[field]) nextErrors[field] = issue.message;
      }
      setErrors(nextErrors);
      return;
    }
    const request: SupplierRequest = {
      ...parsed.data,
      email: parsed.data.email || null,
      phone: parsed.data.phone || null,
      taxId: parsed.data.taxId || null,
      address: parsed.data.address || null,
      notes: parsed.data.notes || null,
    };
    setSaving(true);
    try {
      await (editingSupplier
        ? updateSupplier(sessionToken, editingSupplier.id, request)
        : createSupplier(sessionToken, request));
      setDialogOpen(false);
      toast.success(editingSupplier ? "Proveedor actualizado" : "Proveedor registrado");
      try {
        setSuppliers(await listSuppliers(sessionToken, search.trim(), includeInactive));
        setLoadError(null);
      } catch (refreshError: unknown) {
        const message = errorMessage(refreshError);
        setLoadError(message);
        toast.error("El proveedor se guardó, pero no se pudo actualizar la lista", { description: message });
      }
    } catch (error: unknown) {
      toast.error("No se pudo guardar el proveedor", { description: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(supplier: SupplierRecord) {
    if (!sessionToken || !window.confirm(`¿Desactivar a ${supplier.name}?`)) return;
    try {
      await deactivateSupplier(sessionToken, supplier.id);
      setSuppliers((current) => includeInactive
        ? current.map((record) => record.id === supplier.id ? { ...record, active: false } : record)
        : current.filter((record) => record.id !== supplier.id));
      toast.success("Proveedor desactivado");
    } catch (error: unknown) {
      toast.error("No se pudo desactivar el proveedor", { description: errorMessage(error) });
    }
  }

  const fieldError = (field: keyof SupplierFormValues) => errors[field]
    ? <span role="alert" className="text-xs text-destructive">{errors[field]}</span>
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Proveedores</h1>
          <p className="mt-1 text-sm text-muted-foreground">Administra contactos y consulta el total de compras recibidas.</p>
        </div>
        <Button onClick={openCreateDialog}><Plus className="mr-2 h-4 w-4" /> Nuevo proveedor</Button>
      </div>

      {loadError && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">{loadError}</div>}

      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Truck className="h-5 w-5 text-primary" /> Directorio <Badge variant="secondary">{suppliers.length}</Badge>
          </CardTitle>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nombre, correo, teléfono, RFC" className="pl-9" aria-label="Buscar proveedores" />
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />
              Incluir inactivos
            </label>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando proveedores…</div>
          ) : suppliers.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">{search ? "No hay proveedores que coincidan." : "Todavía no hay proveedores registrados."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-3 font-medium">Proveedor</th><th className="px-3 py-3 font-medium">Contacto</th>
                  <th className="px-3 py-3 font-medium">Compras recibidas</th><th className="px-3 py-3 font-medium">Alta</th>
                  <th className="px-3 py-3 font-medium">Estado</th><th className="px-3 py-3 text-right font-medium">Acciones</th>
                </tr></thead>
                <tbody className="divide-y">
                  {suppliers.map((supplier) => (
                    <tr key={supplier.id} className="hover:bg-muted/40">
                      <td className="px-3 py-3">
                        <div className="font-medium">{supplier.name}</div>
                        {supplier.taxId && <div className="text-xs text-muted-foreground">RFC / ID: {supplier.taxId}</div>}
                        {supplier.notes && <div className="max-w-56 truncate text-xs text-muted-foreground" title={supplier.notes}>{supplier.notes}</div>}
                      </td>
                      <td className="px-3 py-3">
                        <div>{supplier.email || "—"}</div><div className="text-xs text-muted-foreground">{supplier.phone || "Sin teléfono"}</div>
                        {supplier.address && <div className="max-w-56 truncate text-xs text-muted-foreground" title={supplier.address}>{supplier.address}</div>}
                      </td>
                      <td className="px-3 py-3"><div>{supplier.purchaseCount} compras</div><div className="text-xs text-muted-foreground">{formatCurrency(supplier.totalPurchaseCents / 100)}</div></td>
                      <td className="px-3 py-3 text-muted-foreground">{formatDateTime(supplier.createdAt)}</td>
                      <td className="px-3 py-3"><Badge variant={supplier.active ? "success" : "secondary"}>{supplier.active ? "Activo" : "Inactivo"}</Badge></td>
                      <td className="px-3 py-3 text-right">
                        {supplier.active && (
                          <div className="flex justify-end gap-2">
                            <Button variant="outline" size="sm" onClick={() => openEditDialog(supplier)} aria-label={`Editar a ${supplier.name}`}><Edit2 className="h-4 w-4" /></Button>
                            <Button variant="outline" size="sm" onClick={() => void handleDeactivate(supplier)} aria-label={`Desactivar a ${supplier.name}`}><UserRoundX className="h-4 w-4 text-destructive" /></Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-muted-foreground">Se muestran hasta 500 proveedores. El total sólo incluye compras recibidas.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingSupplier ? "Editar proveedor" : "Registrar proveedor"}</DialogTitle>
            <DialogDescription>Registra los datos comerciales y de contacto de tu proveedor.</DialogDescription>
          </DialogHeader>
          <form id="supplier-form" onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="supplier-name">Razón social o nombre *</Label>
              <Input id="supplier-name" value={values.name} onChange={(event) => updateField("name", event.target.value)} maxLength={160} autoFocus />
              {fieldError("name")}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="supplier-email">Correo</Label><Input id="supplier-email" type="email" value={values.email} onChange={(event) => updateField("email", event.target.value)} maxLength={254} />{fieldError("email")}</div>
              <div className="space-y-2"><Label htmlFor="supplier-phone">Teléfono</Label><Input id="supplier-phone" value={values.phone} onChange={(event) => updateField("phone", event.target.value)} maxLength={40} />{fieldError("phone")}</div>
            </div>
            <div className="space-y-2"><Label htmlFor="supplier-tax-id">Identificación fiscal</Label><Input id="supplier-tax-id" value={values.taxId} onChange={(event) => updateField("taxId", event.target.value)} maxLength={32} />{fieldError("taxId")}</div>
            <div className="space-y-2"><Label htmlFor="supplier-address">Domicilio</Label><Input id="supplier-address" value={values.address} onChange={(event) => updateField("address", event.target.value)} maxLength={300} />{fieldError("address")}</div>
            <div className="space-y-2">
              <Label htmlFor="supplier-notes">Notas</Label>
              <textarea id="supplier-notes" value={values.notes} onChange={(event) => updateField("notes", event.target.value)} maxLength={2000} rows={3} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              {fieldError("notes")}
            </div>
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="supplier-form" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingSupplier ? "Guardar cambios" : "Registrar proveedor"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
