import * as React from "react";
import { z } from "zod";
import { BadgeDollarSign, Banknote, CircleDollarSign, Clock3, Loader2, Plus, Wallet } from "lucide-react";
import { toast } from "sonner";
import {
  closeCashSession,
  createCashMovement,
  getCurrentCashSession,
  listCashRegisters,
  listCashSessions,
  openCashSession,
  type CashMovement,
  type CashRegister as CashRegisterOption,
  type CashSession,
  type CashSessionDetails,
} from "@/services/cash-service";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency, formatDateTime } from "@/lib/utils";

const moneyInput = z.string().regex(/^\d+(?:[.,]\d{1,2})?$/, "Ingresa un monto válido.");

type MovementKind = "cash_in" | "cash_out" | "expense";

const movementLabels: Record<CashMovement["movementType"], string> = {
  sale: "Venta en efectivo",
  cash_in: "Entrada de efectivo",
  cash_out: "Retiro de efectivo",
  expense: "Gasto",
};

function messageFromError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

function parseCents(value: string): number | null {
  if (!moneyInput.safeParse(value).success) return null;
  const cents = Math.round(Number(value.replace(",", ".")) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function movementDescription(movement: CashMovement): string {
  if (movement.movementType === "expense") {
    return `${movement.category || "Gasto"}: ${movement.description || ""}`;
  }
  return movement.notes || movementLabels[movement.movementType];
}

export function CashRegister() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const [registers, setRegisters] = React.useState<CashRegisterOption[]>([]);
  const [current, setCurrent] = React.useState<CashSessionDetails | null>(null);
  const [history, setHistory] = React.useState<CashSession[]>([]);
  const [registerId, setRegisterId] = React.useState("");
  const [openingAmount, setOpeningAmount] = React.useState("0");
  const [countedAmount, setCountedAmount] = React.useState("");
  const [movementAmount, setMovementAmount] = React.useState("");
  const [movementKind, setMovementKind] = React.useState<MovementKind>("cash_in");
  const [movementCategory, setMovementCategory] = React.useState("");
  const [movementDescriptionText, setMovementDescriptionText] = React.useState("");
  const [movementNotes, setMovementNotes] = React.useState("");
  const [movementDialogOpen, setMovementDialogOpen] = React.useState(false);
  const [closeDialogOpen, setCloseDialogOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [openingKey, setOpeningKey] = React.useState(() => crypto.randomUUID());
  const [movementKey, setMovementKey] = React.useState("");

  const refresh = React.useCallback(async () => {
    if (!sessionToken) return;
    const [loadedRegisters, loadedCurrent, loadedHistory] = await Promise.all([
      listCashRegisters(sessionToken),
      getCurrentCashSession(sessionToken),
      listCashSessions(sessionToken),
    ]);
    setRegisters(loadedRegisters);
    setCurrent(loadedCurrent);
    setHistory(loadedHistory);
    setRegisterId((selected) =>
      loadedRegisters.some((register) => register.id === selected)
        ? selected
        : loadedRegisters[0]?.id ?? "",
    );
    setError(null);
  }, [sessionToken]);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    refresh()
      .catch((loadError: unknown) => {
        if (!active) return;
        const message = messageFromError(loadError);
        setError(message);
        toast.error("No se pudo cargar la caja", { description: message });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh]);

  async function refreshAfterSuccess(operation: string) {
    try {
      await refresh();
    } catch (refreshError: unknown) {
      const message = messageFromError(refreshError);
      setError(message);
      toast.error(`${operation}, pero no se pudo actualizar la vista`, { description: message });
    }
  }

  async function handleOpenSession(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken || !registerId) {
      toast.error("No hay una caja disponible para abrir.");
      return;
    }
    const openingBalanceCents = parseCents(openingAmount);
    if (openingBalanceCents === null) {
      toast.error("El fondo inicial debe ser un monto válido.");
      return;
    }

    setSaving(true);
    try {
      await openCashSession(sessionToken, registerId, openingBalanceCents, openingKey);
      setOpeningKey(crypto.randomUUID());
      setOpeningAmount("0");
      toast.success("Turno de caja abierto");
    } catch (openError: unknown) {
      const message = messageFromError(openError);
      setError(message);
      toast.error("No se pudo abrir la caja", { description: message });
      return;
    } finally {
      setSaving(false);
    }
    await refreshAfterSuccess("El turno se abrió");
  }

  function openMovementDialog(kind: MovementKind) {
    setMovementKind(kind);
    setMovementAmount("");
    setMovementCategory("");
    setMovementDescriptionText("");
    setMovementNotes("");
    setMovementKey(crypto.randomUUID());
    setMovementDialogOpen(true);
  }

  async function handleCreateMovement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken || !current) return;
    const amountCents = parseCents(movementAmount);
    if (amountCents === null || amountCents <= 0) {
      toast.error("Ingresa un monto mayor a cero.");
      return;
    }
    if (movementKind === "expense" && (!movementCategory.trim() || !movementDescriptionText.trim())) {
      toast.error("La categoría y descripción del gasto son obligatorias.");
      return;
    }

    setSaving(true);
    try {
      await createCashMovement(sessionToken, {
        sessionId: current.session.id,
        movementType: movementKind,
        amountCents,
        idempotencyKey: movementKey,
        category: movementKind === "expense" ? movementCategory.trim() : null,
        description: movementKind === "expense" ? movementDescriptionText.trim() : null,
        notes: movementNotes.trim() || null,
      });
      setMovementDialogOpen(false);
      toast.success(movementKind === "expense" ? "Gasto registrado" : "Movimiento registrado");
    } catch (movementError: unknown) {
      const message = messageFromError(movementError);
      setError(message);
      toast.error("No se pudo registrar el movimiento", { description: message });
      return;
    } finally {
      setSaving(false);
    }
    await refreshAfterSuccess("El movimiento se guardó");
  }

  async function handleCloseSession(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken || !current) return;
    const countedBalanceCents = parseCents(countedAmount);
    if (countedBalanceCents === null) {
      toast.error("Ingresa el efectivo contado.");
      return;
    }

    setSaving(true);
    try {
      const closed = await closeCashSession(sessionToken, current.session.id, countedBalanceCents);
      setCloseDialogOpen(false);
      setCountedAmount("");
      toast.success(
        `Caja cerrada · diferencia ${formatCurrency((closed.differenceCents ?? 0) / 100)}`,
      );
    } catch (closeError: unknown) {
      const message = messageFromError(closeError);
      setError(message);
      toast.error("No se pudo cerrar la caja", { description: message });
      return;
    } finally {
      setSaving(false);
    }
    await refreshAfterSuccess("El turno se cerró");
  }

  const session = current?.session;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Control de caja</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Apertura, movimientos de efectivo y cierre de turno.
          </p>
        </div>
        {session && (
          <Badge variant="success" className="w-fit gap-2 px-3 py-1.5">
            <span className="h-2 w-2 rounded-full bg-green-600" />
            Turno abierto · {session.registerName}
          </Badge>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex min-h-56 items-center justify-center text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando información de caja…
        </div>
      ) : session ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <span className="rounded-xl bg-primary/10 p-3 text-primary"><Wallet className="h-5 w-5" /></span>
                <div><p className="text-sm text-muted-foreground">Fondo inicial</p><p className="text-xl font-semibold">{formatCurrency(session.openingBalanceCents / 100)}</p></div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <span className="rounded-xl bg-green-100 p-3 text-green-700"><CircleDollarSign className="h-5 w-5" /></span>
                <div><p className="text-sm text-muted-foreground">Saldo esperado</p><p className="text-xl font-semibold">{formatCurrency(session.expectedBalanceCents / 100)}</p></div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <span className="rounded-xl bg-blue-100 p-3 text-blue-700"><Clock3 className="h-5 w-5" /></span>
                <div><p className="text-sm text-muted-foreground">Responsable</p><p className="text-base font-semibold">{session.userName}</p></div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <span className="rounded-xl bg-amber-100 p-3 text-amber-700"><Banknote className="h-5 w-5" /></span>
                <div><p className="text-sm text-muted-foreground">Abierta</p><p className="text-base font-semibold">{formatDateTime(session.openedAt)}</p></div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <CardTitle className="text-lg">Movimientos del turno</CardTitle>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => openMovementDialog("cash_in")}>
                  <Plus className="mr-2 h-4 w-4" /> Entrada
                </Button>
                <Button variant="outline" onClick={() => openMovementDialog("cash_out")}>Retiro</Button>
                <Button variant="outline" onClick={() => openMovementDialog("expense")}>Registrar gasto</Button>
                <Button onClick={() => setCloseDialogOpen(true)}>Cerrar turno</Button>
              </div>
            </CardHeader>
            <CardContent>
              {current.movements.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Todavía no hay movimientos en este turno.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-sm">
                    <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-3 font-medium">Fecha</th>
                      <th className="px-3 py-3 font-medium">Movimiento</th>
                      <th className="px-3 py-3 font-medium">Detalle</th>
                      <th className="px-3 py-3 text-right font-medium">Monto</th>
                    </tr></thead>
                    <tbody className="divide-y">
                      {current.movements.map((movement) => (
                        <tr key={movement.id}>
                          <td className="px-3 py-3 text-muted-foreground">{formatDateTime(movement.createdAt)}</td>
                          <td className="px-3 py-3">{movementLabels[movement.movementType]}</td>
                          <td className="px-3 py-3">{movementDescription(movement)}</td>
                          <td className={`px-3 py-3 text-right font-medium tabular-nums ${movement.movementType === "cash_in" || movement.movementType === "sale" ? "text-green-700" : "text-foreground"}`}>
                            {movement.movementType === "cash_in" || movement.movementType === "sale" ? "+" : "−"}{formatCurrency(movement.amountCents / 100)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><BadgeDollarSign className="h-5 w-5 text-primary" /> Abrir turno de caja</CardTitle>
          </CardHeader>
          <CardContent>
            {registers.length === 0 ? (
              <p role="alert" className="text-sm text-destructive">No hay cajas registradoras activas configuradas.</p>
            ) : (
              <form onSubmit={handleOpenSession} className="grid gap-4 sm:max-w-xl sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="cash-register-select">Caja</Label>
                  <select id="cash-register-select" value={registerId} onChange={(event) => setRegisterId(event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                    {registers.map((register) => <option key={register.id} value={register.id}>{register.name}</option>)}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cash-opening-amount">Fondo inicial</Label>
                  <Input id="cash-opening-amount" type="number" min="0" step="0.01" value={openingAmount} onChange={(event) => setOpeningAmount(event.target.value)} required />
                </div>
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={saving || !registerId}>
                    {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Abrir caja
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-lg">Historial de turnos</CardTitle></CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Aún no hay turnos registrados.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-3 font-medium">Apertura</th>
                  <th className="px-3 py-3 font-medium">Caja / responsable</th>
                  <th className="px-3 py-3 font-medium">Estado</th>
                  <th className="px-3 py-3 text-right font-medium">Fondo</th>
                  <th className="px-3 py-3 text-right font-medium">Esperado</th>
                  <th className="px-3 py-3 text-right font-medium">Contado</th>
                  <th className="px-3 py-3 text-right font-medium">Diferencia</th>
                </tr></thead>
                <tbody className="divide-y">
                  {history.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-3">{formatDateTime(item.openedAt)}</td>
                      <td className="px-3 py-3">{item.registerName}<div className="text-xs text-muted-foreground">{item.userName}</div></td>
                      <td className="px-3 py-3"><Badge variant={item.status === "open" ? "success" : "secondary"}>{item.status === "open" ? "Abierta" : "Cerrada"}</Badge></td>
                      <td className="px-3 py-3 text-right tabular-nums">{formatCurrency(item.openingBalanceCents / 100)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{formatCurrency(item.expectedBalanceCents / 100)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{item.countedBalanceCents === null ? "—" : formatCurrency(item.countedBalanceCents / 100)}</td>
                      <td className={`px-3 py-3 text-right tabular-nums ${item.differenceCents && item.differenceCents !== 0 ? "text-amber-700" : ""}`}>
                        {item.differenceCents === null ? "—" : formatCurrency(item.differenceCents / 100)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={movementDialogOpen} onOpenChange={setMovementDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {movementKind === "cash_in" ? "Registrar entrada" : movementKind === "cash_out" ? "Registrar retiro" : "Registrar gasto"}
            </DialogTitle>
            <DialogDescription>El movimiento afecta el saldo esperado de este turno.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateMovement} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cash-movement-amount">Monto</Label>
              <Input id="cash-movement-amount" type="number" min="0.01" step="0.01" value={movementAmount} onChange={(event) => setMovementAmount(event.target.value)} required autoFocus />
            </div>
            {movementKind === "expense" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="expense-category">Categoría</Label>
                  <Input id="expense-category" value={movementCategory} onChange={(event) => setMovementCategory(event.target.value)} maxLength={100} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="expense-description">Descripción</Label>
                  <Input id="expense-description" value={movementDescriptionText} onChange={(event) => setMovementDescriptionText(event.target.value)} maxLength={240} required />
                </div>
              </>
            )}
            <div className="space-y-2">
              <Label htmlFor="cash-movement-notes">Notas (opcional)</Label>
              <Input id="cash-movement-notes" value={movementNotes} onChange={(event) => setMovementNotes(event.target.value)} maxLength={500} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setMovementDialogOpen(false)} disabled={saving}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Guardar movimiento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={closeDialogOpen} onOpenChange={setCloseDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cerrar turno</DialogTitle>
            <DialogDescription>
              Saldo esperado: {session ? formatCurrency(session.expectedBalanceCents / 100) : "—"}. Ingresa el efectivo contado para calcular la diferencia.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCloseSession} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cash-counted-amount">Efectivo contado</Label>
              <Input id="cash-counted-amount" type="number" min="0" step="0.01" value={countedAmount} onChange={(event) => setCountedAmount(event.target.value)} required autoFocus />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCloseDialogOpen(false)} disabled={saving}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Confirmar cierre
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
