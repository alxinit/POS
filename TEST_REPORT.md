# Informe de pruebas

## Auditoría Fase 0 — 2026-12-29

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run build` | PASÓ | TSC y Vite completaron la compilación frontend. |
| `npm.cmd test` | PASÓ | 25/25 pruebas Node, incluidas CSP, RBAC SQLite, caja, ventas, devoluciones y reportes. |
| `npm.cmd run test:db` | PASÓ | 23/23 pruebas de esquema, persistencia y restricciones SQLite. |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | PASÓ | Rust formateado en Windows MSVC. |
| `cargo check --manifest-path src-tauri/Cargo.toml` | PASÓ | Compilación Rust completa con MSVC 14.51.36231 y SDK 10.0.26100.0. |
| `cargo test --manifest-path src-tauri/Cargo.toml` | PASÓ | 19/19 pruebas Rust; también compilaron los binarios de prueba Windows. |
| `npm.cmd run tauri -- build --bundles msi` | PASÓ | Generó el instalador `POS_0.1.0_x64_en-US.msi` con `ProductName=POS`, sin firma de código. |
| `ejecutable\compilar.cmd` | PASÓ | Compiló `ejecutable\entrega-3246\POS.exe`; los artefactos previos no se reemplazaron. |
| Arranque Tauri/WebView2 | PASÓ EN BASE AISLADA | WebView2 159.0.4402.78 cargó la app de release con IPC operativo. |
| Flujo UI real | PASÓ EN BASE AISLADA | Se guardó configuración, inició sesión, creó producto/stock, abrió caja, agregó producto leyendo barcode y completó una venta en efectivo; inventario e historial mostraron los cambios. |
| Persistencia tras reinicio | PASÓ EN BASE AISLADA | Tras cerrar y volver a abrir, el login volvió a funcionar y se mantuvieron folio, pago, movimientos y stock 19. SQLite se inspeccionó en modo solo lectura. |
| Devolución parcial con SQLx | PASÓ EN SQLITE AISLADO | La prueba nativa Rust crea una venta, reembolsa parcialmente en efectivo, verifica stock y caja, reintenta idempotentemente y confirma rollback si el turno está cerrado. La interfaz Tauri de devolución sigue pendiente. |
| Base comercial preexistente | SIN CAMBIOS | Se usó el identificador `com.medina-pos.validation`; no se abrió ni modificó `%APPDATA%\\com.alexis-marquez.medina-pos`. |
| Instalación MSI | PENDIENTE DE UAC | `ALLUSERS=1`; la sesión no es administradora y no se inició una elevación sin autorización interactiva. |
| Identidad visible de POS | PASÓ | La ventana, instalador, login, menú, título web y exportaciones se etiquetan como POS; se conservó el identificador interno para preservar datos existentes. |
| Inspección de módulos/migraciones | PASÓ | Se identificaron 13 migraciones, módulos UI, comandos, servicios y repositorios. |
| Investigación pública SICAR X | PASÓ | Se construyó una matriz basada sólo en contenido público, sin código o recursos propietarios. |

Fecha: 2026-12-26

## Ejecutadas

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm run build` | PASÓ | `tsc` y `vite build` pasan con compras, reportes y administración de usuarios. Chunk principal 451.34 kB, gráficas compartidas 431.09 kB, dashboard 27.90 kB, reportes 34.01 kB y usuarios 10.27 kB. |
| `npm run test:db` | PASÓ | 13 pruebas sobre ocho migraciones: permisos, persistencia ventas/compras, idempotencia, resúmenes proveedores e informes y coste histórico. |
| Asistente en navegador | PASÓ CON LIMITACIONES | Se recorrieron pasos de negocio, giro, impuestos, inventario, tickets y administrador; validación requerida funciona. En navegador web guardar aparece deshabilitado. |
| POS y tipos de frontend | PASÓ CON LIMITACIONES | `tsc` y Vite compilan búsqueda SQLite, carrito, diálogo de cobro, confirmación desde servicio Tauri e integración del ticket; no se ejecutó una venta nativa. |
| Historial / permisos de consulta | PASÓ CON LIMITACIONES | UI conecta `list_sales`; el backend consulta rol/permisos y filtra operaciones propias de cajero. No hubo ejecución de comandos en Tauri. |
| Clientes / selección en POS | PASÓ CON LIMITACIONES | UI conecta CRUD administrativo y lookup mínimo (id/nombre/teléfono/correo) para ambos roles; esquema SQLite valida resumen e historial reciente. No se ejecutaron comandos Rust. |
| Inventario operativo | PASÓ CON LIMITACIONES | UI y tipos compilados; las pruebas SQLite verifican límite de stock e índice único de idempotencia. El servicio SQLx no se ejecutó por falta de MSVC. |
| Dashboard | PASÓ CON LIMITACIONES | Agregados principales verificados con fixtures SQLite y UI compilada; los comandos SQLx/Tauri no se ejecutaron. |
| Proveedores | PASÓ CON LIMITACIONES | UI y servicios frontend compilados; prueba SQLite comprueba filtros de activo/inactivo y que los totales sólo sumen compras recibidas. CRUD y RBAC SQLx no se ejecutaron en Tauri por falta de linker. |
| Compras / recepción | PASÓ CON LIMITACIONES | Recepción, historial y detalle conectados a comandos SQLx; la migración 0007 agrega idempotencia y permiso exclusivo de administrador. 13 pruebas SQLite incluyen recepción, ajuste de stock e índice único; SQLx/Tauri no pudo ejecutarse. |
| Reportes | PASÓ CON LIMITACIONES | Build compila filtros, gráficas y exportación; SQLite valida tendencias, pagos y ganancias con snapshots y oculta el margen si falta coste histórico. Los comandos SQLx/RBAC no se ejecutaron por falta de linker. |
| Usuarios y permisos | PASÓ CON LIMITACIONES | UI conectada a CRUD backend, Argon2, roles sembrados, resguardo del último admin y revocación de sesiones. Build compila; pruebas Rust de validación/sesiones están escritas, pero no se pueden ejecutar por falta de `link.exe`. |
| Ticket y estilo de impresión | PASÓ CON LIMITACIONES | Compilación frontend verifica el ticket compartido, la reimpresión desde historial y estilos 58/80 mm; no se abrió el diálogo en Tauri ni se probó hardware/PDF físico. |
| Migraciones SQLite de Node | PASÓ | Doce migraciones aplican y mantienen 31 tablas; incluyen reversiones e historial del tratamiento de IVA por línea. |
| `cargo fmt --check` | PASÓ | Código Rust con formato correcto. |
| `cargo check --manifest-path src-tauri/Cargo.toml` | BLOQUEADA | Cargo no pudo compilar dependencias porque falta `link.exe`; el error ocurre antes de compilar el código del proyecto. No se verificó el backend. |
| Comandos de productos contra SQLite | NO EJECUTADA | El build frontend no comprueba los comandos Tauri; falta compilar/ejecutar el backend con MSVC. |
| Comandos de caja/ventas contra SQLite | NO EJECUTADA | Las pruebas Node verifican esquema/persistencia SQL, no ejecutan servicios Rust; falta compilar/ejecutar backend con MSVC. |

## Continuación: configuración editable

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run build` | PASÓ | `tsc` y Vite verifican los formularios de configuración, moneda global y ticket integrado. Chunk principal 453.27 kB; módulo de configuración 12.67 kB. |
| `npm.cmd run test:db` | PASÓ | 14/14. Incluye guardado de perfil, moneda, tasa estándar, inventario y papel; un ancho inválido provoca error y rollback del cambio previo. |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | PASÓ | Rust parsea y formatea, incluidas las pruebas de validación de configuración. |
| `cargo check --manifest-path src-tauri/Cargo.toml` | BLOQUEADA | Continúa fallando antes de compilar POS porque no se encuentra `link.exe` MSVC. |
| Ajustes de moneda/ticket en Tauri | NO EJECUTADA | La consulta backend devuelve nombre, moneda y preferencias para POS; la ejecución de comandos SQLx requiere el linker nativo. Impresoras/logotipo requieren comprobación física/de integración adicional. |

## Continuación: respaldos y restauración

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run build` | PASÓ | Compila la administración de respaldos; chunk principal 453.31 kB y módulo de configuración 16.83 kB. |
| `npm.cmd run test:db` | PASÓ | 15/15. Una prueba crea un snapshot mediante `VACUUM INTO`, lo abre como solo lectura y verifica integridad y persistencia de datos. |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | PASÓ | Los módulos Rust de backup/restauración parsean y están formateados. |
| Restauración de base en arranque Tauri | NO EJECUTADA | La implementación valida el archivo, crea copia automática del estado activo, reemplaza la base sólo antes de abrir el pool y después reejecuta migraciones; falta ejecutar el ciclo real en Windows. |
| `cargo check --manifest-path src-tauri/Cargo.toml` | BLOQUEADA | Sigue sin estar disponible `link.exe` MSVC; no llega a compilar el proyecto. |

## Continuación: límite de intentos de acceso

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run test:db` | PASÓ | 16/16; la migración crea el registro de intentos y se verifica el bloqueo tras cinco fallos y su expiración a los 15 minutos. |
| Prueba Rust de login/RBAC | IMPLEMENTADA, NO EJECUTADA | El test del servicio intenta cinco contraseñas erróneas, comprueba que incluso la correcta queda bloqueada y verifica permisos admin/cajero para configuración y respaldos; Cargo requiere `link.exe`. |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | PASÓ | El servicio de autenticación y su prueba quedaron formateados y parsean correctamente. |

## Continuación: tema claro/oscuro

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run build` | PASÓ | Alternador persistente, detección inicial del tema del sistema y estilos oscuros compilan. Chunk principal 453.03 kB; CSS 40.76 kB. |
| Salida de ticket en modo oscuro | IMPLEMENTADA, NO IMPRESA | Las reglas de impresión fuerzan fondo blanco y texto negro; falta validar en el diálogo de Tauri y hardware físico. |

## Continuación: política de seguridad de contenido

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run tauri -- info` | PASÓ CON LIMITACIONES | Tauri CLI leyó la CSP de producción y confirmó el entorno Windows/WebView2; detectó que faltan Visual Studio Build Tools con MSVC/SDK. |
| `npm.cmd test` | PASÓ | 18/18; dos pruebas nuevas comprueban que la CSP de producción no sea permisiva y que la CSP de desarrollo restrinja HMR a los puertos locales configurados. |
| `npm.cmd run test:db` | PASÓ | 16/16; pruebas de migraciones, restricciones y persistencia SQLite. |
| `npm.cmd run build` | PASÓ | `tsc` y Vite pasan; chunk principal 453.03 kB y CSS 40.76 kB. |
| WebView Tauri con CSP activa | NO EJECUTADA | Requiere compilar Tauri con MSVC, que no está disponible en este entorno. |

## Continuación: diagnóstico nativo de Windows

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| Inspección de Visual Studio | BLOQUEADA | `vswhere` detecta Visual Studio Community 2026 18.11, pero `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` no está instalado; faltan `VC\Tools\MSVC`, `vcvars64.bat` y `link.exe`. |
| Inspección de Windows SDK | BLOQUEADA | No existen `Windows Kits\10\Include`, `Lib` ni `bin`, y no hay raíz de SDK registrada. Se requiere un componente SDK como `Microsoft.VisualStudio.Component.Windows11SDK.26100`. |
| Privilegios de instalación | NO DISPONIBLES | La sesión no pertenece al grupo Administradores. No se modificó el instalador ni se intentó eludir UAC. |
| `cargo check` | BLOQUEADA | Reintentado; falla compilando scripts de dependencias por ausencia de `link.exe`, antes de compilar el crate de POS. |
| `cargo test --offline` | BLOQUEADA | Falla por el mismo linker al compilar scripts de dependencias; las pruebas unitarias Rust no se ejecutaron. |
| `npm.cmd run tauri -- dev` | BLOQUEADA | Vite inició en localhost; Cargo falló por `link.exe` mientras compilaba dependencias y no llegó a abrir la aplicación. |
| `npm.cmd run tauri -- build` | BLOQUEADA | `tsc` y Vite compilan; la etapa Cargo falla por el mismo `link.exe`. No se generó instalador. |
| IPC/CSP/recursos en WebView2 nativo | NO EJECUTADA | `tauri info` detecta WebView2, pero sin MSVC no se pudo iniciar la aplicación empaquetada ni inspeccionar errores de consola nativos. |

## Continuación: logotipo local en tickets

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run build` | PASÓ | Compila el selector, validación binaria PNG/JPEG/WebP, persistencia de configuración, datos comerciales del perfil y renderizado del ticket. Chunk principal 453.41 kB; CSS 40.89 kB. |
| `npm.cmd test` | PASÓ | 19/19; prueba adicional comprueba persistencia SQLite opcional del logotipo; se conservan las dos pruebas de CSP. |
| `npm.cmd run test:db` | PASÓ | 17/17 incluyendo la migración 0010 y el campo `logo_data_uri`. |
| `cargo fmt --check` | PASÓ | Servicio nuevo y validación de datos URI formateados; pruebas unitarias Rust añadidas, sin ejecución por falta de `link.exe`. |
| Selector de logotipo en navegador | PASÓ CON LIMITACIONES | Un PNG 1×1 se cargó y mostró; un PNG malformado y un archivo de 256 KiB + 1 byte se rechazaron con mensajes explícitos; quitar el logotipo borra la vista previa y el error. |
| Vista previa web / consola | PASÓ CON LIMITACIONES | El asistente se mostró tras recarga sin excepciones JS ni errores de consola. Es Vite en navegador, no la WebView2 de Tauri; no prueba IPC ni persistencia real. |
| Carga/impresión física del logotipo en Tauri | NO EJECUTADA | WebView/diálogo de impresión requiere compilación nativa; no se afirma prueba física. |

## Continuación: auditoría RBAC y entrega Windows

| Revisión/prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run build` | PASÓ | `tsc` y Vite pasan después de ampliar la matriz RBAC; chunk principal 453.41 kB y CSS 40.89 kB. |
| `npm.cmd test` | PASÓ | 19/19 pruebas generales, incluidas CSP, configuración y persistencia SQLite. |
| `npm.cmd run test:db` | PASÓ | 17/17 pruebas de migraciones, integridad, persistencia y operaciones SQL. |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | PASÓ | La prueba RBAC Rust ampliada conserva formato válido; esto no compila ni ejecuta las pruebas Rust. |
| Vista previa Vite en `http://127.0.0.1:1420/` | PASÓ CON LIMITACIONES | El servidor existente respondió HTTP 200; es sólo la vista web y no prueba IPC, SQLite real ni CSP de WebView2. |
| Revisión de autorización de servicios y comandos Tauri | REVISADA EN CÓDIGO | Las operaciones administrativas de catálogo, inventario, clientes, proveedores, compras, reportes, usuarios, configuración y respaldos llaman `authorize`; caja usa `cash:operate-own` más comprobación de propietario y ventas limita las consultas del cajero a sus propias operaciones. Setup/login/logout son las excepciones de acceso necesarias para inicialización/autenticación. Esto es revisión estática, no prueba de IPC. |
| Matriz de permisos admin/cajero en Rust | AMPLIADA, NO EJECUTADA | El test en `services/auth.rs` ahora cubre todos los permisos sembrados, incluidos dashboard, inventario, proveedores y lectura propia/total de ventas. Ejecutarlo requiere `link.exe`, que falta. |
| Recursos de icono de Windows | PASÓ INSPECCIÓN DE ARCHIVOS | Los PNG configurados se decodifican a 32×32, 128×128 y 256×256; `icon.ico` se decodifica a 256×256 y `icon.icns` tiene firma `icns`. No reemplaza la inspección de iconos dentro de un instalador generado. |
| Herramientas de empaquetado | NO ENCONTRADAS EN UBICACIONES INSPECCIONADAS | No se encontraron `candle.exe`, `light.exe`, `makensis.exe` ni `wix.exe` en PATH/ubicaciones estándar. El esquema Tauri documenta caché de WiX/NSIS administrada por el bundler; la generación de MSI/NSIS sigue sin probarse. |
| Tauri/WebView2 nativo, CSP e IPC | NO EJECUTADO | Continúa bloqueado antes de compilar POS por la ausencia de MSVC `link.exe`; no se repitió la compilación nativa. |
| Instalación, actualización y migración de SQLite | DOCUMENTADO, NO EJECUTADO | Se agregó una guía con los prerrequisitos exactos, comandos autorizados tras instalar MSVC, ruta persistente, backups y actualización conservando el identificador de la aplicación. |

## Continuación: pagos divididos

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run build` | PASÓ | TypeScript/Vite compilan la interfaz para asignar el total entre efectivo, tarjeta y transferencia. |
| `npm.cmd test` | PASÓ | 19/19 pruebas generales. |
| `npm.cmd run test:db` | PASÓ | 17/17; la prueba de venta verifica dos pagos, suma exacta, cambio en efectivo y que caja reciba sólo el monto efectivo aplicado. |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | PASÓ | Los servicios/modelos Rust y el test unitario de validación están formateados; no constituye compilación. |
| Operación de pago dividido en SQLx | NO EJECUTADA | El servicio valida los importes y registra pagos/caja en una transacción, pero requiere prueba Rust/Tauri nativa tras instalar MSVC. |

## Continuación: cancelación y devolución completa de ventas

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run build` | PASÓ | `tsc` y Vite compilan el diálogo de reversión admin-only, estados del historial y ticket marcado cancelado/devuelto. Chunk principal 453.45 kB. |
| `npm.cmd test` | PASÓ | 21/21; incluye permiso admin-only, reintegro de stock, saldo neto de caja, unicidad de reversión, rollback transaccional, turno consistente y exclusión de ventas devueltas en reportes. |
| `npm.cmd run test:db` | PASÓ | 19/19; se aplican migraciones 0011/0012 (31 tablas), se verifican FKs/clave única, reembolso, rollback, turno más reciente, exclusión de ventas devueltas y que el snapshot del IVA no cambie al editar el producto. |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | PASÓ | Servicios y pruebas Rust de validación y RBAC formateados; no constituye compilación ni ejecución. |
| Servicio `reverse_sale` en SQLx/Tauri | NO EJECUTADO | La operación exige `sales:refund`, valida suma y métodos de pago, devuelve cada forma original, reintegra stock configurado y escribe caja/auditoría/estado en una transacción. Hay test Rust de invocación directa denegada a cajero y pruebas de validación, no ejecutados por falta de MSVC `link.exe`; Node verifica esquema/secuencia SQL, no invoca el servicio Rust. |
| Diálogo nativo, WebView2 e impresión/PDF | NO EJECUTADO | El build frontend no prueba IPC, CSP en WebView2, salida del diálogo ni impresora física. |

## No ejecutadas

- Operación Rust de ventas, RBAC desde cuenta cajero e integración de pagos,
  stock y caja no se ejecutaron contra SQLx.
- Compras, reportes y administración de usuarios no se probaron en Tauri nativo.
- Pruebas Rust de login Argon2, autorización RBAC y servicios de productos/caja:
  no pudieron ejecutarse porque Cargo no encuentra `link.exe`.
- Impresión/PDF: no se validó el diálogo del sistema dentro de Tauri ni hardware
  de 58/80 mm; la interfaz de ticket sí compila.
- Persistencia después de reiniciar la aplicación Tauri: no verificada porque
  no se pudo compilar/iniciar el binario nativo.
- Instalador de Windows: no generado.

## Continuación: devoluciones parciales de ventas

| Prueba | Resultado | Observaciones |
| --- | --- | --- |
| `npm.cmd run build` | PASÓ | `tsc` y Vite verifican los formularios admin de devolución, estimación del reembolso e historial/ticket. Chunk principal 453.45 kB; módulo de ventas 14.64 kB. |
| `npm.cmd test` | PASÓ | 25/25; incluye regresiones CSP, migración heredada, devoluciones, locking concurrente y agregados comerciales. |
| `npm.cmd run test:db` | PASÓ | 23/23. Incluye migración 0013 y legacy, devoluciones parciales/sucesivas hasta completar, exceso de unidades, redondeo de centavos, split cash/card, stock, salida de caja, rollback, unicidad de idempotencia y bloqueo de escritura entre dos conexiones SQLite. |
| SQL real de reportes/dashboard/clientes | PASÓ | Las pruebas preparan y ejecutan los literales SQL de los repositorios Rust sobre fixtures con devoluciones sucesivas; validan net sales, unidades, IVA, descuentos, pagos, margen, top productos, ventas diarias, dashboard y resumen/historial de clientes. El margen agrupa cantidades devueltas por línea antes de redondear el costo, evitando diferencias por varios reembolsos fraccionarios. |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | PASÓ | Servicio, modelos, comando, permisos y pruebas Rust formateados. No es compilación ni ejecución. |
| Pruebas unitarias Rust de cálculo y RBAC | IMPLEMENTADAS, NO EJECUTADAS | Cubren asignación de centavos, prorrateo de split payment, validación y llamada directa de cajero a `return_sale`; Cargo continúa bloqueado antes de compilar el crate por falta de `link.exe`. |
| `cargo check`, `cargo test` y Tauri | NO REPETIDOS | El bloqueo documentado por MSVC `link.exe` y Windows SDK no cambió. No se repitieron comandos que fallaron por el mismo prerrequisito. |
| IPC, CSP en WebView2, persistencia tras reinicio e impresión | NO EJECUTADAS | No se ha iniciado Tauri nativo; pruebas Node validan SQLite y SQL, no el servicio SQLx real, IPC, hardware ni el diálogo PDF/impresión. |

## Solicitud de generación de ejecutable Windows

| Comprobación | Resultado | Observaciones |
| --- | --- | --- |
| Target Rust MSVC | DISPONIBLE | `stable-x86_64-pc-windows-msvc` y `x86_64-pc-windows-msvc` están instalados. |
| Visual Studio / MSVC / SDK | BLOQUEADO | `vswhere` encuentra Visual Studio Community 2026, pero no los componentes `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` ni `Microsoft.VisualStudio.Component.Windows11SDK.26100`; `link.exe`, `cl.exe` y las carpetas del SDK no existen. |
| `.exe` nativo ya existente | NO ENCONTRADO | No hay `src-tauri/target/**/medina-pos.exe` ni `ejecutable/MEDINA-POS.exe`. No se generó un placeholder ni se repitió una compilación Cargo bloqueada por el mismo linker. |
| `ejecutable/compilar.cmd` | PREPARADO | Comprueba link, compilador y variables de Developer Command Prompt; ejecuta `tauri build --no-bundle` y copia únicamente el binario de release generado a la carpeta `ejecutable`. |
| Guardia del builder | PASÓ | Se ejecutó el `.cmd`: informó que falta `link.exe` y salió antes de invocar la compilación. No existe `ejecutable/MEDINA-POS.exe`; no se creó placeholder. |
