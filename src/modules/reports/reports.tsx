import * as React from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { getSalesReport, type SalesReport } from "@/services/report-service";
import { useAuthStore } from "@/stores/auth-store";
import { formatCurrency, formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const paymentColors = ["#6d28d9", "#16a34a", "#2563eb"];

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

function paymentLabel(method: string): string {
  if (method === "cash") return "Efectivo";
  if (method === "card") return "Tarjeta";
  if (method === "transfer") return "Transferencia";
  return method;
}

function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function exportReport(report: SalesReport) {
  const rows: Array<Array<string | number>> = [
    ["MEDINA POS - Reporte de ventas"],
    ["Periodo (días)", report.rangeDays],
    ["Ventas totales", formatCurrency(report.salesTotalCents / 100)],
    ["Transacciones", report.transactions],
    ["Unidades vendidas", report.unitsSold],
    ["Descuentos", formatCurrency(report.discountsCents / 100)],
    ["Impuestos", formatCurrency(report.taxesCents / 100)],
    ["Ganancia bruta estimada", report.estimatedProfitCents == null ? "No disponible" : formatCurrency(report.estimatedProfitCents / 100)],
    ["Ventas sin costo histórico", report.salesWithoutCostSnapshot],
    [],
    ["Ventas por día", "Transacciones", "Importe"],
    ...report.dailySales.map((day) => [day.day, day.transactions, formatCurrency(day.totalCents / 100)]),
    [],
    ["Método de pago", "Transacciones", "Importe"],
    ...report.paymentMethods.map((method) => [paymentLabel(method.method), method.transactions, formatCurrency(method.amountCents / 100)]),
    [],
    ["Producto", "SKU", "Unidades", "Importe"],
    ...report.topProducts.map((product) => [product.name, product.sku, product.quantitySold, formatCurrency(product.revenueCents / 100)]),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `medina-pos-reporte-${report.rangeDays}-dias-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function Reports() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const [rangeDays, setRangeDays] = React.useState(30);
  const [report, setReport] = React.useState<SalesReport | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    if (!sessionToken) {
      setError("Inicia sesión para consultar los reportes.");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setReport(await getSalesReport(sessionToken, rangeDays));
      setError(null);
    } catch (loadError: unknown) {
      const message = errorMessage(loadError);
      setError(message);
      toast.error("No se pudo cargar el reporte", { description: message });
    } finally {
      setLoading(false);
    }
  }, [sessionToken, rangeDays]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const summaryCards = [
    ["Ingresos", report ? formatCurrency(report.salesTotalCents / 100) : "—"],
    ["Transacciones", report ? String(report.transactions) : "—"],
    ["Unidades vendidas", report ? new Intl.NumberFormat("es-MX", { maximumFractionDigits: 4 }).format(report.unitsSold) : "—"],
    ["Descuentos", report ? formatCurrency(report.discountsCents / 100) : "—"],
  ];

  return (
    <div className="space-y-6 animate-in fade-in-0 slide-in-from-bottom-2">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="page-title">Reportes</h1>
          <p className="page-subtitle">Ventas, pagos y productos a partir de las operaciones guardadas en SQLite.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Periodo del reporte"
            value={rangeDays}
            onChange={(event) => setRangeDays(Number(event.target.value))}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value={7}>Últimos 7 días</option>
            <option value={30}>Últimos 30 días</option>
            <option value={90}>Últimos 90 días</option>
            <option value={365}>Últimos 365 días</option>
          </select>
          <Button variant="outline" size="sm" onClick={() => report && exportReport(report)} disabled={!report || loading}>
            <Download className="mr-2 h-4 w-4" /> Exportar CSV
          </Button>
          <Button size="sm" onClick={() => void refresh()} disabled={loading}>
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Actualizar
          </Button>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div>}
      {report && report.salesWithoutCostSnapshot > 0 && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          La ganancia estimada se oculta porque {report.salesWithoutCostSnapshot} venta(s) de este periodo no tienen costo histórico registrado. Las ventas nuevas guardan el costo aplicado; no se estiman costos antiguos con el costo actual del catálogo.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map(([label, value]) => (
          <Card key={label}><CardContent className="p-5"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold">{loading && !report ? "—" : value}</p></CardContent></Card>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Ventas diarias</CardTitle><CardDescription>Importe total por día durante los últimos {rangeDays} días.</CardDescription></CardHeader>
          <CardContent className="h-[320px]">
            {report && report.dailySales.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={report.dailySales} margin={{ top: 8, right: 12, left: 8, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={(day: string) => formatDate(`${day}T12:00:00`, { month: "short", day: "numeric" })} minTickGap={24} />
                  <YAxis tickFormatter={(cents: number) => formatCurrency(cents / 100, "MXN")} width={88} />
                  <Tooltip labelFormatter={(day) => typeof day === "string" ? formatDate(`${day}T12:00:00`) : ""} formatter={(cents) => typeof cents === "number" ? formatCurrency(cents / 100) : "—"} />
                  <Line type="monotone" dataKey="totalCents" name="Ventas" stroke="#6d28d9" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            ) : <div className="flex h-full items-center justify-center text-sm text-muted-foreground">{loading ? "Cargando…" : "No hay ventas en este periodo."}</div>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Métodos de pago</CardTitle><CardDescription>Importes de ventas completadas por forma de pago.</CardDescription></CardHeader>
          <CardContent className="h-[320px]">
            {report && report.paymentMethods.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.paymentMethods.map((method) => ({ ...method, label: paymentLabel(method.method) }))} margin={{ top: 8, right: 12, left: 8, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" />
                  <YAxis tickFormatter={(cents: number) => formatCurrency(cents / 100, "MXN")} width={88} />
                  <Tooltip formatter={(cents) => typeof cents === "number" ? formatCurrency(cents / 100) : "—"} />
                  <Legend />
                  <Bar dataKey="amountCents" name="Importe" radius={[6, 6, 0, 0]}>{report.paymentMethods.map((method, index) => <Cell key={method.method} fill={paymentColors[index % paymentColors.length]} />)}</Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : <div className="flex h-full items-center justify-center text-sm text-muted-foreground">{loading ? "Cargando…" : "No hay pagos en este periodo."}</div>}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader><CardTitle>Productos más vendidos</CardTitle><CardDescription>Ordenados por unidades vendidas; se muestran hasta diez.</CardDescription></CardHeader>
          <CardContent>
            {report?.topProducts.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground"><th className="px-3 py-3 font-medium">Producto</th><th className="px-3 py-3 font-medium">SKU</th><th className="px-3 py-3 font-medium">Unidades</th><th className="px-3 py-3 text-right font-medium">Importe</th></tr></thead>
                  <tbody className="divide-y">{report.topProducts.map((product) => (
                    <tr key={product.productId}><td className="px-3 py-3 font-medium">{product.name}</td><td className="px-3 py-3 font-mono text-xs text-muted-foreground">{product.sku}</td><td className="px-3 py-3">{product.quantitySold}</td><td className="px-3 py-3 text-right">{formatCurrency(product.revenueCents / 100)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="py-8 text-center text-sm text-muted-foreground">{loading ? "Cargando…" : "No hay productos vendidos en este periodo."}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Resumen fiscal</CardTitle><CardDescription>Descuentos e impuestos de ventas completadas.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex justify-between gap-3 text-sm"><span className="text-muted-foreground">Descuentos</span><span className="font-medium">{formatCurrency((report?.discountsCents ?? 0) / 100)}</span></div>
            <div className="flex justify-between gap-3 text-sm"><span className="text-muted-foreground">Impuestos</span><span className="font-medium">{formatCurrency((report?.taxesCents ?? 0) / 100)}</span></div>
            <div className="flex justify-between gap-3 border-t pt-4 text-sm"><span className="text-muted-foreground">Ganancia bruta estimada</span><span className="font-semibold">{report?.estimatedProfitCents == null ? "No disponible" : formatCurrency(report.estimatedProfitCents / 100)}</span></div>
            <p className="text-xs text-muted-foreground">Ganancia bruta = venta neta de impuestos menos costo histórico aplicado al vender. No incluye gastos operativos.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
