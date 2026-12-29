# Trabajo pendiente real

## Estado actual de compilación/entrega — 2026-12-29

- [x] Git inicializado en la raíz y commit inicial creado.
- [x] MSVC x64 y Windows SDK 10.0.26100.0 detectados; Rust usa
  `x86_64-pc-windows-msvc`.
- [x] `cargo check`, `cargo test` (18/18), `cargo fmt --check`,
  `npm test` (25/25), `npm run test:db` (23/23) y `npm run build` pasaron.
- [x] Tauri generó un EXE de release y MSI real en
  `ejecutable\entrega-2026-12-29`.
- [x] Prueba Tauri aislada: setup, login, producto, stock inicial, caja, barcode,
  cobro, historial e inventario; login/venta/stock sobrevivieron al reinicio.
- [ ] Instalar el MSI por máquina y verificar inicio instalado. El paquete
  declara `ALLUSERS=1`; requiere PowerShell elevado y autorización UAC. El
  comando exacto está en `documentation\windows-build-and-installation.md`.
- [ ] No validar contra la base comercial preexistente hasta contar con un
  respaldo verificado y autorización para operar sobre esos datos.

## Fase 0 — Auditoría y matriz

- [x] Inspeccionar estructura React, Rust, servicios, repositorios y migraciones.
- [x] Revisar documentación del estado, pruebas, README y configuración Tauri.
- [x] Investigar las capacidades públicas visibles de SICAR X.
- [x] Crear `SICAR_FEATURE_MATRIX.md`.
- [x] Crear `MEDINA_ROADMAP.md`.
- [x] Crear `MEDINA_ARCHITECTURE.md`.
- [x] Ejecutar build y suites Node/SQLite disponibles.

## Pruebas de plataforma pendientes

- [ ] Instalar el MSI generado después de autorizar UAC. El EXE de release ya
  fue ejecutado desde una carpeta aislada; no se ha instalado en Program Files.
- [ ] Probar instalación, actualización y desinstalación en Windows limpio.
- [ ] Probar el flujo instalado sobre una copia de respaldo, no sobre la base
  comercial existente. El WebView2 Runtime está presente en esta máquina.

Las menciones de ausencia de `link.exe` en notas de fases anteriores son
históricas: el toolchain y las pruebas de compilación ahora están disponibles.
Los módulos no incluidos en la prueba aislada permanecen pendientes por falta
de cobertura de integración específica, no por un bloqueo de MSVC.

## Seguridad y base de datos

- [x] Compilar/verificar el asistente, la autenticación Argon2 y el alta atómica
  del primer administrador en Windows, usando una base de validación aislada.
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
- [x] Ejecutar las pruebas Rust nuevas de cálculo/reparto de devoluciones y
  denegación directa de `return_sale` al cajero (`cargo test`, 18/18).
- [ ] Completar integración real en Tauri de devoluciones y verificar que el
  reembolso en efectivo requiera turno abierto.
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
- [ ] Ejecutar el servicio de devoluciones parciales de extremo a extremo con
  SQLx/Tauri; Node verifica esquema y SQL, no sustituye esa integración.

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
