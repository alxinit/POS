# Changelog

## 2026-12-29

- Inicializado Git en la raíz correcta; commit inicial
  `b3d7c11e661eb87e460255dc2f92ae92c07aac93`. `.gitignore` excluye build,
  instaladores, bases locales, secretos y temporales.
- Verificados MSVC x64, `link.exe`, `cl.exe`, Windows SDK 10.0.26100.0 y Rust
  `x86_64-pc-windows-msvc`; `cargo check`, `cargo fmt --check` y 18 pruebas
  Rust pasan.
- Generados EXE de release y MSI x64 con icono/metadatos en
  `ejecutable/entrega-2026-12-29`, sin sobrescribir los binarios anteriores.
- Smoke test Tauri/WebView2 aislado completó setup, login, producto/barcode,
  apertura de caja, venta e inventario. Reinicio confirmó persistencia de la
  venta y stock; la base comercial preexistente no se modificó.
- Ajustado `ejecutable/compilar.cmd` para usar un target temporal y carpeta de
  entrega nueva, evitando sobrescribir ejecutables existentes.
- El MSI declara `ALLUSERS=1`. La instalación por máquina permanece pendiente
  de autorización interactiva UAC; el paquete no está firmado.
- Completada la auditoría documental y estructural de la Fase 0.
- Investigadas las capacidades públicas de SICAR X sin copiar recursos
  propietarios ni marcas.
- Añadidos `SICAR_FEATURE_MATRIX.md`, `MEDINA_ROADMAP.md` y
  `MEDINA_ARCHITECTURE.md`.
- Actualizado el estado real para distinguir entre interfaz, persistencia,
  ejecución Rust/Tauri, hardware e instalador.
- Verificados en esta auditoría: build frontend y 25 pruebas Node/23 pruebas
  SQLite.

## 2026-12-26

- Implementada la devolución parcial de ventas, exclusiva de administrador en
  frontend y protegida también por `sales:refund` en el servicio Rust.
- Añadida migración 0013: conserva las reversiones históricas, registra saldo
  devuelto en unidades de 1/10 000 y crea ledgers de devoluciones, líneas y
  reembolsos por método.
- Devoluciones parciales usan importes/costos/IVA históricos, redondeo
  acumulativo de centavos, reembolso proporcional determinista e idempotencia;
  inventario, caja, estado de venta y auditoría se actualizan dentro de una
  transacción. Una secuencia de devoluciones puede completar las cantidades
  restantes; la reversión completa previa se impide después de una devolución
  parcial para evitar doble reintegro.
- El historial de ventas permite seleccionar cantidades y motivo, consulta el
  reembolso estimado y muestra cantidades devueltas y el ledger en tickets.
  Reportes, dashboard y resumen de clientes descuentan cantidades e importes
  devueltos y el margen estimado toma en cuenta los costos devueltos.
- El margen agrupa las cantidades devueltas por línea antes de redondear el
  costo histórico, para que varias devoluciones fraccionarias no acumulen
  diferencias de centavos.
- Preparado `ejecutable\compilar.cmd` para generar el `.exe` Tauri sin bundle,
  verificar prerrequisitos MSVC/SDK y copiar el binario real a la carpeta de
  entrega. La máquina aún carece del linker/SDK, así que no se creó ni se
  simuló un ejecutable.
- Pruebas SQLite verifican migración de reversión histórica, devolución
  parcial y completa, excedentes, rollback, pago dividido, caja, stock,
  idempotencia y consultas SQL de reportes/dashboard. Las pruebas Rust de
  servicio/RBAC permanecen sin ejecutar hasta disponer de MSVC `link.exe`.

- Auditoría inicial del código existente y clasificación de módulos por estado.
- Configurado el alias `@` en Vite; el servidor de desarrollo no resolvía los
  imports de la aplicación.
- Adaptadas las directivas CSS a Tailwind CSS 3, que es la versión instalada.
- Sustituido el título de plantilla por MEDINA POS y declarado el documento en
  español.
- Documentado que dashboard, catálogo y cobro aún usan datos simulados y no
  representan operaciones persistidas.
- Marcados los datos del dashboard/POS como muestra; bloqueada la confirmación
  de pagos simulados para evitar aparentar ventas reales.
- Añadida la suite `npm run test:db` para validar la migración y restricciones
  principales del esquema SQLite.
- Añadida la migración de configuración inicial para negocio, giros, impuestos,
  inventario, tickets, auditoría y roles/permisos semilla.
- Implementado el asistente inicial de siete pasos, con validación cliente y
  guardado de configuración/administrador en una transacción SQLx.
- Implementado login Argon2, sesiones en memoria con expiración por inactividad
  y eliminado el inicio de sesión de demostración en `localStorage`.
- Añadido el helper de autorización RBAC para que los comandos comerciales
  puedan comprobar permisos desde el backend.
- Separados los chunks de dashboard, POS y productos para reducir el bundle
  inicial.
- Diferidos también asistente y login; chunk principal reducido por debajo de
  500 kB.
- Conectado el catálogo de productos con servicios/repositorios SQLx: búsqueda,
  creación, edición, desactivación y gestión de categorías/marcas, con
  movimientos de apertura y auditoría transaccionales.
- El catálogo ahora carga productos y opciones desde SQLite, aplica validación
  Zod, refleja configuración de impuestos/inventario y muestra errores de
  persistencia sin fingir éxitos.
- Restringidas las rutas y navegación administrativas al administrador; el
  backend sigue verificando permisos de cada operación.
- Diferenciada la confirmación de una operación persistida de los errores al
  recargar la lista, evitando presentar una escritura exitosa como fallida.
- Ampliadas las pruebas SQLite para comprobar que la base refuerce permisos
  distintos de administrador/cajero y unicidad de SKU/código de barras.
- Añadida migración de caja con registradora principal, permiso de operación
  propia y claves de idempotencia para aperturas y movimientos.
- Implementados comandos/repositorios de caja para consultar turnos, abrir y
  cerrar sesiones y registrar entradas, retiros y gastos; el saldo y diferencia
  se calculan en backend y las escrituras se auditan transaccionalmente.
- Añadida interfaz de caja para ambos roles, con movimientos e historial; el
  administrador puede consultar todos los turnos y el cajero sólo los propios.
- Añadida prueba SQLite del cálculo del saldo esperado y de claves de movimiento
  únicas para prevenir duplicaciones.
- Añadida la migración de ventas para folios, payload idempotente, importes de
  efectivo/cambio y existencias negativas controladas por configuración.
- Implementada la venta transaccional en Rust: precios/impuestos/descuentos
  recalculados, autorización de descuento, validación de turno y existencias,
  pago, movimiento de inventario y caja, auditoría y folio.
- Conectado el carrito al catálogo y a comandos Tauri; la clave de cobro se
  conserva para reintentar una solicitud sin duplicar la venta.
- Sustituido el placeholder de historial por consulta real (ventas propias de
  cajero y todas para administrador), búsqueda de operaciones y vista de venta.
- Añadidos tickets reimprimibles de 58/80 mm desde el POS y el historial;
  impresión y guardado PDF usan el diálogo estándar del sistema.
- Verificados build TypeScript/Vite, siete pruebas SQLite y formato Rust. La
  compilación/ejecución nativa sigue bloqueada por la falta de `link.exe`.
- Añadido CRUD de clientes con búsqueda, validación backend/frontend, datos de
  contacto, desactivación lógica, auditoría y resumen de compras completadas.
- Añadida migración 0005: domicilio y permiso `customers:read` para ambos roles;
  la gestión continúa restringida a administradores.
- Integrada la selección de cliente registrado en el pago del POS, respetando
  el permiso de consulta del cajero y asociando la venta al historial.
- Verificados build frontend, ocho pruebas SQLite y formato Rust; la
  compilación nativa sigue bloqueada por `link.exe`.
- Añadido el domicilio y el detalle de hasta 100 compras completadas por
  cliente; el administrador puede abrir y reimprimir tickets desde ese
  historial, y los cajeros no reciben acceso a esa consulta administrativa.
- Añadida la migración 0006 y el módulo de inventario: entradas/salidas
  idempotentes, control de stock disponible, auditoría y consulta de movimientos
  recientes desde una ruta administrativa.
- Alineada la disponibilidad de POS con `allow_negative_stock`; sólo permite
  seguir el carrito fuera de existencias cuando esa opción está habilitada, y
  la operación final continúa validándose en Rust.
- Verificados nuevamente `npm run build` (450.45 kB), las nueve pruebas SQLite
  y `cargo fmt --check` tras conectar inventario. `cargo check` aún se detiene
  en dependencias por ausencia de `link.exe`.
- Sustituidos los valores de muestra del dashboard por consultas SQLx para
  ventas, productos más vendidos, alertas, operaciones recientes y efectivo
  esperado; añadidas gráficas con Recharts y exportación CSV.
- Implementado el directorio de proveedores con búsqueda, alta, edición,
  desactivación lógica, validación y auditoría transaccional. Los agregados
  excluyen compras aún no recibidas o canceladas; las operaciones requieren
  permiso administrativo desde el backend.
- Añadida una prueba SQLite de resumen de proveedores, filtro de inactivos y
  exclusión de compras no recibidas. Build frontend, 11 pruebas SQLite y
  `cargo fmt --check` pasan; Rust nativo continúa pendiente por falta de
  `link.exe`. Chunk principal: 450.88 kB.
- Implementada la recepción transaccional de compras: valida productos y
  proveedor, calcula importes en Rust, actualiza stock y último costo, y
  registra compra, movimientos y auditoría con clave idempotente. Se añadió
  `purchases:manage` sólo al administrador, historial y detalle.
- Implementados reportes de ventas por periodos de 7/30/90/365 días con
  tendencia, formas de pago, productos, descuentos/impuestos y exportación CSV.
  La migración 0008 registra costos históricos en ventas nuevas; los márgenes
  se omiten si faltan datos de costo previos.
- Implementada administración de usuarios y roles, hashing Argon2, protección
  del último administrador, prevención de autodesactivación y revocación de
  sesiones al cambiar credenciales/permisos. El build frontend y las 13 pruebas
  SQLite pasan; `cargo fmt --check` pasa. La verificación Rust sigue bloqueada
  porque falta `link.exe`.
- Añadidos comandos administrativos para consultar/actualizar perfil comercial,
  impuestos, inventario y tickets; el servicio valida y guarda todas las tablas
  y la auditoría en una transacción SQLite.
- Integradas la moneda configurada y las preferencias de nombre, encabezado,
  pie, ancho e impresión automática de tickets en POS e historial.
- Añadida prueba de consistencia/rollback de configuración. Frontend compila,
  14 pruebas SQLite pasan y `cargo fmt --check` pasa; `cargo check` aún está
  bloqueado por la falta de `link.exe`.
- Implementados respaldos locales SQLite con `VACUUM INTO`, validación de
  integridad/relaciones, permiso de administrador y auditoría.
- La restauración valida y prepara una copia, cierra MEDINA POS y la aplica en
  el siguiente arranque; antes guarda un snapshot de seguridad del estado
  activo. Se verificaron snapshots SQLite con Node; el build frontend y las
  15 pruebas DB pasan, pero el ciclo nativo requiere MSVC.
- Añadida migración 0009 y protección persistente contra fuerza bruta: cinco
  fallos por usuario en una ventana de 15 minutos bloquean el acceso durante
  15 minutos; los registros expirados se limpian y el login correcto restablece
  el contador. La autorización de backup/configuración sigue siendo admin-only.
- Build de producción frontend, 16 pruebas SQLite y `cargo fmt --check` pasan;
  `cargo check` sigue bloqueado antes del crate del proyecto por ausencia de
  `link.exe` MSVC.
- Añadido alternador persistente de tema claro/oscuro. El encabezado dejó de
  mostrar controles ficticios de búsqueda/notificaciones/perfil; la entrada a
  configuración queda enlazada y visible sólo para administradores.
- Build final tras el tema: chunk principal 453.03 kB y hoja CSS 40.76 kB;
  las 16 pruebas SQLite y `cargo fmt --check` pasan.
- Sustituida la CSP nula de Tauri por una política restrictiva para recursos
  locales, IPC y contenido de imagen; la CSP de desarrollo limita HMR a los
  puertos locales de Vite. Se añadieron pruebas de regresión de configuración;
  18 pruebas, build frontend y `cargo fmt --check` pasan. `tauri info` leyó la
  CSP; la ejecución de WebView sigue pendiente de instalar MSVC.
- Diagnóstico nativo actualizado: Visual Studio Community 2026 está presente,
  pero faltan los componentes MSVC x64 y Windows SDK; la sesión no es
  administradora. `cargo check`, `cargo test`, `tauri dev` y `tauri build` se
  reintentaron; Cargo se detiene antes del código MEDINA POS por `link.exe`
  ausente. No se generó instalador ni se modificó Visual Studio.
- Añadida la migración 0010 para logotipos de tickets. El asistente y
  configuración permiten cargar/quitar imágenes PNG/JPEG/WebP locales (máximo
  256 KiB); se verifica firma binaria en frontend, tipo/base64/tamaño en Rust,
  se guarda el contenido en SQLite y se renderiza en tickets de 58/80 mm.
  Build, 19 pruebas generales, 17 pruebas SQLite y formato Rust pasan; las
  pruebas unitarias Rust no pueden ejecutarse sin MSVC. El navegador cargó un
  PNG 1×1, rechazó imágenes malformadas/sobredimensionadas y limpió el estado
  al quitar el logotipo; no hubo errores de consola en la vista previa. El
  ticket también obtiene del perfil el identificador fiscal, domicilio, ciudad,
  estado, código postal y teléfono cuando están configurados.
- Auditoría de permisos: se revisaron los comandos/servicios Rust registrados.
  Las rutas administrativas requieren permisos backend; caja valida operación
  propia y propiedad del turno y ventas filtra el historial del cajero. La
  prueba Rust se amplió para comprobar todos los permisos admin/cajero, aunque
  sigue sin ejecución por falta de `link.exe`.
- Verificados los recursos de icono configurados: PNG de 32, 128 y 256 px,
  `icon.ico` decodificable y firma válida de `icon.icns`. No se encontraron
  ejecutables WiX/NSIS en PATH ni ubicaciones estándar; el empaquetado sigue sin
  probarse y Tauri puede gestionar su caché de herramientas.
- Corregido README: los logotipos locales ya están implementados y el comando
  de desarrollo usa la sintaxis correcta de npm. Agregada guía de prerrequisitos
  Windows, build MSI/NSIS, WebView2, persistencia SQLite, backups y actualización.
- POS ahora admite pagos divididos entre efectivo, tarjeta y transferencia:
  Rust valida el total asignado, calcula cambio sólo contra el componente en
  efectivo, guarda cada forma de pago y suma a caja sólo el efectivo aplicado.
  Historial, tickets e informes consumen las filas múltiples. Build frontend,
  19 pruebas generales, 17 SQLite y formato Rust pasan; falta ejecutar Rust
  nativo por el bloqueo MSVC.
- Añadida migración 0011 y reversión completa de venta para administradores:
  exige pagos originales consistentes, reembolsa cada método, registra salida
  de efectivo en la caja abierta de la registradora original, reintegra stock
  cuando el inventario está habilitado y audita/cambia el estado en una sola
  transacción. Clave de idempotencia única, comprobación de permisos backend y
  bloqueo de una segunda reversión por venta.
- Añadido al historial el flujo de cancelación/devolución con motivo y
  confirmación; las ventas revertidas muestran su estado al reimprimir ticket.
  `npm run build`, 21 pruebas generales, 19 pruebas SQLite y `cargo fmt
  --check` pasan. El servicio Rust/Tauri no se ejecutó por falta de MSVC
  `link.exe`; sólo se admiten reversiones completas, no parciales.
- Corregida la asociación de ventas a caja: el backend antes podía elegir una
  sesión abierta distinta de la que POS/Caja mostraba cuando había varias
  registradoras. La selección ahora coincide por fecha de apertura y usa el ID
  como desempate estable; un test SQLite reproduce marcas de tiempo iguales.
  Pasan 21 pruebas generales y 19 de esquema.
- Ampliada la prueba de reportes con una venta devuelta y sus pagos/productos:
  ingresos, transacciones, unidades, métodos de pago, top de productos y
  ganancia estimada siguen excluyendo operaciones revertidas.
- Añadida migración 0012 con snapshot opcional del tratamiento de IVA incluido
  por línea de venta. El POS diferencia impuestos incluidos/desglosados/mixtos
  y el ticket conserva la condición fiscal del momento de cobro; los registros
  históricos permanecen explícitamente sin clasificación cuando no hay dato.
