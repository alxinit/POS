import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { MainLayout } from "@/components/layout/main-layout";
import { useAuthStore } from "@/stores/auth-store";
import { readSetupStatus } from "@/services/setup-service";
import { isTauri } from "@tauri-apps/api/core";
import { lazy, Suspense, useEffect, useState } from "react";

const Login = lazy(() =>
  import("@/modules/auth/login").then((module) => ({ default: module.Login })),
);
const SetupWizard = lazy(() =>
  import("@/modules/setup/setup-wizard").then((module) => ({ default: module.SetupWizard })),
);
const Dashboard = lazy(() =>
  import("@/modules/dashboard/dashboard").then((module) => ({ default: module.Dashboard })),
);
const POS = lazy(() =>
  import("@/modules/pos/pos").then((module) => ({ default: module.POS })),
);
const Products = lazy(() =>
  import("@/modules/products/products").then((module) => ({ default: module.Products })),
);
const CashRegister = lazy(() =>
  import("@/modules/cash/cash-register").then((module) => ({ default: module.CashRegister })),
);
const Sales = lazy(() =>
  import("@/modules/sales/sales").then((module) => ({ default: module.Sales })),
);
const Customers = lazy(() =>
  import("@/modules/customers/customers").then((module) => ({ default: module.Customers })),
);
const Inventory = lazy(() =>
  import("@/modules/inventory/inventory").then((module) => ({ default: module.Inventory })),
);
const Suppliers = lazy(() =>
  import("@/modules/suppliers/suppliers").then((module) => ({ default: module.Suppliers })),
);
const Purchases = lazy(() =>
  import("@/modules/purchases/purchases").then((module) => ({ default: module.Purchases })),
);
const Reports = lazy(() =>
  import("@/modules/reports/reports").then((module) => ({ default: module.Reports })),
);
const Users = lazy(() =>
  import("@/modules/users/users").then((module) => ({ default: module.Users })),
);
const Settings = lazy(() =>
  import("@/modules/settings/settings").then((module) => ({ default: module.Settings })),
);

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

function AdminOnly() {
  const user = useAuthStore((state) => state.user);

  return user?.role === "admin" ? <Outlet /> : <Navigate to="/pos" replace />;
}

function AppRoutes() {
  const { isAuthenticated, user } = useAuthStore();

  return (
    <Suspense fallback={<div className="flex min-h-64 items-center justify-center text-surface-500">Cargando módulo...</div>}>
      <Routes>
        <Route path="/login" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <Login />} />
        <Route
          element={
            <ProtectedRoute>
              <MainLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/pos" element={<POS />} />
          <Route path="/cash-register" element={<CashRegister />} />
          <Route path="/sales" element={<Sales />} />
          <Route element={<AdminOnly />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/products" element={<Products />} />
            <Route path="/inventory" element={<Inventory />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/suppliers" element={<Suppliers />} />
            <Route path="/purchases" element={<Purchases />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/users" element={<Users />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Route>
        <Route path="/" element={<Navigate to={user?.role === "admin" ? "/dashboard" : "/pos"} replace />} />
        <Route path="*" element={<Navigate to={user?.role === "admin" ? "/dashboard" : "/pos"} replace />} />
      </Routes>
    </Suspense>
  );
}

function StartupGate() {
  const [startupState, setStartupState] = useState<"checking" | "setup" | "ready" | "error">("checking");
  const [startupError, setStartupError] = useState("");

  useEffect(() => {
    let active = true;
    if (!isTauri()) {
      setStartupState("setup");
      return () => {
        active = false;
      };
    }
    readSetupStatus()
      .then((isSetupComplete) => {
        if (active) setStartupState(isSetupComplete ? "ready" : "setup");
      })
      .catch((error: unknown) => {
        if (active) {
          setStartupError(typeof error === "string" ? error : error instanceof Error ? error.message : String(error));
          setStartupState("error");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (startupState === "checking") {
    return <div className="flex min-h-screen items-center justify-center text-surface-500">Cargando MEDINA POS...</div>;
  }
  if (startupState === "error") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-surface-50 p-6">
        <div role="alert" className="max-w-lg rounded-2xl border border-red-200 bg-white p-6 text-center shadow-card">
          <h1 className="text-lg font-semibold text-surface-900">No se pudo cargar la configuración</h1>
          <p className="mt-2 text-sm text-surface-600">No se pudo consultar la base de datos local:</p>
          <p className="mt-2 break-words font-mono text-xs text-red-700">{startupError}</p>
          <p className="mt-3 text-sm text-surface-600">Reinicia la aplicación o revisa el registro de errores.</p>
        </div>
      </main>
    );
  }

  return (
    <BrowserRouter>
      {startupState === "setup"
        ? (
          <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-surface-500">Cargando configuración...</div>}>
            <SetupWizard onComplete={() => setStartupState("ready")} />
          </Suspense>
        )
        : <AppRoutes />}
    </BrowserRouter>
  );
}

function App() {
  return <StartupGate />;
}

export default App;