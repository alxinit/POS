import * as React from "react";
import { z } from "zod";
import { Edit2, History, Loader2, Plus, Printer, Search, UserRound, UserRoundX } from "lucide-react";
import { toast } from "sonner";
import { createCustomer, deactivateCustomer, listCustomerSales, listCustomers, updateCustomer, type CustomerRecord, type CustomerRequest } from "@/services/customer-service";
import type { SaleRecord } from "@/services/sales-service";
import { ReceiptTicket } from "@/modules/sales/receipt-ticket";
import { useAuthStore } from "@/stores/auth-store";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const customerSchema = z.object({
  name: z.string().trim().min(1, "Escribe el nombre del cliente.").max(160, "El nombre admite hasta 160 caracteres."),
  email: z.union([z.literal(""), z.string().trim().email("Escribe un correo válido.").max(254)]),
  phone: z.string().trim().max(40, "El teléfono admite hasta 40 caracteres."),
  address: z.string().trim().max(300, "El domicilio admite hasta 300 caracteres."),
  taxId: z.string().trim().max(32, "La identificación fiscal admite hasta 32 caracteres."),
  notes: z.string().trim().max(2000, "Las notas admiten hasta 2000 caracteres."),
});

type CustomerFormValues = z.infer<typeof customerSchema>;
const emptyForm: CustomerFormValues = { name: "", email: "", phone: "", address: "", taxId: "", notes: "" };
const paymentLabels = { cash: "Efectivo", card: "Tarjeta", transfer: "Transferencia" } as const;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

export function Customers() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const [customers, setCustomers] = React.useState<CustomerRecord[]>([]);
  const [search, setSearch] = React.useState("");
  const [includeInactive, setIncludeInactive] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingCustomer, setEditingCustomer] = React.useState<CustomerRecord | null>(null);
  const [values, setValues] = React.useState<CustomerFormValues>(emptyForm);
  const [errors, setErrors] = React.useState<Partial<Record<keyof CustomerFormValues, string>>>({});
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [historyCustomer, setHistoryCustomer] = React.useState<CustomerRecord | null>(null);
  const [customerSales, setCustomerSales] = React.useState<SaleRecord[]>([]);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [selectedSale, setSelectedSale] = React.useState<SaleRecord | null>(null);
  const [receiptWidth, setReceiptWidth] = React.useState<58 | 80>(80);

  React.useEffect(() => {
    if (!sessionToken) {
      setLoadError("Inicia sesión para consultar los clientes.");
      setLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      listCustomers(sessionToken, search.trim(), includeInactive)
        .then((records) => {
          if (!active) return;
          setCustomers(records);
          setLoadError(null);
        })
        .catch((error: unknown) => {
          if (!active) return;
          const message = errorMessage(error);
          setLoadError(message);
          toast.error("No se pudo cargar el directorio de clientes", { description: message });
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
    setEditingCustomer(null);
    setValues(emptyForm);
    setErrors({});
    setDialogOpen(true);
  }

  function openEditDialog(customer: CustomerRecord) {
    setEditingCustomer(customer);
    setValues({
      name: customer.name,
      email: customer.email ?? "",
      phone: customer.phone ?? "",
      address: customer.address ?? "",
      taxId: customer.taxId ?? "",
      notes: customer.notes ?? "",
    });
    setErrors({});
    setDialogOpen(true);
  }

  function updateField(field: keyof CustomerFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken) return;
    const parsed = customerSchema.safeParse(values);
    if (!parsed.success) {
      const nextErrors: Partial<Record<keyof CustomerFormValues, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof CustomerFormValues | undefined;
        if (field && !nextErrors[field]) nextErrors[field] = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    const request: CustomerRequest = {
      ...parsed.data,
      email: parsed.data.email || null,
      phone: parsed.data.phone || null,
      address: parsed.data.address || null,
      taxId: parsed.data.taxId || null,
      notes: parsed.data.notes || null,
    };
    setSaving(true);
    try {
      const saved = editingCustomer
        ? await updateCustomer(sessionToken, editingCustomer.id, request)
        : await createCustomer(sessionToken, request);
      setDialogOpen(false);
      toast.success(editingCustomer ? "Cliente actualizado" : "Cliente registrado");
      try {
        setCustomers(await listCustomers(sessionToken, search.trim(), includeInactive));
        setLoadError(null);
      } catch (refreshError: unknown) {
        const message = errorMessage(refreshError);
        setLoadError(message);
        toast.error("El cliente se guardó, pero no se pudo actualizar la lista", { description: message });
      }
    } catch (error: unknown) {
      const message = errorMessage(error);
      toast.error("No se pudo guardar el cliente", { description: message });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(customer: CustomerRecord) {
    if (!sessionToken || !window.confirm(`¿Desactivar a ${customer.name}?`)) return;
    try {
      await deactivateCustomer(sessionToken, customer.id);
      setCustomers((current) => includeInactive
        ? current.map((record) => record.id === customer.id ? { ...record, active: false } : record)
        : current.filter((record) => record.id !== customer.id));
      toast.success("Cliente desactivado");
    } catch (error: unknown) {
      toast.error("No se pudo desactivar el cliente", { description: errorMessage(error) });
    }
  }

  async function handleShowHistory(customer: CustomerRecord) {
    if (!sessionToken) return;
    setHistoryCustomer(customer);
    setCustomerSales([]);
    setHistoryLoading(true);
    try {
      setCustomerSales(await listCustomerSales(sessionToken, customer.id));
    } catch (error: unknown) {
      toast.error("No se pudo cargar el historial de compras", { description: errorMessage(error) });
    } finally {
      setHistoryLoading(false);
    }
  }

  const fieldError = (field: keyof CustomerFormValues) => errors[field]
    ? <span role="alert" className="text-xs text-destructive">{errors[field]}</span>
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Clientes</h1>
          <p className="mt-1 text-sm text-muted-foreground">Administra contactos y consulta sus compras registradas.</p>
        </div>
        <Button onClick={openCreateDialog}><Plus className="mr-2 h-4 w-4" /> Nuevo cliente</Button>
      </div>

      {loadError && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">{loadError}</div>}

      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-lg">
            <UserRound className="h-5 w-5 text-primary" />
            Directorio
            <Badge variant="secondary">{customers.length}</Badge>
          </CardTitle>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nombre, correo, teléfono, RFC" className="pl-9" aria-label="Buscar clientes" />
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />
              Incluir inactivos
            </label>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando clientes…
            </div>
          ) : customers.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              {search ? "No hay clientes que coincidan con la búsqueda." : "Todavía no hay clientes registrados."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-3 font-medium">Cliente</th>
                    <th className="px-3 py-3 font-medium">Contacto</th>
                    <th className="px-3 py-3 font-medium">Compras</th>
                    <th className="px-3 py-3 font-medium">Alta</th>
                    <th className="px-3 py-3 font-medium">Estado</th>
                    <th className="px-3 py-3 text-right font-medium">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {customers.map((customer) => (
                    <tr key={customer.id} className="transition-colors hover:bg-muted/40">
                      <td className="px-3 py-3">
                        <div className="font-medium">{customer.name}</div>
                        {customer.taxId && <div className="text-xs text-muted-foreground">RFC / ID: {customer.taxId}</div>}
                        {customer.notes && <div className="max-w-56 truncate text-xs text-muted-foreground" title={customer.notes}>{customer.notes}</div>}
                      </td>
                      <td className="px-3 py-3">
                        <div>{customer.email || "—"}</div>
                        <div className="text-xs text-muted-foreground">{customer.phone || "Sin teléfono"}</div>
                        {customer.address && <div className="max-w-56 truncate text-xs text-muted-foreground" title={customer.address}>{customer.address}</div>}
                      </td>
                      <td className="px-3 py-3">
                        <div>{customer.purchaseCount} ventas</div>
                        <div className="text-xs text-muted-foreground">{formatCurrency(customer.lifetimeSpentCents / 100)}</div>
                      </td>
                      <td className="px-3 py-3 text-muted-foreground">{formatDateTime(customer.createdAt)}</td>
                      <td className="px-3 py-3"><Badge variant={customer.active ? "success" : "secondary"}>{customer.active ? "Activo" : "Inactivo"}</Badge></td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" size="sm" onClick={() => void handleShowHistory(customer)} aria-label={`Historial de compras de ${customer.name}`}>
                            <History className="h-4 w-4" />
                          </Button>
                          {customer.active && (
                            <Button variant="outline" size="sm" onClick={() => openEditDialog(customer)} aria-label={`Editar a ${customer.name}`}>
                              <Edit2 className="h-4 w-4" />
                            </Button>
                          )}
                          {customer.active && (
                            <Button variant="outline" size="sm" onClick={() => void handleDeactivate(customer)} aria-label={`Desactivar a ${customer.name}`}>
                              <UserRoundX className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-muted-foreground">Se muestran hasta 500 clientes. El importe y número de compras consideran ventas completadas.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={historyCustomer !== null} onOpenChange={(open) => { if (!open) setHistoryCustomer(null); }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Compras de {historyCustomer?.name}</DialogTitle>
            <DialogDescription>Se muestran hasta las 100 ventas completadas más recientes de este cliente.</DialogDescription>
          </DialogHeader>
          {historyLoading ? (
            <div className="flex min-h-32 items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando compras…
            </div>
          ) : customerSales.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Este cliente todavía no tiene ventas asociadas.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-3 font-medium">Fecha / folio</th>
                    <th className="px-3 py-3 font-medium">Pago</th>
                    <th className="px-3 py-3 text-right font-medium">Total</th>
                    <th className="px-3 py-3 text-right font-medium">Ticket</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {customerSales.map((sale) => (
                    <tr key={sale.id}>
                      <td className="px-3 py-3">
                        <div>{formatDateTime(sale.createdAt)}</div>
                        <div className="font-mono text-xs text-muted-foreground">{sale.receiptNumber}</div>
                      </td>
                      <td className="px-3 py-3">{sale.payments.map((payment) => paymentLabels[payment.method]).join(" + ")}</td>
                      <td className="px-3 py-3 text-right font-medium">{formatCurrency(sale.totalCents / 100)}</td>
                      <td className="px-3 py-3 text-right">
                        <Button variant="outline" size="sm" onClick={() => setSelectedSale(sale)} aria-label={`Abrir ticket ${sale.receiptNumber}`}>
                          <Printer className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setHistoryCustomer(null)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selectedSale !== null} onOpenChange={(open) => { if (!open) setSelectedSale(null); }}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Ticket de compra</DialogTitle>
            <DialogDescription>{selectedSale?.receiptNumber} · {selectedSale ? formatDateTime(selectedSale.createdAt) : ""}</DialogDescription>
          </DialogHeader>
          {selectedSale && (
            <>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="customer-receipt-width">Ancho del ticket</Label>
                <select id="customer-receipt-width" value={receiptWidth} onChange={(event) => setReceiptWidth(Number(event.target.value) as 58 | 80)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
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

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingCustomer ? "Editar cliente" : "Registrar cliente"}</DialogTitle>
            <DialogDescription>Los campos de contacto son opcionales; el nombre es obligatorio.</DialogDescription>
          </DialogHeader>
          <form id="customer-form" onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="customer-name">Nombre *</Label>
              <Input id="customer-name" value={values.name} onChange={(event) => updateField("name", event.target.value)} maxLength={160} autoFocus />
              {fieldError("name")}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="customer-email">Correo</Label>
                <Input id="customer-email" type="email" value={values.email} onChange={(event) => updateField("email", event.target.value)} maxLength={254} />
                {fieldError("email")}
              </div>
              <div className="space-y-2">
                <Label htmlFor="customer-phone">Teléfono</Label>
                <Input id="customer-phone" value={values.phone} onChange={(event) => updateField("phone", event.target.value)} maxLength={40} />
                {fieldError("phone")}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="customer-address">Domicilio</Label>
              <Input id="customer-address" value={values.address} onChange={(event) => updateField("address", event.target.value)} maxLength={300} />
              {fieldError("address")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="customer-tax-id">Identificación fiscal</Label>
              <Input id="customer-tax-id" value={values.taxId} onChange={(event) => updateField("taxId", event.target.value)} maxLength={32} />
              {fieldError("taxId")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="customer-notes">Notas</Label>
              <textarea id="customer-notes" value={values.notes} onChange={(event) => updateField("notes", event.target.value)} maxLength={2000} rows={3} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              {fieldError("notes")}
            </div>
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="customer-form" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingCustomer ? "Guardar cambios" : "Registrar cliente"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
