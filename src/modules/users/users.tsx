import * as React from "react";
import { z } from "zod";
import { Edit2, Loader2, Plus, Search, ShieldCheck, UserRound, UserRoundCheck, UserRoundX } from "lucide-react";
import { toast } from "sonner";
import { createUser, listUsers, updateUser, type UserRecord, type UserRole } from "@/services/user-service";
import { useAuthStore } from "@/stores/auth-store";
import { formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const roleSchema = z.enum(["admin", "cashier"]);
const createSchema = z.object({
  username: z.string().trim().min(3, "El usuario debe tener al menos 3 caracteres.").max(64).regex(/^[A-Za-z0-9._-]+$/, "Usa letras, números, punto, guion o guion bajo."),
  name: z.string().trim().min(1, "Escribe el nombre.").max(120, "El nombre admite hasta 120 caracteres."),
  role: roleSchema,
  password: z.string().min(12, "La contraseña debe tener al menos 12 caracteres.").max(256, "La contraseña admite hasta 256 caracteres."),
});
const editSchema = z.object({
  name: z.string().trim().min(1, "Escribe el nombre.").max(120, "El nombre admite hasta 120 caracteres."),
  role: roleSchema,
  password: z.union([z.literal(""), z.string().min(12, "La contraseña debe tener al menos 12 caracteres.").max(256, "La contraseña admite hasta 256 caracteres.")]),
});

type UserFormValues = {
  username: string;
  name: string;
  role: UserRole;
  password: string;
};
const emptyForm: UserFormValues = { username: "", name: "", role: "cashier", password: "" };

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

export function Users() {
  const sessionToken = useAuthStore((state) => state.sessionToken);
  const currentUser = useAuthStore((state) => state.user);
  const [users, setUsers] = React.useState<UserRecord[]>([]);
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingUser, setEditingUser] = React.useState<UserRecord | null>(null);
  const [values, setValues] = React.useState<UserFormValues>(emptyForm);
  const [errors, setErrors] = React.useState<Partial<Record<keyof UserFormValues, string>>>({});

  React.useEffect(() => {
    if (!sessionToken) {
      setLoadError("Inicia sesión para consultar los usuarios.");
      setLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      listUsers(sessionToken, search.trim())
        .then((records) => {
          if (!active) return;
          setUsers(records);
          setLoadError(null);
        })
        .catch((error: unknown) => {
          if (!active) return;
          const message = errorMessage(error);
          setLoadError(message);
          toast.error("No se pudo cargar el directorio de usuarios", { description: message });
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

  function openCreate() {
    setEditingUser(null);
    setValues(emptyForm);
    setErrors({});
    setDialogOpen(true);
  }

  function openEdit(user: UserRecord) {
    setEditingUser(user);
    setValues({ username: user.username, name: user.name, role: user.role, password: "" });
    setErrors({});
    setDialogOpen(true);
  }

  function updateField(field: keyof UserFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionToken) return;
    const validation = (issues: z.ZodIssue[]) => {
      const nextErrors: Partial<Record<keyof UserFormValues, string>> = {};
      for (const issue of issues) {
        const field = issue.path[0] as keyof UserFormValues | undefined;
        if (field && !nextErrors[field]) nextErrors[field] = issue.message;
      }
      setErrors(nextErrors);
    };
    if (editingUser) {
      const parsed = editSchema.safeParse({ name: values.name, role: values.role, password: values.password });
      if (!parsed.success) {
        validation(parsed.error.issues);
        return;
      }
    } else {
      const parsed = createSchema.safeParse(values);
      if (!parsed.success) {
        validation(parsed.error.issues);
        return;
      }
    }
    setSaving(true);
    try {
      if (editingUser) {
        const parsed = editSchema.parse({ name: values.name, role: values.role, password: values.password });
        await updateUser(sessionToken, {
          userId: editingUser.id,
          name: parsed.name,
          role: parsed.role,
          active: editingUser.active,
          password: parsed.password || null,
        });
      } else {
        const parsed = createSchema.parse(values);
        await createUser(sessionToken, parsed);
      }
      setDialogOpen(false);
      toast.success(editingUser ? "Usuario actualizado" : "Usuario creado");
      try {
        setUsers(await listUsers(sessionToken, search.trim()));
        setLoadError(null);
      } catch (refreshError: unknown) {
        const message = errorMessage(refreshError);
        setLoadError(message);
        toast.error("El usuario se guardó, pero no se pudo actualizar la lista", { description: message });
      }
    } catch (error: unknown) {
      toast.error("No se pudo guardar el usuario", { description: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  async function changeActive(user: UserRecord, active: boolean) {
    if (!sessionToken) return;
    if (!active && !window.confirm(`¿Desactivar la cuenta de ${user.name}? No podrá volver a iniciar sesión.`)) return;
    setSaving(true);
    try {
      await updateUser(sessionToken, {
        userId: user.id,
        name: user.name,
        role: user.role,
        active,
        password: null,
      });
      setUsers((current) => current.map((record) => record.id === user.id ? { ...record, active } : record));
      toast.success(active ? "Cuenta reactivada" : "Cuenta desactivada");
    } catch (error: unknown) {
      toast.error("No se pudo cambiar el estado de la cuenta", { description: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  const fieldError = (field: keyof UserFormValues) => errors[field]
    ? <span role="alert" className="text-xs text-destructive">{errors[field]}</span>
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Usuarios y permisos</h1>
          <p className="mt-1 text-sm text-muted-foreground">Administra las cuentas y roles protegidos por autorización en backend.</p>
        </div>
        <Button onClick={openCreate}><Plus className="mr-2 h-4 w-4" /> Nuevo usuario</Button>
      </div>

      {loadError && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">{loadError}</div>}

      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-lg"><ShieldCheck className="h-5 w-5 text-primary" /> Cuentas <Badge variant="secondary">{users.length}</Badge></CardTitle>
          <div className="relative sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar nombre o usuario" className="pl-9" aria-label="Buscar usuarios" />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando usuarios…</div>
          ) : users.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">{search ? "No hay usuarios que coincidan." : "No hay cuentas."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground"><th className="px-3 py-3 font-medium">Cuenta</th><th className="px-3 py-3 font-medium">Rol</th><th className="px-3 py-3 font-medium">Estado</th><th className="px-3 py-3 font-medium">Creada</th><th className="px-3 py-3 text-right font-medium">Acciones</th></tr></thead>
                <tbody className="divide-y">
                  {users.map((user) => (
                    <tr key={user.id} className="hover:bg-muted/40">
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2 font-medium"><UserRound className="h-4 w-4 text-muted-foreground" />{user.name}{currentUser?.id === user.id && <Badge variant="outline">Tú</Badge>}</div>
                        <div className="pl-6 text-xs text-muted-foreground">{user.username}</div>
                      </td>
                      <td className="px-3 py-3"><Badge variant={user.role === "admin" ? "medina" : "secondary"}>{user.role === "admin" ? "Administrador" : "Cajero"}</Badge></td>
                      <td className="px-3 py-3"><Badge variant={user.active ? "success" : "secondary"}>{user.active ? "Activo" : "Inactivo"}</Badge></td>
                      <td className="px-3 py-3 text-muted-foreground">{formatDateTime(user.createdAt)}</td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" size="sm" onClick={() => openEdit(user)} aria-label={`Editar usuario ${user.username}`}><Edit2 className="h-4 w-4" /></Button>
                          {user.id !== currentUser?.id && (
                            <Button variant="outline" size="sm" disabled={saving} onClick={() => void changeActive(user, !user.active)} aria-label={user.active ? `Desactivar usuario ${user.username}` : `Reactivar usuario ${user.username}`}>
                              {user.active ? <UserRoundX className="h-4 w-4 text-destructive" /> : <UserRoundCheck className="h-4 w-4 text-green-600" />}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-muted-foreground">Las cuentas inactivas no pueden iniciar sesión. Los cambios de rol, estado o contraseña revocan sus sesiones existentes.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingUser ? "Editar cuenta" : "Crear cuenta"}</DialogTitle>
            <DialogDescription>Las contraseñas se almacenan con Argon2; nunca se guardan en texto plano.</DialogDescription>
          </DialogHeader>
          <form id="user-form" onSubmit={handleSubmit} className="space-y-4">
            {!editingUser && (
              <div className="space-y-2">
                <Label htmlFor="user-username">Nombre de usuario *</Label>
                <Input id="user-username" value={values.username} onChange={(event) => updateField("username", event.target.value)} maxLength={64} autoFocus autoComplete="username" />
                {fieldError("username")}
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="user-name">Nombre visible *</Label>
              <Input id="user-name" value={values.name} onChange={(event) => updateField("name", event.target.value)} maxLength={120} autoFocus={Boolean(editingUser)} />
              {fieldError("name")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-role">Rol *</Label>
              <select id="user-role" value={values.role} onChange={(event) => updateField("role", event.target.value)} disabled={editingUser?.id === currentUser?.id} className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm">
                <option value="cashier">Cajero</option>
                <option value="admin">Administrador</option>
              </select>
              {editingUser?.id === currentUser?.id && <p className="text-xs text-muted-foreground">No puedes cambiar tu propio rol.</p>}
              {fieldError("role")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-password">{editingUser ? "Nueva contraseña (opcional)" : "Contraseña *"}</Label>
              <Input id="user-password" type="password" value={values.password} onChange={(event) => updateField("password", event.target.value)} minLength={12} maxLength={256} autoComplete="new-password" />
              {editingUser && <p className="text-xs text-muted-foreground">Déjala vacía para conservar la contraseña actual.</p>}
              {fieldError("password")}
            </div>
            {editingUser && <p className="text-xs text-muted-foreground">Cuenta: {editingUser.username} · {editingUser.active ? "activa" : "inactiva"}</p>}
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="user-form" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingUser ? "Guardar cambios" : "Crear usuario"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
