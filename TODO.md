# Trabajo pendiente real

## Fase 0 — Auditoría y matriz

- [x] Inspeccionar estructura React, Rust, servicios, repositorios y migraciones.
- [x] Revisar documentación del estado, pruebas, README y configuración Tauri.
- [x] Investigar las capacidades públicas visibles de SICAR X.
- [x] Crear `SICAR_FEATURE_MATRIX.md`.
- [x] Crear `MEDINA_ROADMAP.md`.
- [x] Crear `MEDINA_ARCHITECTURE.md`.
- [x] Ejecutar build y suites Node/SQLite disponibles.

## Bloqueante del entorno Windows

- [ ] Modificar Visual Studio Community 2026 para instalar
  `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` y un Windows SDK
  compatible (por ejemplo, `Microsoft.VisualStudio.Component.Windows11SDK.26100`).
  La instancia está instalada, pero no contiene MSVC ni SDK; faltan `link.exe`,
  `vcvars64.bat` y las carpetas `Windows Kits\10\Include`, `Lib` y `bin`.
  Esta sesión no es administradora; no se ejecutó ni se intentó eludir UAC.
  Después, comprobar `VsDevCmd.bat`, repetir `cargo check`, `cargo test`,
  `npm run tauri -- dev` y generar el instalador.
- [ ] Generar y probar el instalador Tauri en Windows 10/11.
- [ ] Cuando se instalen MSVC/SDK, ejecutar `ejecutable\compilar.cmd` desde
  Developer Command Prompt, validar que `ejecutable\MEDINA-POS.exe` inicia,
  persiste SQLite y funciona en un Windows limpio con WebView2.

## Seguridad y base de datos

- [ ] Compilar/verificar el asistente, la autenticación Argon2 y el alta atómica
  del primer administrador en Windows.
- [ ] Ejecutar la matriz ampliada de permisos Rust y pruebas de invocación de
  comandos desde una cuenta cajero; cubrir catálogo, inventario, ventas,
  clientes, caja, proveedores, compras, reportes, usuarios, configuración y
  respaldos cuando MSVC esté disponible.
- [ ] Compilar y probar los comandos SQLx/RBAC del catálogo con la toolchain
  Windows disponible.
- [ ] Compilar y probar los comandos SQLx/RBAC de caja; verificar turnos,
  movimientos, gastos, idempotencia y diferencias en backend nativo.
- [ ] Compilar y probar los comandos SQLx/RBAC de ventas; probar
  autorización de cajero, idempotencia, IVA incluido/desglosado y su snapshot,
  pagos divididos, reversiones completas y parciales, selección de turno,
  inventario, caja, reintentos concurrentes y rollback en backend nativo.
- [ ] Ejecutar las pruebas Rust nuevas de cálculo/reparto de devoluciones y
  denegación directa de `return_sale` al cajero cuando MSVC esté disponible;
  completar integración real en Tauri y verificar que la caja de efectivo
  requiera turno abierto para el reembolso.
- [ ] Compilar y probar el CRUD/RBAC de clientes y la selección en POS en
  backend nativo.
- [ ] Compilar y probar movimientos idempotentes de inventario/RBAC en SQLx
  una vez disponible el linker de Windows.
- [ ] Compilar y probar los agregados RBAC del dashboard en Tauri nativo.
- [ ] Compilar y probar CRUD/RBAC, auditoría y agregados de proveedores en Tauri
  nativo; Rust aún no pudo compilarse por falta de `link.exe`.
- [ ] Compilar y probar recepción transaccional/idempotente de compras, costo,
  existencias, movimientos y RBAC en Tauri nativo; Rust aún no pudo compilarse
  por falta de `link.exe`.
- [ ] Compilar y probar agregados, periodos permitidos y RBAC de reportes en
  Tauri nativo; Rust aún no pudo compilarse por falta de `link.exe`.
- [ ] Compilar y probar administración/RBAC de usuarios, último administrador,
  hashes Argon2 y revocación de sesiones en Tauri nativo; Rust aún no pudo
  compilarse por falta de `link.exe`.
- [ ] Compilar y probar lectura/actualización transaccional de configuración y
  autorización `settings:manage` en Tauri nativo; Rust aún no pudo compilarse
  por falta de `link.exe`.
- [ ] Compilar y ejecutar creación/restauración de respaldos con SQLx/Tauri;
  comprobar cierre y reinicio real, recuperación automática y snapshot previo
  en Windows con el linker MSVC disponible.
- [ ] Compilar y probar el bloqueo persistente de cinco intentos/15 minutos en
  Tauri nativo; la prueba Rust está escrita pero falta MSVC `link.exe`.
- [ ] Completar pruebas Rust de migraciones, persistencia y restricciones.

## Operaciones comerciales

- [x] Implementar configuración editable posterior al asistente.
- [x] Implementar snapshots SQLite consistentes, verificados y restauración
  preparada para el siguiente arranque con copia automática previa.
- [x] Implementar esquema, servicio transaccional y UI admin para devoluciones
  parciales, historial, idempotencia, cálculo histórico, inventario y caja;
  pruebas SQLite cubren devoluciones sucesivas, rollback y locking concurrente.
- [ ] Ejecutar el servicio y las pruebas unitarias/RBAC de devoluciones con
  SQLx en Windows después de instalar el toolchain MSVC/SDK; Node sólo verifica
  SQLite, no invoca `return_sale`.

## Frontend y entrega

- [ ] Verificar en Tauri los tickets imprimibles/PDF y probar impresoras de
  58/80 mm en hardware compatible y completar la selección de impresora.
- [x] Seleccionar logotipos PNG/JPEG/WebP, limitar tamaño y persistirlos en
  SQLite; incrustarlos en los tickets y validar formato también en Rust.
- [ ] Verificar tema claro/oscuro, contraste, accesibilidad y tamaños de
  ventana en Tauri/Windows.
- [ ] Validar en WebView2 nativo el flujo admin de devolución parcial,
  confirmaciones, tickets reimpresos y persistencia después de reiniciar.
- [ ] Añadir pruebas de interfaz e integración; vigilar el tamaño del bundle en
  las siguientes compilaciones de producción.
