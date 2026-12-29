import * as React from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Boxes,
  Download,
  DollarSign,
  Loader2,
  Package,
  RefreshCw,
  ShoppingCart,
  Users,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { getDashboardSummary, type DashboardSummary } from "@/services/dashboard-service";
import { useAuthStore } from "@/stores/auth-store";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

function formatDay(day: string): string {
  return new Intl.DateTimeFormat("es-MX", { weekday: "short" })
    .format(new Date(`${day}T12:00:00`))
    .replace(".", "");
}

function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function exportDashboard(summary: DashboardSummary) {
  const rows: Array<Array<string | number>> = [
    ["MEDINA POS - Resumen del dashboard"],
    ["Ventas de hoy", formatCurrency(summary.salesTodayCents / 100)],
    ["Ventas de ayer", formatCurrency(summary.salesYesterdayCents / 100)],
    ["Transacciones de hoy", summary.transactionsToday],
    ["Artículos vendidos hoy", summary.itemsSoldToday],
    ["Productos activos", summary.activeProducts],
    ["Clientes activos", summary.activeCustomers],
    ["Sesiones de caja abiertas", summary.openCashSessions],
    ["Efectivo esperado", formatCurrency(summary.expectedCashCents / 100)],
    [],
    ["Ventas por día", "Total"],
    ...summary.salesByDay.map((sale) => [sale.day, formatCurrency(sale.totalCents / 100)]),
    [],
    ["Producto más vendido (30 días)", "Cantidad"],
    ...summary.topProducts.map((product) => [product.name, product.quantitySold]),
    [],
    ["Ventas recientes", "Cliente", "Fecha", "Total"],
    ...summary.recentSales.map((sale) => [
      sale.receiptNumber,
      sale.customerName ?? "Cliente general",
      sale.createdAt,
      formatCurrency(sale.totalCents / 100),
    ]),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `medina-pos-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function Dashboard() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const [summary, setSummary] = React.useState<DashboardSummary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    if (!sessionToken) {
      setError("Inicia sesión para consultar el dashboard.");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setSummary(await getDashboardSummary(sessionToken));
      setError(null);
    } catch (loadError: unknown) {
      const message = errorMessage(loadError);
      setError(message);
      toast.error("No se pudo actualizar el dashboard", { description: message });
    } finally {
      setLoading(false);
    }
  }, [sessionToken]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const salesChange = summary && summary.salesYesterdayCents > 0
    ? ((summary.salesTodayCents - summary.salesYesterdayCents) / summary.salesYesterdayCents) * 100
    : summary && summary.salesTodayCents > 0 ? 100 : 0;
  const stats = summary ? [
    {
      name: "Ventas de hoy",
      value: formatCurrency(summary.salesTodayCents / 100),
      change: `${salesChange >= 0 ? "+" : ""}${salesChange.toFixed(1)}%`,
      positive: salesChange >= 0,
      icon: DollarSign,
      color: "text-medina-600",
      bgColor: "bg-medina-100",
      href: "/sales",
      caption: "vs. ayer",
    },
    {
      name: "Transacciones",
      value: String(summary.transactionsToday),
      change: `${summary.itemsSoldToday} artículos`,
      positive: true,
      icon: ShoppingCart,
      color: "text-green-600",
      bgColor: "bg-green-100",
      href: "/sales",
      caption: "hoy",
    },
    {
      name: "Productos activos",
      value: String(summary.activeProducts),
      change: `${summary.lowStockCount} alertas`,
      positive: summary.lowStockCount === 0,
      icon: Package,
      color: "text-blue-600",
      bgColor: "bg-blue-100",
      href: "/inventory",
      caption: "inventario",
    },
    {
      name: "Clientes activos",
      value: String(summary.activeCustomers),
      change: "Directorio",
      positive: true,
      icon: Users,
      color: "text-orange-600",
      bgColor: "bg-orange-100",
      href: "/customers",
      caption: "registrados",
    },
  ] : [];

  return (
    <div className="space-y-6 animate-in fade-in-0 slide-in-from-bottom-2">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">Indicadores operativos consultados desde la base de datos local.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => summary && exportDashboard(summary)} disabled={!summary || loading}>
            <Download className="mr-2 h-4 w-4" /> Exportar CSV
          </Button>
          <Button size="sm" onClick={() => void refresh()} disabled={loading}>
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Actualizar
          </Button>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <Link key={stat.name} to={stat.href} className="card-hover">
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="stat-label">{stat.name}</p>
                    <p className="stat-value truncate">{loading && !summary ? "—" : stat.value}</p>
                    <div className="stat-change">
                      {stat.positive
                        ? <ArrowUpRight className="h-3 w-3 text-green-600" />
                        : <ArrowDownRight className="h-3 w-3 text-red-600" />}
                      <span className={stat.positive ? "stat-change-positive" : "stat-change-negative"}>{stat.change}</span>
                      <span className="text-surface-500">{stat.caption}</span>
                    </div>
                  </div>
                  <div className={cn("rounded-xl p-3", stat.bgColor)}>
                    <stat.icon className={cn("h-6 w-6", stat.color)} />
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      {summary && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <div className="rounded-xl bg-violet-500/10 p-3 text-violet-600"><Wallet className="h-5 w-5" /></div>
                <div>
                  <p className="text-sm text-muted-foreground">Efectivo esperado en caja</p>
                  <p className="text-2xl font-semibold">{formatCurrency(summary.expectedCashCents / 100)}</p>
                  <p className="text-xs text-muted-foreground">{summary.openCashSessions} turnos abiertos</p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <div className="rounded-xl bg-cyan-500/10 p-3 text-cyan-600"><Boxes className="h-5 w-5" /></div>
                <div>
                  <p className="text-sm text-muted-foreground">Productos con bajo stock</p>
                  <p className="text-2xl font-semibold">{summary.lowStockCount}</p>
                  <p className="text-xs text-muted-foreground">Existencias debajo del mínimo configurado</p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle>Ventas de los últimos 7 días</CardTitle>
                <Activity className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                {summary.salesByDay.every((day) => day.totalCents === 0) ? (
                  <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Aún no hay ventas en este periodo.</div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={summary.salesByDay} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="sales-gradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#7c3aed" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="day" tickFormatter={formatDay} tickLine={false} axisLine={false} />
                        <YAxis tickFormatter={(value: number) => formatCurrency(value / 100)} tickLine={false} axisLine={false} width={78} />
                        <Tooltip labelFormatter={(day) => String(day)} formatter={(value) => formatCurrency(Number(value) / 100)} />
                        <Area type="monotone" dataKey="totalCents" name="Ventas" stroke="#7c3aed" strokeWidth={2} fill="url(#sales-gradient)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Productos más vendidos · 30 días</CardTitle></CardHeader>
              <CardContent>
                {summary.topProducts.length === 0 ? (
                  <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Aún no hay productos vendidos en este periodo.</div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={summary.topProducts} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                        <XAxis type="number" tickLine={false} axisLine={false} />
                        <YAxis type="category" dataKey="name" width={130} tickLine={false} axisLine={false} />
                        <Tooltip formatter={(value) => [`${value} unidades`, "Vendidas"]} />
                        <Bar dataKey="quantitySold" name="Unidades" fill="#7c3aed" radius={[0, 5, 5, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle>Ventas recientes</CardTitle>
                <Button variant="ghost" size="sm" asChild><Link to="/sales">Ver todas</Link></Button>
              </CardHeader>
              <CardContent className="p-0">
                {summary.recentSales.length === 0 ? (
                  <div className="py-12 text-center text-sm text-muted-foreground">No hay ventas registradas todavía.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-sm">
                      <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="px-4 py-3 font-medium">Folio / fecha</th><th className="px-4 py-3 font-medium">Cliente</th>
                        <th className="px-4 py-3 text-right font-medium">Total</th><th className="px-4 py-3 text-right font-medium">Estado</th>
                      </tr></thead>
                      <tbody className="divide-y">
                        {summary.recentSales.map((sale) => (
                          <tr key={sale.id}>
                            <td className="px-4 py-3"><div className="font-mono font-medium">{sale.receiptNumber}</div><div className="text-xs text-muted-foreground">{formatDateTime(sale.createdAt)} · {sale.itemCount} líneas</div></td>
                            <td className="px-4 py-3">{sale.customerName || "Cliente general"}</td>
                            <td className="px-4 py-3 text-right font-medium">{formatCurrency(sale.totalCents / 100)}</td>
                            <td className="px-4 py-3 text-right"><Badge variant="success">Completada</Badge></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle>Alertas de inventario</CardTitle>
                <Button variant="ghost" size="sm" asChild><Link to="/inventory">Ver inventario</Link></Button>
              </CardHeader>
              <CardContent className="p-0">
                {summary.lowStockProducts.length === 0 ? (
                  <div className="py-12 text-center text-sm text-muted-foreground">No hay productos bajo el mínimo.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px] text-left text-sm">
                      <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="px-4 py-3 font-medium">Producto</th><th className="px-4 py-3 font-medium">SKU</th>
                        <th className="px-4 py-3 text-right font-medium">Stock / mínimo</th>
                      </tr></thead>
                      <tbody className="divide-y">
                        {summary.lowStockProducts.map((product) => (
                          <tr key={product.productId}>
                            <td className="px-4 py-3 font-medium">{product.name}</td>
                            <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{product.sku}</td>
                            <td className="px-4 py-3 text-right"><span className="font-semibold text-destructive">{product.quantity} {product.unit}</span><span className="text-muted-foreground"> / {product.minimumQuantity}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
