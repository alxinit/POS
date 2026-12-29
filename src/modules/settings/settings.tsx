import * as React from "react";
import { z } from "zod";
import { Boxes, Building2, Download, HardDrive, Loader2, ReceiptText, RotateCcw, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getBusinessSettings, updateBusinessSettings, type SettingsRecord } from "@/services/settings-service";
import { createBackup, listBackups, restoreBackup, type BackupRecord } from "@/services/backup-service";
import { useAuthStore } from "@/stores/auth-store";
import { useCurrencyStore } from "@/stores/currency-store";
import { formatDateTime } from "@/lib/utils";
import { isValidReceiptLogoDataUri } from "@/lib/receipt-logo";
import { ReceiptLogoPicker } from "@/components/settings/receipt-logo-picker";

const optionalText = (max: number) => z.string().trim().max(max).nullable();
const settingsSchema = z.object({
  business: z.object({
    commercialName: z.string().trim().min(1).max(120),
    legalName: optionalText(180),
    taxId: optionalText(32),
    phone: optionalText(32),
    email: z.string().trim().max(254).nullable().refine((email) => {
      if (!email) return true;
      const [local, domain] = email.split("@");
      return email.split("@").length === 2
        && Boolean(local)
        && Boolean(domain?.includes("."))
        && !/\s/.test(email);
    }, "El correo del negocio no es válido."),
    address: optionalText(240),
    postalCode: optionalText(16),
    city: optionalText(100),
    state: optionalText(100),
    countryCode: z.string().trim().regex(/^[A-Za-z]{2}$/),
  }),
  tax: z.object({
    countryCode: z.string().trim().regex(/^[A-Za-z]{2}$/),
    currencyCode: z.string().trim().regex(/^[A-Za-z]{3}$/).refine((currencyCode) => {
      try {
        new Intl.NumberFormat("es-MX", { style: "currency", currency: currencyCode }).format(0);
        return true;
      } catch {
        return false;
      }
    }, "Usa un código de moneda ISO 4217 reconocido."),
    taxesEnabled: z.boolean(),
    pricesIncludeTax: z.boolean(),
    defaultTaxRateBasisPoints: z.number().int().min(0).max(10000),
  }),
  inventory: z.object({
    trackingEnabled: z.boolean(),
    defaultUnit: z.string().trim().min(1).max(32),
    lowStockAlertsEnabled: z.boolean(),
    allowNegativeStock: z.boolean(),
    barcodeFormat: z.enum(["EAN-13", "UPC-A", "Code 128", "Otro"]),
  }),
  receipt: z.object({
    logoPath: optionalText(512),
    logoDataUri: z.string().nullable().refine((value) => value === null || isValidReceiptLogoDataUri(value), "El logotipo del ticket no es válido."),
    headerMessage: optionalText(120),
    footerMessage: optionalText(240),
    paperWidthMm: z.union([z.literal(58), z.literal(80)]),
    printerName: optionalText(128),
    autoPrint: z.boolean(),
  }),
});

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : String(error);
}

function trimNullable(value: string | null): string | null {
  const normalized = value?.trim() ?? "";
  return normalized || null;
}

function Field({ id, label, value, onChange, type = "text", maxLength, step }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  maxLength?: number;
  step?: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} maxLength={maxLength} step={step} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function SwitchField({ id, label, description, checked, onChange }: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-surface-200 p-4 dark:border-surface-800">
      <span>
        <span className="block text-sm font-medium text-surface-900 dark:text-surface-100">{label}</span>
        <span className="mt-1 block text-xs text-surface-500">{description}</span>
      </span>
      <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-1 h-4 w-4 accent-medina-600" />
    </label>
  );
}

function BackupsSection() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const [backups, setBackups] = React.useState<BackupRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [creating, setCreating] = React.useState(false);
  const [restoringFile, setRestoringFile] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!sessionToken) {
      setError("Inicia sesión para consultar los respaldos.");
      setLoading(false);
      return;
    }
    let active = true;
    listBackups(sessionToken)
      .then((records) => {
        if (!active) return;
        setBackups(records);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        setError(messageOf(loadError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionToken]);

  async function handleCreate() {
    if (!sessionToken) return;
    setCreating(true);
    try {
      const backup = await createBackup(sessionToken);
      setBackups((current) => [backup, ...current]);
      setError(null);
      toast.success("Respaldo local verificado", { description: backup.fileName });
    } catch (createError: unknown) {
      toast.error("No se pudo crear el respaldo", { description: messageOf(createError) });
    } finally {
      setCreating(false);
    }
  }

  async function handleRestore(backup: BackupRecord) {
    if (!sessionToken) return;
    const confirmed = window.confirm(
      `Se reemplazarán los datos activos con el respaldo ${backup.fileName}. ` +
      "Se conservará una copia automática del estado actual. MEDINA POS se cerrará; " +
      "vuelve a abrir la aplicación para completar la restauración. ¿Continuar?",
    );
    if (!confirmed) return;
    setRestoringFile(backup.fileName);
    try {
      await restoreBackup(sessionToken, backup.fileName);
      toast.success("Restauración preparada", { description: "La aplicación se cerrará; vuelve a abrirla para aplicar el respaldo." });
    } catch (restoreError: unknown) {
      toast.error("No se pudo preparar la restauración", { description: messageOf(restoreError) });
      setRestoringFile(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><HardDrive className="h-5 w-5 text-medina-600" />Respaldos locales</CardTitle>
        <CardDescription>Los respaldos se guardan dentro de los datos locales de MEDINA POS y se verifican antes de poder restaurarlos.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button type="button" variant="outline" onClick={handleCreate} disabled={creating || loading || restoringFile !== null} className="gap-2">
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          {creating ? "Creando y verificando…" : "Crear respaldo ahora"}
        </Button>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {loading ? (
          <p className="text-sm text-surface-500">Cargando respaldos…</p>
        ) : backups.length === 0 ? (
          <p className="text-sm text-surface-500">Aún no hay respaldos en este dispositivo.</p>
        ) : (
          <ul className="divide-y divide-surface-200 rounded-xl border border-surface-200 dark:divide-surface-800 dark:border-surface-800">
            {backups.map((backup) => (
              <li key={backup.fileName} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs text-surface-800 dark:text-surface-200">{backup.fileName}</p>
                  <p className="mt-1 text-xs text-surface-500">
                    {formatDateTime(new Date(backup.modifiedAtUnixMs))} · {(backup.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={creating || restoringFile !== null} onClick={() => handleRestore(backup)} className="shrink-0 gap-2">
                  {restoringFile === backup.fileName ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                  Restaurar
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-surface-500">Antes de reemplazar la base, se crea una copia de seguridad del estado activo. La restauración se aplica al reiniciar la aplicación.</p>
      </CardContent>
    </Card>
  );
}

export function Settings() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const setCurrencyCode = useCurrencyStore((state) => state.setCurrencyCode);
  const setBusinessPresentation = useCurrencyStore((state) => state.setBusinessPresentation);
  const [values, setValues] = React.useState<SettingsRecord | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!sessionToken) {
      setLoadError("Inicia sesión para consultar la configuración.");
      setLoading(false);
      return;
    }
    let active = true;
    getBusinessSettings(sessionToken)
      .then((settings) => {
        if (!active) return;
        setValues(settings);
        setCurrencyCode(settings.tax.currencyCode);
        setBusinessPresentation(
          settings.business.commercialName,
          {
            taxId: settings.business.taxId,
            phone: settings.business.phone,
            address: settings.business.address,
            postalCode: settings.business.postalCode,
            city: settings.business.city,
            state: settings.business.state,
          },
          {
            logoDataUri: settings.receipt.logoDataUri,
            headerMessage: settings.receipt.headerMessage,
            footerMessage: settings.receipt.footerMessage,
            paperWidthMm: settings.receipt.paperWidthMm,
            autoPrint: settings.receipt.autoPrint,
          },
        );
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(messageOf(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionToken, setCurrencyCode, setBusinessPresentation]);

  function update<K extends keyof SettingsRecord>(section: K, patch: Partial<SettingsRecord[K]>) {
    setValues((current) => current ? {
      ...current,
      [section]: { ...current[section], ...patch },
    } : current);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken || !values) return;
    const request: SettingsRecord = {
      business: {
        ...values.business,
        commercialName: values.business.commercialName.trim(),
        legalName: trimNullable(values.business.legalName),
        taxId: trimNullable(values.business.taxId),
        phone: trimNullable(values.business.phone),
        email: trimNullable(values.business.email),
        address: trimNullable(values.business.address),
        postalCode: trimNullable(values.business.postalCode),
        city: trimNullable(values.business.city),
        state: trimNullable(values.business.state),
        countryCode: values.business.countryCode.trim().toUpperCase(),
      },
      tax: {
        ...values.tax,
        countryCode: values.tax.countryCode.trim().toUpperCase(),
        currencyCode: values.tax.currencyCode.trim().toUpperCase(),
      },
      inventory: { ...values.inventory, defaultUnit: values.inventory.defaultUnit.trim() },
      receipt: {
        ...values.receipt,
        logoPath: trimNullable(values.receipt.logoPath),
        headerMessage: trimNullable(values.receipt.headerMessage),
        footerMessage: trimNullable(values.receipt.footerMessage),
        printerName: trimNullable(values.receipt.printerName),
      },
    };
    const parsed = settingsSchema.safeParse(request);
    if (!parsed.success) {
      toast.error("Revisa la configuración", { description: parsed.error.issues[0]?.message ?? "Hay un campo inválido." });
      return;
    }
    setSaving(true);
    try {
      const updated = await updateBusinessSettings(sessionToken, parsed.data);
      setValues(updated);
      setCurrencyCode(updated.tax.currencyCode);
      setBusinessPresentation(
        updated.business.commercialName,
        {
          taxId: updated.business.taxId,
          phone: updated.business.phone,
          address: updated.business.address,
          postalCode: updated.business.postalCode,
          city: updated.business.city,
          state: updated.business.state,
        },
        {
          logoDataUri: updated.receipt.logoDataUri,
          headerMessage: updated.receipt.headerMessage,
          footerMessage: updated.receipt.footerMessage,
          paperWidthMm: updated.receipt.paperWidthMm,
          autoPrint: updated.receipt.autoPrint,
        },
      );
      setLoadError(null);
      toast.success("Configuración guardada");
    } catch (error: unknown) {
      toast.error("No se pudo guardar la configuración", { description: messageOf(error) });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="flex min-h-64 items-center justify-center gap-2 text-sm text-surface-500"><Loader2 className="h-4 w-4 animate-spin" />Cargando configuración…</div>;
  }

  if (loadError || !values) {
    return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">{loadError ?? "No hay configuración disponible."}</div>;
  }

  return (
    <form onSubmit={save} className="space-y-6 pb-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="page-eyebrow">Administración</p>
          <h1 className="section-title mt-1">Configuración</h1>
          <p className="page-subtitle">Perfil comercial, impuestos, inventario y formato de tickets.</p>
        </div>
        <Button type="submit" disabled={saving} className="gap-2">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {saving ? "Guardando…" : "Guardar cambios"}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Building2 className="h-5 w-5 text-medina-600" />Perfil del negocio</CardTitle>
          <CardDescription>Información comercial utilizada en la operación y los comprobantes.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field id="commercial-name" label="Nombre comercial" maxLength={120} value={values.business.commercialName} onChange={(commercialName) => update("business", { commercialName })} />
          <Field id="legal-name" label="Razón social" maxLength={180} value={values.business.legalName ?? ""} onChange={(legalName) => update("business", { legalName })} />
          <Field id="tax-id" label="Identificación fiscal" maxLength={32} value={values.business.taxId ?? ""} onChange={(taxId) => update("business", { taxId })} />
          <Field id="business-phone" label="Teléfono" maxLength={32} value={values.business.phone ?? ""} onChange={(phone) => update("business", { phone })} />
          <Field id="business-email" label="Correo" type="email" maxLength={254} value={values.business.email ?? ""} onChange={(email) => update("business", { email })} />
          <Field id="business-address" label="Dirección" maxLength={240} value={values.business.address ?? ""} onChange={(address) => update("business", { address })} />
          <Field id="business-postal" label="Código postal" maxLength={16} value={values.business.postalCode ?? ""} onChange={(postalCode) => update("business", { postalCode })} />
          <Field id="business-city" label="Ciudad" maxLength={100} value={values.business.city ?? ""} onChange={(city) => update("business", { city })} />
          <Field id="business-state" label="Estado o provincia" maxLength={100} value={values.business.state ?? ""} onChange={(state) => update("business", { state })} />
          <Field id="business-country" label="País (ISO 2)" maxLength={2} value={values.business.countryCode} onChange={(countryCode) => update("business", { countryCode })} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-medina-600" />Impuestos y moneda</CardTitle>
          <CardDescription>La tasa general se aplica a nuevos productos; las ventas ya registradas conservan sus valores.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="tax-country" label="País fiscal (ISO 2)" maxLength={2} value={values.tax.countryCode} onChange={(countryCode) => update("tax", { countryCode })} />
            <Field id="currency-code" label="Moneda (ISO 3)" maxLength={3} value={values.tax.currencyCode} onChange={(currencyCode) => update("tax", { currencyCode })} />
            <Field id="default-tax-rate" label="Tasa general (%)" type="number" step="0.01" value={(values.tax.defaultTaxRateBasisPoints / 100).toFixed(2)} onChange={(value) => update("tax", { defaultTaxRateBasisPoints: Math.round(Number(value) * 100) })} />
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <SwitchField id="tax-enabled" label="Impuestos habilitados" description="Considerar impuestos al registrar ventas." checked={values.tax.taxesEnabled} onChange={(taxesEnabled) => update("tax", { taxesEnabled })} />
            <SwitchField id="prices-tax-included" label="Precios incluyen impuesto" description="Usar precios con impuestos incluidos como valor predeterminado." checked={values.tax.pricesIncludeTax} onChange={(pricesIncludeTax) => update("tax", { pricesIncludeTax })} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Boxes className="h-5 w-5 text-medina-600" />Inventario</CardTitle>
          <CardDescription>Reglas predeterminadas para existencias, unidades y códigos de barras.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="default-unit" label="Unidad predeterminada" maxLength={32} value={values.inventory.defaultUnit} onChange={(defaultUnit) => update("inventory", { defaultUnit })} />
            <div className="space-y-2">
              <Label htmlFor="barcode-format">Formato de código de barras</Label>
              <select id="barcode-format" value={values.inventory.barcodeFormat} onChange={(event) => update("inventory", { barcodeFormat: event.target.value })} className="input h-10 w-full">
                {["EAN-13", "UPC-A", "Code 128", "Otro"].map((format) => <option key={format} value={format}>{format}</option>)}
              </select>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <SwitchField id="inventory-tracking" label="Control de existencias" description="Desactivar el seguimiento cuando el negocio no maneja stock." checked={values.inventory.trackingEnabled} onChange={(trackingEnabled) => update("inventory", { trackingEnabled })} />
            <SwitchField id="low-stock-alerts" label="Alertas de stock bajo" description="Mostrar existencias por debajo del mínimo configurado." checked={values.inventory.lowStockAlertsEnabled} onChange={(lowStockAlertsEnabled) => update("inventory", { lowStockAlertsEnabled })} />
            <SwitchField id="negative-stock" label="Permitir stock negativo" description="Autorizar ventas aunque la existencia resulte negativa." checked={values.inventory.allowNegativeStock} onChange={(allowNegativeStock) => update("inventory", { allowNegativeStock })} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ReceiptText className="h-5 w-5 text-medina-600" />Tickets</CardTitle>
          <CardDescription>Preferencias persistentes para tickets impresos y descargados.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="receipt-header" label="Mensaje de encabezado" maxLength={120} value={values.receipt.headerMessage ?? ""} onChange={(headerMessage) => update("receipt", { headerMessage })} />
            <Field id="receipt-footer" label="Mensaje final" maxLength={240} value={values.receipt.footerMessage ?? ""} onChange={(footerMessage) => update("receipt", { footerMessage })} />
            <Field id="receipt-printer" label="Nombre de impresora (opcional)" maxLength={128} value={values.receipt.printerName ?? ""} onChange={(printerName) => update("receipt", { printerName })} />
            <ReceiptLogoPicker id="receipt-logo" logoDataUri={values.receipt.logoDataUri} onChange={(logoDataUri) => update("receipt", { logoDataUri })} />
            <div className="space-y-2">
              <Label htmlFor="receipt-width">Ancho de papel</Label>
              <select id="receipt-width" value={values.receipt.paperWidthMm} onChange={(event) => update("receipt", { paperWidthMm: event.target.value === "58" ? 58 : 80 })} className="input h-10 w-full">
                <option value={58}>58 mm</option>
                <option value={80}>80 mm</option>
              </select>
            </div>
          </div>
          <SwitchField id="auto-print" label="Impresión automática" description="Abrir el diálogo de impresión del sistema después de cada venta confirmada." checked={values.receipt.autoPrint} onChange={(autoPrint) => update("receipt", { autoPrint })} />
          <p className="text-xs text-surface-500">El nombre de impresora se conserva como referencia; Windows presenta el diálogo para elegirla. El logotipo se guarda dentro de SQLite y se incluye en los tickets.</p>
        </CardContent>
      </Card>
      <BackupsSection />
    </form>
  );
}
