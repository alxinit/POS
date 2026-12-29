# MEDINA POS — estado real del proyecto

## Auditoría Fase 0 — 2026-12-29

Se completó la inspección documental, estructural y de pruebas de la Fase 0.
Se generaron `SICAR_FEATURE_MATRIX.md`, `MEDINA_ROADMAP.md` y
`MEDINA_ARCHITECTURE.md`.

- Se verificaron 13 migraciones SQL versionadas y los módulos React/Rust
  existentes.
- `npm run build` pasó con 3071 módulos transformados.
- `npm test` pasó 25/25 pruebas Node.
- `npm run test:db` pasó 23/23 pruebas SQLite.
- Las pruebas Rust/Tauri/WebView2, hardware físico y el instalador siguen
  bloqueados por la ausencia de MSVC, Windows SDK y linker `link.exe`.
- La matriz distingue evidencia de pantalla, esquema, SQL, backend y ejecución
  nativa; no declara terminado lo que sólo tiene una ruta React o migración.

Fecha de auditoría: 2026-12-26

## Resumen

El proyecto parte de una plantilla Tauri 2 + React. Tiene asistente inicial,
autenticación, catálogo, caja y un flujo inicial de ventas conectados a SQLite.
El frontend compila y las migraciones/persistencia de ventas pasan pruebas
SQLite; los comandos y servicios Rust aún no se han compilado ni probado en
Windows porque falta el linker MSVC `link.exe`.

## Clasificación por funcionalidad

| Funcionalidad | Estado | Evidencia |
| --- | --- | --- |
| Toolchain y dependencias frontend | TERMINADA Y VERIFICADA | Versiones inspeccionadas; `npm run build` termina correctamente. |
| Interfaz de navegación y layout | IMPLEMENTADA PERO NO VERIFICADA COMPLETAMENTE | Dashboard, POS, productos y caja compilan; no hay prueba de todos los tamaños, temas y rutas con Tauri nativo. |
| Tema claro/oscuro | IMPLEMENTADO PERO NO VERIFICADO EN TAURI | Alternador persistente en el encabezado, detección inicial de preferencia del sistema y estilos de superficie/contraste oscuro; falta revisión visual/accesible en Windows. |
| Asistente inicial | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Siete pasos capturan negocio, giros, impuestos, inventario, tickets y administrador. La UI se recorrió en navegador; guardar está desactivado fuera de Tauri. Backend transaccional aún no pudo compilarse. |
| Creación del primer administrador | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Se crea dentro de la transacción de configuración y contraseña usa Argon2; sin credenciales predeterminadas. |
| Inicio/cierre de sesión | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Comandos Tauri validan credenciales Argon2, guardan intentos fallidos por usuario en SQLite, bloquean tras cinco fallos por 15 minutos y mantienen tokens en memoria con expiración por inactividad de 12 horas. No se verificó con ejecución nativa. |
| Política CSP de Tauri | IMPLEMENTADA Y CONFIGURADA | La compilación de producción permite sólo recursos locales, IPC y datos de imagen; deshabilita objetos embebidos. La CSP de desarrollo permite HMR únicamente en localhost y puertos Vite configurados. `tauri info` lee la política; la aplicación WebView nativa aún requiere MSVC para validación de ejecución. |
| Dashboard | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Consulta ventas de hoy/ayer, transacciones, unidades, productos/clientes activos, existencias bajas, seis ventas recientes, ventas de siete días, productos más vendidos de 30 días y caja abierta; incluye gráficas reales y exportación CSV. UI y consultas SQLite fixture pasaron; Rust no se pudo compilar por `link.exe`. |
| Punto de venta | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Busca productos reales, controla turno, carrito y métodos de pago; ahora admite cobro dividido entre efectivo/tarjeta/transferencia. Rust exige que los importes asignados sumen exactamente el total, calcula cambio sobre la parte en efectivo y registra sólo ese efectivo en caja dentro de la venta idempotente/transaccional. UI, persistencia de pagos múltiples e informes por método pasan build/Node; falta ejecutar Rust nativo. |
| Productos | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Catálogo conectado a consultas SQLite; alta/edición/desactivación transaccionales con auditoría, stock inicial y validación de SKU/código. Frontend usa comandos Tauri y configuración real de impuestos/inventario. `npm run build` pasó; backend no compila aún por falta de `link.exe`. |
| Inventario y movimientos | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Vista de existencias y movimientos; admin puede registrar entradas/salidas con validación, stock no negativo para salidas, permiso backend, auditoría y clave idempotente. Aplicación SQLx no se ejecutó por falta de `link.exe`; esquema/índice sí pasan prueba SQLite. |
| Categorías y marcas | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Consulta y alta SQLite mediante comandos autorizados; sin pruebas de ejecución nativa por falta de `link.exe`. |
| Clientes | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | CRUD, datos de contacto, resumen e historial de compras con tickets conectados a SQLite. Admin gestiona y consulta historial; ambos roles usan en POS una búsqueda limitada a id/nombre/teléfono/correo. `npm run build` y pruebas SQLite pasan; SQLx/Rust no se compilaron por falta de `link.exe`. |
| Proveedores | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Directorio con alta, edición, desactivación, búsqueda, contacto y totales/número de compras recibidas. Backend requiere `suppliers:manage`, valida datos y registra auditoría transaccional; pruebas SQLite cubren agregados y filtro de inactivos. Los comandos Rust aún no están compilados en Windows por falta de `link.exe`. |
| Ventas, historial y devoluciones parciales | IMPLEMENTADAS; FRONTEND/SQL VERIFICADOS, RUST/TAURI NATIVO PENDIENTES | Administrador puede devolver cantidades parciales o el saldo completo después de otras devoluciones; el cajero sigue limitado por `sales:refund` verificado en Rust. La migración 0013 registra unidades devueltas, motivo, usuario autorizador, historial, asignación de reembolsos, movimientos de inventario/caja y estado activo/parcial/devuelto. El backend calcula centavos con snapshots de venta, actualiza cantidades con condición atómica y ejecuta el flujo en una transacción; solicitudes usan clave idempotente. Reportes, dashboard, clientes y tickets descuentan/muestran devoluciones parciales. Build y pruebas SQLite pasan; SQLx/Rust, IPC y WebView2 no se han ejecutado por falta de `link.exe`. |
| Caja, turnos, gastos | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Apertura/cierre transaccionales, entradas/retiros/gastos, saldo esperado, diferencia, historial limitado y claves idempotentes; cajero opera sólo sus turnos y admin puede consultar todos. Frontend compila; falta compilar/probar backend nativo. |
| Compras y recepción | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Registro de recepción con proveedor opcional, líneas de producto, costo unitario y notas; el backend valida y recalcula importes, actualiza existencias y último costo, añade movimientos de inventario y auditoría en una transacción idempotente. Incluye historial y detalle. SQLx/Rust todavía no pudo compilarse por falta de `link.exe`; consultas/esquema SQLite y build frontend se verifican por separado. |
| Reportes | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Resumen de ventas por periodo, tendencia diaria, métodos de pago, productos más vendidos, descuentos/impuestos y exportación CSV; consulta SQLite bajo `reports:read`. La migración 0008 guarda costo histórico al vender; no se inventan ganancias de ventas anteriores sin ese dato. Build y pruebas Node cubren frontend y SQL, no los comandos Rust nativos. |
| Usuarios, roles y permisos | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Panel admin de cuentas: alta, edición, Argon2, roles admin/cajero y activación/desactivación. Backend exige `users:manage`, protege el último administrador, impide autodesactivación y revoca sesiones al cambiar rol/estado/contraseña. La compilación Rust/Tauri y pruebas nativas siguen bloqueadas por `link.exe`. |
| Matriz RBAC en backend | IMPLEMENTADA, PRUEBA AMPLIADA NO EJECUTADA | Revisión de comandos/servicios: operaciones administrativas consultan permisos en Rust; caja limita turnos/movimientos a su propietario salvo admin y ventas filtra historial propio del cajero. El test Rust incluye un intento directo del cajero de llamar `reverse_sale` y comprueba denegación sin escritura; falta ejecutarlo con MSVC. |
| Configuración | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Pantalla para consultar/editar perfil comercial, impuestos y moneda, inventario y ticket. Los comandos requieren `settings:manage`, validan el payload y guardan perfil, tasa estándar, impuestos, inventario, ticket y auditoría dentro de una transacción. Moneda, preferencias y logotipo local PNG/JPEG/WebP (máximo 256 KiB) se aplican en POS/historial; selector y vista previa se probaron en navegador. El nombre de impresora no omite el diálogo del sistema. Rust/Tauri no se ha podido compilar por falta de `link.exe`. |
| SQLite y migraciones | IMPLEMENTADA PERO NO VERIFICADA COMPLETAMENTE | Trece migraciones aplicadas con SQLite de Node (34 tablas), con reversión completa, devoluciones parciales y snapshot del tratamiento de IVA por línea; los tests SQLx/Rust no pudieron compilar por falta de `link.exe`. |
| Inicialización de base persistente | IMPLEMENTADA PERO NO VERIFICADA COMPLETAMENTE | Código usa el directorio de datos de Tauri; no se ejecutó la aplicación nativa para confirmar la ruta en Windows. |
| Respaldos y restauración | IMPLEMENTADA PERO NO VERIFICADA EN TAURI | Crea snapshots locales con `VACUUM INTO`, valida integridad y claves foráneas, exige `backups:manage`, audita operaciones y conserva los respaldos en datos de usuario. La restauración se prepara, cierra la app y se aplica antes de abrir el pool en el siguiente arranque; se guarda un snapshot automático previo. SQLx/Tauri no se pudo compilar por falta de `link.exe`. |
| Tickets, impresión y PDF | IMPLEMENTADA PERO NO VERIFICADA EN WINDOWS | Ticket reimprimible desde la venta y el historial, con ancho 58/80 mm, impresión/guardar como PDF desde diálogo del sistema, imágenes locales incrustadas PNG/JPEG/WebP limitadas y validadas por backend e información fiscal/de contacto del negocio. No se ha validado hardware físico ni la ventana de impresión en Tauri nativo. |
| Compilación frontend | TERMINADA Y VERIFICADA | `npm run build` pasa; chunk principal 453.45 kB, gráficas compartidas 430.88 kB y módulo dashboard 27.17 kB. |
| Compilación, ejecución e instalador Windows | BLOQUEADA POR EL ENTORNO | Está instalado Visual Studio Community 2026 (18.11), pero no su componente MSVC `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` ni Windows SDK (p. ej. `Microsoft.VisualStudio.Component.Windows11SDK.26100`); no existen `link.exe`, `vcvars64.bat` ni directorios SDK. La sesión no es administradora. No existe un `.exe` nativo previo. Se preparó `ejecutable\\compilar.cmd`, que comprueba prerrequisitos y compilará/copiará el `.exe` real con Tauri `--no-bundle` cuando MSVC/SDK estén instalados. No se repitió una compilación que falló por el mismo prerrequisito; WebView2 e instalador siguen sin probarse. |
| Git | NO DISPONIBLE | La carpeta del proyecto no contiene repositorio Git; no se creó ningún commit. |

## Arquitectura presente

- Frontend: `src/`, React 19, TypeScript, Vite, Tailwind CSS, Zustand y
  componentes Radix. Login, dashboard, productos, clientes, proveedores,
  inventario, caja, POS e historial de ventas están conectados a sus servicios.
- Backend: `src-tauri/src/lib.rs` inicializa un pool SQLx/SQLite y registra
  comandos de configuración inicial, autenticación, catálogo, clientes,
  proveedores, compras, inventario, caja y ventas. Estos módulos usan
  repositorios, servicios, permisos y transacciones; reportes usan comandos de
  consulta con permisos administrativos.
- Persistencia: las migraciones `0001`-`0013` declaran el esquema, roles,
  permisos, registradora principal, acceso de consulta de clientes, compras
  idempotentes y reversiones de ventas; productos, clientes, inventario, caja,
  proveedores, compras y ventas tienen servicios.

## Correcciones de auditoría

- Se configuró la resolución Vite del alias `@`, que impedía servir la app.
- Se alineó el CSS con Tailwind 3 para eliminar una directiva incompatible.
- Se actualizó el título e idioma de la aplicación a MEDINA POS/español.
- Dashboard consulta datos reales y exporta CSV; el POS registra operaciones
  persistentes, sin confirmar pagos simulados.
- Se añadieron pruebas automatizadas de migración, claves foráneas, stock no
  negativo y sesión única de caja (`npm run test:db`).
- Se agregó el asistente de configuración inicial transaccional con categorías
  sugeridas, valores fiscales/inventario/ticket y alta del primer administrador.
- Se eliminaron credenciales demo y persistencia de autenticación en
  `localStorage`; login usa Argon2 y sesiones en memoria.
- Migración 0002 siembra roles y permisos y agrega configuración comercial,
  tasas fiscales y auditoría.
- Se dividieron setup, login, dashboard, POS y productos en chunks separados;
  el chunk principal quedó por debajo del umbral de Vite.
- Se conectó el módulo de productos a comandos SQLite para búsqueda/listado,
  alta, edición, desactivación, categorías, marcas y configuración fiscal/de
  inventario. El backend registra movimientos de existencia inicial y auditoría
  dentro de transacciones.
- Se restringieron las rutas administrativas al rol admin; el cajero ve POS,
  caja e historial de sus propias ventas. La protección se conserva en RBAC
  backend.
- Se agregó migración de caja con registradora principal, permiso de operación
  propia para admin/cajero y claves idempotentes para aperturas/movimientos.
- Se conectó caja a SQLite para apertura/cierre, entradas, retiros y gastos con
  auditoría transaccional. El saldo esperado considera entradas, salidas, gastos
  y ventas en efectivo; se impiden retiros/gastos superiores al efectivo.
- El cajero consulta y opera sus turnos; el administrador puede consultar todos
  los turnos y asistir en el cierre. La ruta de caja está habilitada para ambos.
- Se conectó el POS a búsqueda SQLite y al servicio transaccional de ventas;
  el backend valida y recalcula importes y aplica pagos, movimientos de
  inventario/caja y auditoría en una transacción. Cajeros no pueden aplicar
  descuentos, y la clave de solicitud evita duplicar una venta al reintentar.
- Se habilitó el historial para ambos roles; los cajeros sólo reciben sus
  propias ventas mediante autorización y filtro de repositorio. Se añadió
  detalle de ticket reimprimible y estilos de impresión para 58/80 mm y PDF
  mediante el diálogo del sistema.
- La compilación frontend, las nueve pruebas SQLite de migración/persistencia y
  `cargo fmt --check` pasan tras conectar ventas; esto no sustituye la
  compilación ni las pruebas de los servicios Rust.
- Se conectó el directorio de clientes a CRUD SQLite autorizado en Rust, con
  auditoría transaccional, validación y resumen de compras completadas. La
  migración 0005 habilita lectura a cajeros y administradores; sólo admin
  conserva `customers:manage`. El POS permite asociar una venta a un cliente
  existente o registrar un nombre libre.
- Build frontend y nueve pruebas SQLite pasan tras añadir clientes e
  inventario. `cargo fmt`
  pasa; `cargo check` continúa detenido en dependencias Rust porque el entorno
  no tiene `link.exe`.
- La migración 0006 agrega clave única de idempotencia a movimientos. Inventario
  ahora ofrece entradas/salidas autorizadas, valida existencia/configuración,
  persiste el cambio y movimiento con auditoría en una transacción.
- El POS aplica `allow_negative_stock` también al añadir artículos: si se
  permite, no bloquea el carrito por stock cero; la decisión final sigue
  verificándose en backend.
- Se añadieron domicilio y consulta del historial detallado de compras (hasta
  100 ventas recientes, con ticket reimprimible) al directorio de clientes;
  sólo administradores consultan ese historial. La búsqueda de POS permite a
  ambos roles ver únicamente id, nombre, teléfono y correo.
- El dashboard sustituye los datos de muestra por agregados SQLite de ventas,
  productos, clientes, inventario y caja; las gráficas Recharts y el CSV usan
  estos datos persistidos.
- Se implementó el directorio de proveedores conectado a SQLite: alta, edición,
  desactivación lógica, búsqueda y resumen de compras recibidas. Todos los
  comandos exigen permiso administrativo y auditan las escrituras dentro de
  transacciones. El build frontend y las 11 pruebas SQLite pasan; la
  compilación nativa Rust sigue bloqueada por `link.exe`.
- Se implementó recepción de compras para administradores: importes calculados
  en backend, idempotencia, actualización atómica de costo/stock, movimiento de
  inventario, auditoría e historial consultable. La migración 0007 incorpora
  idempotencia y permiso exclusivo del administrador. El historial y detalle
  están integrados en frontend; la prueba SQLite comprueba recepción, ajuste
  de inventario y unicidad de clave.
- Se implementó administración de cuentas bajo `users:manage`: usuarios nuevos
  usan Argon2, sólo se admiten los roles sembrados, se protege la última cuenta
  admin y se revocan sesiones de los usuarios afectados por cambios de acceso.
- El módulo de usuarios compila en frontend. Se añadieron pruebas Rust para
  validación de credenciales, permisos y revocación de sesiones; no se pueden
  ejecutar ni compilar hasta disponer de `link.exe`.
- Se implementaron reportes reales con rangos de 7/30/90/365 días, métodos de
  pago, ventas diarias, top de productos y exportación CSV. La migración 0008
  guarda costo unitario por línea en ventas nuevas; la ganancia se declara no
  disponible para periodos con ventas anteriores sin costo histórico.
- Se implementó edición protegida de configuración comercial, fiscal,
  inventario y tickets; el servicio valida y actualiza todas las tablas
  relacionadas y auditoría en una transacción. La moneda configurada se usa en
  formateo global, y el ticket aplica nombre comercial, encabezado, pie, ancho
  predeterminado e impresión automática desde el POS. Frontend compila y las
  pruebas SQLite validan persistencia/rollback; comandos Rust aún requieren
  verificación nativa con MSVC.
- Se añadieron respaldos SQLite locales consistentes, verificación de integridad
  y relaciones, control administrativo y auditoría. La restauración validada se
  prepara sin reemplazar la base activa, cierra la aplicación y se aplica al
  siguiente inicio después de crear un snapshot de seguridad del estado actual.
  La estrategia de snapshots se prueba con SQLite de Node; el flujo de arranque
  Tauri queda pendiente de ejecución nativa.
- La migración 0009 añade bloqueo persistente por cinco fallos de acceso dentro
  de 15 minutos, con espera de 15 minutos y limpieza de registros expirados.
  El test Rust de auth/RBAC incluye el escenario, pero no se puede ejecutar sin
  el linker MSVC.
- Se agregó migración 0011 y reversión completa de venta sólo para
  administradores. Exige que los pagos originales coincidan con el total,
  reembolsa cada método, registra salida de efectivo en la caja abierta de la
  registradora original, reintegra stock si está habilitado, añade movimientos
  y auditoría y cambia el estado dentro de una transacción. Solicitudes
  repetidas con la misma clave/payload son idempotentes. El historial tiene
  confirmación con motivo y marca tickets cancelados/devueltos; devoluciones
  parciales no están implementadas. Build frontend y pruebas SQLite pasan; la
  ejecución Rust/Tauri sigue pendiente por falta de `link.exe`.
- Se alineó la asignación de ventas con la selección de turno de Caja: cuando
  una cuenta tiene varios turnos abiertos en registradoras distintas, el POS y
  el backend usan determinísticamente el más reciente, con ID descendente como
  desempate. Una regresión SQLite reproduce aperturas simultáneas y comprueba
  que ambas consultas coincidan incluso con la misma marca de tiempo.
- Se añadió cobertura de reportes con una venta devuelta fixture y se confirmó
  que no contribuya a ingresos, transacciones, unidades, pagos, productos ni
  ganancia estimada; las consultas SQL ya filtran ventas `completed`.
- Se agregó snapshot nullable de `price_includes_tax` por línea vendida. El
  POS etiqueta el IVA incluido, desglosado o mixto; el ticket histórico muestra
  el tratamiento guardado y no inventa el de ventas antiguas, cuyo dato queda
  desconocido.
- Se agregó la migración 0013 y el flujo de devolución parcial para
  administradores: unidades 1/10 000, importes históricos con redondeo
  acumulativo, prorrateo determinista por método de pago, idempotencia,
  actualización transaccional de existencias/caja/auditoría y protección
  contra cantidades excedentes. Una devolución total posterior a parciales
  completa el saldo restante; la reversión completa heredada se rechaza tras
  cualquier devolución parcial para impedir duplicar reembolsos o stock.
- La interfaz de historial permite seleccionar cantidades, muestra unidades
  vendidas/devueltas/restantes, importe estimado y motivo; el administrador es
  el único que ve las acciones de devolución. Historial y tickets muestran el
  ledger de devoluciones.
- Los agregados de reportes, dashboard y compras del cliente restan importes,
  descuentos, IVA, cantidades, pagos y margen devueltos. Las pruebas Node
  comprueban directamente las consultas de reportes/dashboard y una secuencia
  parcial seguida de devolución total, junto con rollback e idempotencia.
- La nueva prueba Rust de autorización directa del cajero y las pruebas
  unitarias de prorrateo no se han ejecutado: sigue faltando `link.exe` MSVC.
- Validación de esta continuación: build frontend pasó; suite general 25/25 y
  suite SQLite 23/23 pasaron. El caso concurrente usa dos
  conexiones SQLite independientes y verifica que el segundo escritor no
  pueda reservar unidades ya devueltas. `cargo fmt --check` pasó; `cargo
  check/test`, WebView2/IPC, persistencia nativa e instalador siguen pendientes
  por la ausencia de MSVC `link.exe` y Windows SDK.

## Condiciones externas

Para compilar Tauri en Windows se requiere el componente MSVC
`Microsoft.VisualStudio.Component.VC.Tools.x86.x64` y un Windows SDK, por
ejemplo `Microsoft.VisualStudio.Component.Windows11SDK.26100`, además de
WebView2. `vswhere` encuentra Visual Studio Community 2026 18.11, pero no los
componentes MSVC/SDK. La sesión actual no es administradora; no se eludió UAC ni
se afirmó haber instalado componentes. `link.exe`, `cl.exe` y las herramientas
WiX/NSIS no se encontraron en PATH ni en las ubicaciones estándar inspeccionadas;
la configuración de Tauri deja que el bundler gestione su caché de herramientas,
pero no se ha ejecutado una generación de instalador para comprobar esa etapa.
El WebView2 detectado en esta máquina no sustituye la comprobación en una
instalación limpia. La CSP, el IPC y el asistente siguen pendientes en WebView2
nativo; el hardware de impresión requiere validación física posterior.
