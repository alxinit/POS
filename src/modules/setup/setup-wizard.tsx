import * as React from "react";
import { z } from "zod";
import { isTauri } from "@tauri-apps/api/core";
import { ArrowLeft, ArrowRight, Check, Loader2, Store } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ReceiptLogoPicker } from "@/components/settings/receipt-logo-picker";
import { saveInitialSetup, type SetupRequest } from "@/services/setup-service";

const industryOptions = [
  ["grocery", "Abarrotes"],
  ["mini_market", "Minisúper"],
  ["convenience_store", "Tienda de conveniencia"],
  ["stationery", "Papelería"],
  ["hardware", "Ferretería"],
  ["pharmacy", "Farmacia"],
  ["clothing", "Ropa y accesorios"],
  ["shoes", "Zapatería"],
  ["electronics", "Electrónica"],
  ["technology", "Tecnología"],
  ["auto_parts", "Refaccionaria"],
  ["restaurant", "Restaurante"],
  ["cafe", "Cafetería"],
  ["food_beverage", "Alimentos y bebidas"],
  ["beauty", "Belleza y cosméticos"],
  ["distributor", "Distribuidora"],
  ["wholesale", "Mayorista"],
  ["other", "Otro"],
] as const;

const validators = [
  z.object({}),
  z.object({
    business: z.object({
      commercialName: z.string().trim().min(1, "El nombre comercial es obligatorio").max(120),
      countryCode: z.string().regex(/^[A-Za-z]{2}$/, "Usa un código de país de dos letras"),
      email: z.union([z.literal(""), z.string().email("El correo no es válido")]),
    }),
  }),
  z.object({
    industries: z.array(z.object({ code: z.string(), customName: z.string() })).min(1, "Selecciona al menos un giro"),
  }).superRefine((data, context) => {
    if (data.industries.some((industry) => industry.code === "other" && !industry.customName.trim())) {
      context.addIssue({ code: "custom", message: "Escribe el giro personalizado", path: ["industries"] });
    }
  }),
  z.object({
    tax: z.object({
      countryCode: z.string().regex(/^[A-Za-z]{2}$/),
      currencyCode: z.string().regex(/^[A-Za-z]{3}$/, "La moneda debe ser un código de 3 letras"),
      defaultTaxRateBasisPoints: z.number().int().min(0).max(10000),
    }),
  }),
  z.object({
    inventory: z.object({
      defaultUnit: z.string().trim().min(1).max(32),
      barcodeFormat: z.string().trim().min(1),
    }),
  }),
  z.object({
    receipt: z.object({ paperWidthMm: z.number().refine((width) => width === 58 || width === 80) }),
  }),
  z.object({
    administrator: z.object({
      name: z.string().trim().min(1, "Escribe el nombre del administrador").max(120),
      username: z.string().trim().min(3, "El usuario debe tener al menos 3 caracteres").max(100),
      password: z.string().min(12, "Usa al menos 12 caracteres"),
      passwordConfirmation: z.string(),
    }).refine((administrator) => administrator.password === administrator.passwordConfirmation, {
      message: "Las contraseñas no coinciden",
      path: ["passwordConfirmation"],
    }),
  }),
];

const initialSetup: SetupRequest = {
  business: {
    commercialName: "",
    legalName: "",
    taxId: "",
    phone: "",
    email: "",
    address: "",
    postalCode: "",
    city: "",
    state: "",
    countryCode: "MX",
  },
  industries: [],
  tax: {
    countryCode: "MX",
    currencyCode: "MXN",
    taxesEnabled: true,
    pricesIncludeTax: false,
    defaultTaxRateBasisPoints: 1600,
  },
  inventory: {
    trackingEnabled: true,
    defaultUnit: "pieza",
    lowStockAlertsEnabled: true,
    allowNegativeStock: false,
    barcodeFormat: "EAN-13",
  },
  receipt: {
    logoPath: "",
    logoDataUri: null,
    headerMessage: "",
    footerMessage: "Gracias por su compra",
    paperWidthMm: 80,
    printerName: "",
    autoPrint: false,
  },
  administrator: {
    name: "",
    username: "",
    password: "",
    passwordConfirmation: "",
  },
};

interface SetupWizardProps {
  onComplete: () => void;
}

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

export function SetupWizard({ onComplete }: SetupWizardProps) {
  const [form, setForm] = React.useState<SetupRequest>(initialSetup);
  const [step, setStep] = React.useState(0);
  const [error, setError] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const desktopAvailable = isTauri();
  const stepNames = [
    "Bienvenida",
    "Negocio",
    "Giro",
    "Impuestos",
    "Inventario",
    "Tickets",
    "Administrador",
    "Resumen",
  ];

  const updateBusiness = (key: keyof SetupRequest["business"], value: string) => {
    setForm((current) => ({
      ...current,
      business: {
        ...current.business,
        [key]: value,
        ...(key === "countryCode" ? { countryCode: value.toUpperCase() } : {}),
      },
    }));
    setError("");
  };

  const toggleIndustry = (code: string) => {
    setForm((current) => {
      const selected = current.industries.some((industry) => industry.code === code);
      return {
        ...current,
        industries: selected
          ? current.industries.filter((industry) => industry.code !== code)
          : [...current.industries, { code, customName: "" }],
      };
    });
    setError("");
  };

  const setStringField = (
    section: "business" | "inventory" | "receipt" | "administrator",
    key: string,
    value: string,
  ) => {
    setForm((current) => ({
      ...current,
      [section]: { ...current[section], [key]: value },
    }));
    setError("");
  };

  const validateStep = () => {
    const result = validators[step].safeParse(form);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Revisa la información ingresada.");
      return false;
    }
    setError("");
    return true;
  };

  const continueStep = () => {
    if (validateStep()) setStep((current) => Math.min(current + 1, stepNames.length - 1));
  };

  const submitSetup = async () => {
    const validation = validators[6].safeParse(form);
    if (!validation.success) {
      setStep(6);
      setError(validation.error.issues[0]?.message ?? "Revisa los datos del administrador.");
      return;
    }
    if (!desktopAvailable) {
      setError("Abre MEDINA POS como aplicación de escritorio para guardar esta configuración en SQLite.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      await saveInitialSetup(form);
      toast.success("Configuración guardada. Inicia sesión con tu cuenta de administrador.");
      onComplete();
    } catch (setupError) {
      const message = typeof setupError === "string" ? setupError : "No se pudo guardar la configuración inicial.";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const selectedIndustries = form.industries
    .map((industry) => industry.code === "other"
      ? industry.customName.trim() || "Otro"
      : industryOptions.find(([code]) => code === industry.code)?.[1] ?? industry.customName)
    .filter(Boolean)
    .join(", ");

  return (
    <main className="min-h-screen bg-surface-50 px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-medina-100">
            <Store className="h-6 w-6 text-medina-700" />
          </div>
          <div>
            <p className="font-semibold text-medina-700">MEDINA POS</p>
            <p className="text-xs text-surface-500">Configuración inicial</p>
          </div>
        </div>

        {!desktopAvailable && (
          <div role="status" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Vista previa web: puedes recorrer el asistente, pero guardar requiere la aplicación de escritorio con SQLite.
          </div>
        )}

        <section className="card p-5 sm:p-8">
          {step > 0 && (
            <div className="mb-8">
              <div className="mb-2 flex items-center justify-between text-xs text-surface-500">
                <span>Paso {step} de 7 · {stepNames[step]}</span>
                <span>{Math.round((step / 7) * 100)}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-100">
                <div className="h-full rounded-full bg-medina-600 transition-all" style={{ width: `${(step / 7) * 100}%` }} />
              </div>
            </div>
          )}

          {step === 0 && (
            <div className="py-8 text-center">
              <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-medina-100">
                <Store className="h-8 w-8 text-medina-700" />
              </div>
              <h1 className="text-3xl font-bold tracking-tight text-surface-900">Bienvenido a MEDINA POS</h1>
              <p className="mx-auto mt-3 max-w-xl text-surface-600">
                Configura tu negocio, impuestos, inventario y tickets. Al final crearás la cuenta segura del administrador.
              </p>
              <Button className="mt-8" size="lg" onClick={() => setStep(1)}>
                Comenzar <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <div><h1 className="section-title">Información del negocio</h1><p className="page-subtitle">El nombre comercial aparecerá en los tickets.</p></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="commercialName" label="Nombre comercial *"><Input id="commercialName" value={form.business.commercialName} onChange={(event) => updateBusiness("commercialName", event.target.value)} maxLength={120} /></Field>
                <Field id="legalName" label="Razón social"><Input id="legalName" value={form.business.legalName} onChange={(event) => updateBusiness("legalName", event.target.value)} /></Field>
                <Field id="taxId" label="RFC / Identificación fiscal"><Input id="taxId" value={form.business.taxId} onChange={(event) => updateBusiness("taxId", event.target.value)} /></Field>
                <Field id="phone" label="Teléfono"><Input id="phone" value={form.business.phone} onChange={(event) => updateBusiness("phone", event.target.value)} /></Field>
                <Field id="email" label="Correo"><Input id="email" type="email" value={form.business.email} onChange={(event) => updateBusiness("email", event.target.value)} /></Field>
                <Field id="countryCode" label="País (código ISO de 2 letras)"><Input id="countryCode" value={form.business.countryCode} onChange={(event) => updateBusiness("countryCode", event.target.value)} maxLength={2} /></Field>
                <Field id="address" label="Dirección"><Input id="address" value={form.business.address} onChange={(event) => updateBusiness("address", event.target.value)} /></Field>
                <Field id="postalCode" label="Código postal"><Input id="postalCode" value={form.business.postalCode} onChange={(event) => updateBusiness("postalCode", event.target.value)} /></Field>
                <Field id="city" label="Ciudad"><Input id="city" value={form.business.city} onChange={(event) => updateBusiness("city", event.target.value)} /></Field>
                <Field id="state" label="Estado"><Input id="state" value={form.business.state} onChange={(event) => updateBusiness("state", event.target.value)} /></Field>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div><h1 className="section-title">Giro del negocio</h1><p className="page-subtitle">Selecciona uno o más; esto sugiere categorías iniciales.</p></div>
              <div className="grid gap-2 sm:grid-cols-2">
                {industryOptions.map(([code, label]) => (
                  <label key={code} className="flex cursor-pointer items-center gap-3 rounded-xl border border-surface-200 p-3 transition-colors hover:bg-surface-50">
                    <input type="checkbox" checked={form.industries.some((industry) => industry.code === code)} onChange={() => toggleIndustry(code)} className="h-4 w-4 accent-medina-600" />
                    <span className="text-sm">{label}</span>
                  </label>
                ))}
              </div>
              {form.industries.some((industry) => industry.code === "other") && (
                <Field id="customIndustry" label="Especifica el giro">
                  <Input id="customIndustry" value={form.industries.find((industry) => industry.code === "other")?.customName ?? ""} onChange={(event) => {
                    const customName = event.target.value;
                    setForm((current) => ({ ...current, industries: current.industries.map((industry) => industry.code === "other" ? { ...industry, customName } : industry) }));
                    setError("");
                  }} />
                </Field>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div><h1 className="section-title">Configuración fiscal</h1><p className="page-subtitle">Importes fiscales se almacenan como centavos y tasas como puntos base.</p></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="taxCountry" label="País"><Input id="taxCountry" value={form.tax.countryCode} maxLength={2} onChange={(event) => setForm((current) => ({ ...current, tax: { ...current.tax, countryCode: event.target.value.toUpperCase() } }))} /></Field>
                <Field id="currency" label="Moneda (código ISO)"><Input id="currency" value={form.tax.currencyCode} maxLength={3} onChange={(event) => setForm((current) => ({ ...current, tax: { ...current.tax, currencyCode: event.target.value.toUpperCase() } }))} /></Field>
                <Field id="taxRate" label="Tasa general (%)"><Input id="taxRate" type="number" min="0" max="100" step="0.01" value={form.tax.defaultTaxRateBasisPoints / 100} onChange={(event) => setForm((current) => ({ ...current, tax: { ...current.tax, defaultTaxRateBasisPoints: Math.round(Number(event.target.value) * 100) } }))} /></Field>
              </div>
              <label className="flex items-start gap-3 rounded-xl border border-surface-200 p-3">
                <input type="checkbox" checked={form.tax.taxesEnabled} onChange={(event) => setForm((current) => ({ ...current, tax: { ...current.tax, taxesEnabled: event.target.checked } }))} className="mt-1 accent-medina-600" />
                <span className="text-sm"><strong>Aplicar impuestos</strong><span className="block text-surface-500">Permite configurar tasas por producto posteriormente.</span></span>
              </label>
              <label className="flex items-start gap-3 rounded-xl border border-surface-200 p-3">
                <input type="checkbox" checked={form.tax.pricesIncludeTax} onChange={(event) => setForm((current) => ({ ...current, tax: { ...current.tax, pricesIncludeTax: event.target.checked } }))} className="mt-1 accent-medina-600" />
                <span className="text-sm"><strong>Los precios registrados incluyen impuestos</strong><span className="block text-surface-500">Desactívalo para agregar el impuesto al precio base.</span></span>
              </label>
              <p className="text-xs text-surface-500">MEDINA POS no genera CFDI ni facturas fiscales electrónicas certificadas.</p>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div><h1 className="section-title">Configuración de inventario</h1><p className="page-subtitle">Valores iniciales seguros para controlar existencias.</p></div>
              {[
                ["trackingEnabled", "Controlar existencias"],
                ["lowStockAlertsEnabled", "Mostrar alertas de stock mínimo"],
                ["allowNegativeStock", "Permitir ventas sin existencias"],
              ].map(([key, label]) => (
                <label key={key} className="flex items-center gap-3 rounded-xl border border-surface-200 p-3 text-sm">
                  <input type="checkbox" checked={form.inventory[key as keyof SetupRequest["inventory"]] as boolean} onChange={(event) => setForm((current) => ({ ...current, inventory: { ...current.inventory, [key]: event.target.checked } }))} className="h-4 w-4 accent-medina-600" />
                  {label}
                </label>
              ))}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="unit" label="Unidad predeterminada"><Input id="unit" value={form.inventory.defaultUnit} onChange={(event) => setStringField("inventory", "defaultUnit", event.target.value)} /></Field>
                <Field id="barcodeFormat" label="Formato de código de barras"><select id="barcodeFormat" className="input" value={form.inventory.barcodeFormat} onChange={(event) => setStringField("inventory", "barcodeFormat", event.target.value)}><option>EAN-13</option><option>UPC-A</option><option>Code 128</option><option>Otro</option></select></Field>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-5">
              <div><h1 className="section-title">Configuración de tickets</h1><p className="page-subtitle">La impresora se puede configurar más adelante.</p></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <ReceiptLogoPicker
                  id="setup-receipt-logo"
                  logoDataUri={form.receipt.logoDataUri}
                  onChange={(logoDataUri) => {
                    setForm((current) => ({ ...current, receipt: { ...current.receipt, logoDataUri } }));
                    setError("");
                  }}
                />
                <Field id="paperWidth" label="Ancho de papel"><select id="paperWidth" className="input" value={form.receipt.paperWidthMm} onChange={(event) => setForm((current) => ({ ...current, receipt: { ...current.receipt, paperWidthMm: Number(event.target.value) } }))}><option value={58}>58 mm</option><option value={80}>80 mm</option></select></Field>
                <Field id="printerName" label="Impresora (opcional)"><Input id="printerName" value={form.receipt.printerName} onChange={(event) => setStringField("receipt", "printerName", event.target.value)} /></Field>
                <Field id="headerMessage" label="Mensaje de encabezado"><Input id="headerMessage" value={form.receipt.headerMessage} onChange={(event) => setStringField("receipt", "headerMessage", event.target.value)} /></Field>
                <Field id="footerMessage" label="Mensaje de agradecimiento"><Input id="footerMessage" value={form.receipt.footerMessage} onChange={(event) => setStringField("receipt", "footerMessage", event.target.value)} /></Field>
              </div>
              <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={form.receipt.autoPrint} onChange={(event) => setForm((current) => ({ ...current, receipt: { ...current.receipt, autoPrint: event.target.checked } }))} className="h-4 w-4 accent-medina-600" />Imprimir automáticamente al finalizar una venta</label>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-5">
              <div><h1 className="section-title">Cuenta de administrador</h1><p className="page-subtitle">La contraseña se guardará con hash Argon2; no hay una clave predeterminada.</p></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="adminName" label="Nombre *"><Input id="adminName" value={form.administrator.name} onChange={(event) => setStringField("administrator", "name", event.target.value)} autoComplete="name" /></Field>
                <Field id="adminUsername" label="Usuario o correo *"><Input id="adminUsername" value={form.administrator.username} onChange={(event) => setStringField("administrator", "username", event.target.value)} autoComplete="username" /></Field>
                <Field id="adminPassword" label="Contraseña (mínimo 12 caracteres) *"><Input id="adminPassword" type="password" value={form.administrator.password} onChange={(event) => setStringField("administrator", "password", event.target.value)} autoComplete="new-password" /></Field>
                <Field id="adminConfirm" label="Confirmar contraseña *"><Input id="adminConfirm" type="password" value={form.administrator.passwordConfirmation} onChange={(event) => setStringField("administrator", "passwordConfirmation", event.target.value)} autoComplete="new-password" /></Field>
              </div>
            </div>
          )}

          {step === 7 && (
            <div className="space-y-5">
              <div><h1 className="section-title">Resumen y confirmación</h1><p className="page-subtitle">Revisa la información antes de guardarla.</p></div>
              <dl className="grid gap-3 sm:grid-cols-2">
                {[
                  ["Negocio", form.business.commercialName],
                  ["Giro", selectedIndustries || "—"],
                  ["País y moneda", `${form.tax.countryCode} · ${form.tax.currencyCode}`],
                  ["Impuestos", `${form.tax.taxesEnabled ? `${form.tax.defaultTaxRateBasisPoints / 100}%` : "Desactivados"} · ${form.tax.pricesIncludeTax ? "incluidos en precio" : "agregados al precio"}`],
                  ["Inventario", `${form.inventory.trackingEnabled ? "Controlado" : "Desactivado"} · ${form.inventory.allowNegativeStock ? "permite stock negativo" : "no permite stock negativo"}`],
                  ["Ticket", `${form.receipt.paperWidthMm} mm · ${form.receipt.printerName || "impresora por configurar"}`],
                  ["Logotipo", form.receipt.logoDataUri ? "Configurado" : "Sin logotipo"],
                  ["Administrador", `${form.administrator.name} · ${form.administrator.username}`],
                ].map(([label, value]) => <div key={label} className="rounded-xl border border-surface-200 p-3"><dt className="text-xs text-surface-500">{label}</dt><dd className="mt-1 text-sm font-medium">{value}</dd></div>)}
              </dl>
              <p className="text-sm text-surface-600">Al confirmar, los datos se guardarán en una transacción SQLite. Se crearán categorías sugeridas y la cuenta inicial con rol administrador.</p>
            </div>
          )}

          {error && <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

          {step > 0 && (
            <div className="mt-8 flex items-center justify-between border-t border-surface-200 pt-5">
              <Button type="button" variant="outline" onClick={() => { setError(""); setStep((current) => current - 1); }} disabled={saving}>
                <ArrowLeft className="mr-2 h-4 w-4" /> Regresar
              </Button>
              {step < 7 ? (
                <Button type="button" onClick={continueStep}>Continuar <ArrowRight className="ml-2 h-4 w-4" /></Button>
              ) : (
                <Button type="button" onClick={submitSetup} disabled={saving || !desktopAvailable}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                  {saving ? "Guardando..." : "Confirmar configuración"}
                </Button>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
