# POS

Aplicación de punto de venta de escritorio para Windows, construida con Tauri 2,
React, TypeScript y SQLite local.

## Estado de implementación

- La interfaz web se compila y puede ejecutarse con Vite.
- Tauri inicializa SQLite en el directorio persistente de datos y aplica
  migraciones al iniciar. Rust/Tauri se compilaron en Windows con MSVC x64 y
  Windows SDK 10.0.26100.0.
- El asistente inicial, alta transaccional del administrador y autenticación
  Argon2 se probaron en Tauri usando una base aislada. El login limita a cinco
  los fallos por usuario en 15 minutos y aplica un bloqueo temporal de otros
  15 minutos.
- El asistente inicial y login se conectan a comandos Tauri/SQLite; el primer
  administrador usa Argon2 y no hay claves predeterminadas.
- El catálogo de productos, categorías y marcas ya tiene consultas y operaciones
  SQLite transaccionales, autorizadas en backend. Se creó un producto y stock
  inicial en una prueba nativa aislada; cajeros no pueden abrir rutas
  administrativas.
- La caja ya cuenta con apertura/cierre de turno, entradas, retiros, gastos,
  historial y diferencias de efectivo, con autorización por rol e idempotencia.
  Se verificó apertura de caja y cobro efectivo en Tauri; faltan pruebas de
  cierre, arqueos y movimientos menos comunes.
- El POS consulta productos reales y registra ventas mediante un servicio
  transaccional: valida precios, impuestos, descuentos y existencias en Rust,
  guarda pagos, movimientos de inventario y efectivo, y admite reintentos
  idempotentes. Se probó una venta en efectivo por IPC en Tauri; pagos divididos
  y devoluciones aún requieren integración visual adicional.
- El historial presenta ventas propias al cajero y todas al administrador;
  ambos pueden consultar/reimprimir sus tickets o guardarlos como PDF desde el
  diálogo de impresión del sistema. El ticket ofrece anchos de 58 y 80 mm; la
  salida física depende del controlador y no se ha comprobado con impresoras.
- El directorio de clientes ofrece alta, edición, desactivación, búsqueda,
  datos de contacto e importes/número de compras. Administradores gestionan
  registros; cajeros sólo pueden buscar y asociar clientes en el POS.
- El directorio de proveedores permite búsqueda, alta, edición y desactivación
  lógica; muestra los importes y número de compras recibidas. El backend exige
  permiso administrativo y audita las modificaciones.
- Compras permite recibir productos de un proveedor, consultar el historial y
  ver los detalles. El backend calcula los importes y, en una operación
  idempotente, actualiza existencias/costo y registra movimientos de inventario
  y auditoría dentro de una transacción.
- Inventario permite registrar entradas y salidas, muestra existencias y
  movimientos recientes, e impide salidas que excedan el stock. Los ajustes se
  auditan y son idempotentes para evitar duplicaciones al reintentar.
- El dashboard consulta ventas, productos, clientes, alertas, historial y caja
  desde SQLite y permite exportar un resumen CSV. Reportes agrega ventas por
  periodo, pagos, productos y exportación CSV; la ganancia sólo se informa si
  las ventas del periodo tienen costos históricos persistidos.
- El EXE `POS.exe` y el MSI `POS_0.1.0_x64_en-US.msi` se generaron en
  `ejecutable/entrega-3246`. El MSI es por máquina y su instalación aún
  requiere autorización UAC; los artefactos preexistentes no se sobrescribieron.
- La prueba nativa de smoke test usó un identificador y SQLite aislados, y
  verificó que venta y existencias persisten después de reiniciar. No se tocó
  la base comercial que ya existía en el perfil del usuario.
- Usuarios permite crear, editar, activar/desactivar cuentas y cambiar entre
  administrador y cajero. Las contraseñas se hashean con Argon2; el backend
  protege el último administrador, impide la autodesactivación y revoca sesiones
  cuando cambian roles, estado o contraseña.
- Configuración permite editar el perfil comercial, impuestos, inventario y
  preferencias de ticket; el backend exige permiso administrativo, valida los
  datos y actualiza las tablas relacionadas en una transacción auditada.
- La moneda y los datos comerciales/fiscales se aplican en POS e historial. Los
  logotipos locales PNG/JPEG/WebP (máximo 256 KiB) se validan y guardan en
  SQLite para incluirse en el ticket. La impresión usa el diálogo del sistema;
  la selección automática por nombre de impresora todavía no está integrada.
- Respaldos permite crear snapshots SQLite consistentes, listarlos y preparar
  una restauración validada. La sustitución ocurre antes de abrir el pool en el
  siguiente arranque y conserva una copia de seguridad automática del estado
  previo; el flujo de reinicio requiere todavía validación en Tauri nativo.
- El botón de tema alterna entre modo claro y oscuro, guarda la preferencia en
  el dispositivo y respeta la preferencia del sistema en el primer inicio.
- Las migraciones declaran tablas de usuarios/permisos, perfil comercial,
  impuestos, catálogo, clientes, proveedores, compras, ventas, pagos,
  inventario, caja y auditoría.
- Consulta [PROJECT_STATUS.md](./PROJECT_STATUS.md), [TODO.md](./TODO.md) y
  [TEST_REPORT.md](./TEST_REPORT.md) para el estado clasificado, pendientes y
  pruebas reales. La auditoría funcional y el plan de evolución están en
  [SICAR_FEATURE_MATRIX.md](./SICAR_FEATURE_MATRIX.md),
  [MEDINA_ROADMAP.md](./MEDINA_ROADMAP.md) y
  [MEDINA_ARCHITECTURE.md](./MEDINA_ARCHITECTURE.md).

## Arquitectura

- `src/`: interfaz React, componentes y módulos de negocio.
- `src-tauri/src/lib.rs`: inicialización Tauri y del pool SQLite.
- `src-tauri/src/database/`: inicialización SQLx y migraciones.
- `src-tauri/src/commands/`, `services/`, `repositories/` y `models/`:
  configuración inicial y editable, autenticación, catálogo, clientes,
  proveedores, inventario, compras, reportes, respaldos, usuarios, caja y ventas.
- Los reportes administrativos se consultan mediante comandos protegidos de
  SQLx/SQLite.
- `src-tauri/migrations/`: cambios versionados del esquema.

SQLite guarda importes como enteros en centavos y cantidades como valores
numéricos. Catálogo, clientes, inventario, caja y ventas usan transacciones.
Rust y Tauri compilan con MSVC/Windows SDK; la cobertura de integración
pendiente está listada en [TODO.md](./TODO.md). La base se crea dentro del
directorio de datos de POS del usuario, no en la carpeta de compilación.

## Requisitos de desarrollo

- Windows 10/11, Rust/Cargo, Node.js y npm.
- Dependencias de escritorio de Tauri para Windows, incluido WebView2.
- Frontend: React 19, Vite, TypeScript, Tailwind CSS, Zustand, TanStack Table,
  Recharts y Zod (ya declaradas en `package.json`).
- Backend: Tauri 2 y SQLx con SQLite (SQLx se declara en
  `src-tauri/Cargo.toml`).

## Desarrollo

Desde esta carpeta:

```powershell
npm install
npm run tauri -- dev
```

Para compilar el frontend: `npm run build`. Para validar migraciones y
restricciones SQLite con la versión de Node instalada: `npm run test:db`.
Las migraciones SQLx se ejecutan automáticamente al abrir la aplicación nativa.
Los prerrequisitos MSVC/Windows SDK y los procedimientos de compilación,
instalación, actualización y persistencia están en
[documentation/windows-build-and-installation.md](./documentation/windows-build-and-installation.md).
# POS
