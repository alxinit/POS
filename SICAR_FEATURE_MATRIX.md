# Matriz de equivalencia pública con SICAR X

Fecha de auditoría: 2026-12-29

## Fuente y alcance

La referencia se construyó a partir de las capacidades públicas anunciadas en
https://www.sicarx.com/ y no implica acceso a código, marcas, imágenes ni
recursos propietarios. La clasificación siguiente distingue:

- **Base implementada**: existe código, persistencia o interfaz en MEDINA POS.
- **Verificado en Node/SQLite**: sólo pasó una prueba del esquema o SQL local.
- **Pendiente de nativo**: la interfaz/backend están escritos pero no se
  ejecutaron en Tauri/Windows/MSVC.
- **No iniciado**: no existe implementación funcional suficiente.

## Matriz

| Funcionalidad de referencia | Módulo MEDINA POS | Estado actual | Trabajo necesario | Dependencias | Pruebas necesarias | Prioridad |
|---|---|---|---|---|---|---|
| Inicio de sesión seguro | Auth/usuarios | Login nativo verificado en base aislada; bloqueo validado en Rust | Probar límites de intentos y expiración en interfaz/IPC, además del login tras reinicio | Tauri, SQLx, Argon2 | Rust unitarias, intentos fallidos, reinicio de sesión | P0 |
| Roles y permisos | Usuarios/RBAC | Base implementada; pendiente nativo | Añadir permisos granulares más allá de administrador/cajero | Matriz RBAC actual | Invocaciones directas por rol y usuario | P0 |
| Auditoría de operaciones | Audit log | Base implementada parcialmente | Centralizar actor, entidad, antes/después y motivo | Esquema y servicios actuales | Pruebas de escritura y exportación | P0 |
| POS con búsqueda de catálogo | POS/productos | Flujo nativo verificado con catálogo de prueba | Optimizar catálogo grande, búsqueda y teclado configurable | Índices SQLite, permisos | Catálogo grande, concurrencia, tiempo de respuesta | P0 |
| Código de barras/SKU | Productos/POS | Búsqueda SKU/barcode verificada por IPC; parcial en modelo | SKU y un barcode por producto; faltan múltiples códigos, etiquetas y prueba con lector físico | Esquema de variantes/barcodes | Buscar por SKU/barcode, duplicados, lector USB | P1 |
| Carrito y cobro | POS/ventas | Implementado parcialmente; pendiente nativo | Completar atajos, venta por unidad/peso, espera/cotizaciones/pedidos | Modelo POS y caja | Cobro extremo, redondeo, atajos, stock | P0 |
| Pagos divididos | Ventas/caja | Base implementada; pendiente nativo | Documentar reglas contables y completar efectivo/tarjeta/transferencia/otros | Métodos de pago extensibles | Split exacto, cambio, reintentos, reembolsos | P0 |
| Descuentos/promociones | POS/ventas | Parcial | Descuentos monetarios básicos; faltan autorización granular, porcentajes, promociones y kits | Permisos y motor de promociones | Límites, vigencias, acumulación, auditoría | P1 |
| Devoluciones completas/parciales | Ventas | Servicio SQLx de devolución parcial probado en SQLite aislado; interfaz Tauri pendiente | Completar cancelaciones autorizadas y validar el flujo UI en WebView2 | Caja, stock, permisos | Devoluciones sucesivas, rollback, caja cerrada | P0 |
| Historial/reimpresión | Ventas/tickets | Base implementada; pendiente nativo | Añadir filtros avanzados, folios y anulación de impresión | Servicio de ventas | Reinicio, PDF, impresora 58/80 mm | P1 |
| Venta por unidad/peso | POS | Parcial | Persistir unidad de venta y conversión; integrar básculas compatibles | Unidad/variantes, hardware | Pieza, kilo, gramos, litros, metros, redondeo | P1 |
| Variantes/kits/paquetes | Productos/POS | No iniciado | Crear variantes, componentes, disponibilidad y precio de kit | Migraciones de catálogo | Stock compuesto, precio, desensamble | P1 |
| Ventas en espera/cotizaciones/pedidos | POS | No iniciado | Diseñar estados, vigencia, anticipos y recuperación | Ventas, clientes y caja | Reserva, vencimiento, cobro parcial, cancelación | P1 |
| Catálogo de productos | Productos | Alta y stock inicial verificados en Tauri aislado | Añadir servicios, imágenes, variantes, etiquetas, máximo/mínimo y unidades | Esquema actual | CRUD, stock negativo, duplicados | P1 |
| Categorías/departamentos/marcas | Productos | Base implementada; pendiente nativo | Separar departamento de categoría y completar marcas/jerarquías | Esquema inicial | Jerarquías, filtros, reportes | P1 |
| Stock disponible/reservado | Inventario | Parcial: disponible y mínimo | Incorporar reservado, comprometido, almacén y lotes | Inventario avanzado | Reservas, traspasos, cancelación | P1 |
| Almacenes/traspasos | Inventario | No iniciado | Inventario por almacén, origen/destino y recepción | Multisucursal | Doble asiento, faltantes, duplicados | P1 |
| Lotes/serie/caducidad | Inventario | No iniciado | Agregar fechas, números de serie y alertas FEFO/FIFO | Esquema de lotes | Caducidad, venta bloqueada, trazabilidad | P1 |
| Kardex y movimientos | Inventario | Base implementada parcialmente | Completar tipos, filtro, motivo y evidencia antes/después | Movimientos actuales | Kardex, reversión, exportación | P1 |
| Inventarios físicos | Inventario | No iniciado | Captura por conteo, diferencias y ajuste aprobado | Inventario | Concurrente, congelado, aprobación | P1 |
| Importación/exportación masiva | Catálogo | No iniciado | CSV/Excel, plantilla, validación y reporte de errores | Librerías y contratos | Datos válidos/inválidos, transacción | P2 |
| Etiquetas/códigos de barras | Catálogo/impresión | No iniciado | Plantillas ZPL/EPL/Windows y previsualización | Admin de hardware | Tamaños y hardware real | P2 |
| Costos y valoración | Compras/inventario | Parcial: último costo/costo histórico de venta | Promedio y métodos configurables, historial y ajustes | Compras e inventario | Promedio, capas, margen y compra | P1 |
| Clientes | Clientes | Base implementada; pendiente nativo | Completar fiscal, crédito, vencimientos y estados de cuenta | Esquema de clientes | Crédito, abonos, vencimiento | P1 |
| Cuenta por cobrar/crédito | Clientes/cobranza | No iniciado | Saldos, límites, abonos, vencimiento, notas de crédito y alertas | Ventas a crédito | Pago parcial, mora, cancelación | P1 |
| Monedero/puntos/comisiones | Clientes/ventas | No iniciado | Diseñar ledger separado y reglas aprobadas | Clientes y ventas | No duplicar beneficios, reversión | P2 |
| Proveedores | Proveedores | Base implementada; pendiente nativo | Añadir fiscal, contactos, cuentas bancarias y productos por proveedor | Esquema actual | CRUD, privacidad, duplicados | P1 |
| Compras/recepción | Compras | Base implementada; pendiente nativo | Órdenes, recepciones parciales, facturas/gastos y devoluciones | Compras y proveedores | Recepción parcial, costo, auditoría | P1 |
| Cuentas por pagar | Compras/finanzas | No iniciado | Órdenes/facturas, vencimientos, pagos parciales y saldos | Compras, proveedores y caja/banco | Abono, vencimiento, devolución | P1 |
| Apertura/cierre de caja | Caja | Apertura y venta efectivo probadas en Tauri aislado; cierre pendiente | Validar conciliación contra operaciones reales y cortes X/Z | Caja/ventas | Saldo, diferencias, turno único | P0 |
| Arqueo/retiros/gastos/ingresos | Caja | Base implementada parcialmente | Completar categorías, aprobaciones y evidencia | Caja y RBAC | Límites, conciliación, idempotencia | P1 |
| Cuentas bancarias/transferencias | Caja/finanzas | No iniciado | Transferencias, conciliación y movimientos por cuenta | Base financiera nueva | Conciliación, reversión | P2 |
| Reportes comerciales | Reportes | Base implementada parcialmente | Añadir productos sin movimiento, rentabilidad, sucursales, caducidades y exportación PDF | Ventas/compras/inventario | Fórmulas, periodos, exportación | P1 |
| CFDI 4.0/fiscal México | Fiscal | No iniciado | Catálogos SAT, CFDI/XML/PDF, PAC intercambiable y cancelaciones | Contratos de PAC, certificados | Timbrado real autorizado, cancelación, complemento | P1 |
| Multisucursal/multialmacén | Arquitectura central | No iniciado | Empresa, sucursales, cajas, usuarios, aislamiento y reportes consolidados | Tenant y permisos | Cruce de sucursal, fuga de datos | P1 |
| Sincronización híbrida | Nube | No iniciado | PostgreSQL/API, cola, UUID global, idempotencia y conflictos | Backend central | Offline, reconexión, duplicados y conflicto | P1 |
| Tienda en línea | eCommerce | No iniciado | Catálogo público, checkout, pedidos, envíos y pasarelas | API, nube, inventario | Pedido web, reserva, cancelación | P2 |
| WhatsApp/correos | Comunicaciones | No iniciado | Integración oficial, plantillas y registro de envíos | Meta/WhatsApp, correo, consentimientos | Sandbox oficial, reintentos, privacidad | P2 |
| Recargas/servicios externos | Multiservicios | No iniciado | Integrar proveedores autorizados y ledger | Contratos reales | Exitosas, pendientes, reversión | P3 |
| Órdenes de servicio/taller | Taller | No iniciado | Equipos, diagnóstico, técnicos, refacciones y entrega | Inventario, POS y clientes | Estado, anticipo, garantía | P2 |
| Hardware térmico/báscula/cajón | Dispositivos | Parcial: ticket de diálogo; hardware no probado | Administrador de dispositivos y detección comprobada | Windows, controladores | 58/80, etiquetas, cajón, báscula, cliente | P1 |
| Aplicación Windows | Escritorio | EXE y MSI x64 generados; app ejecutada en Tauri/WebView2; instalación UAC pendiente | Instalar MSI por máquina y probar en entorno limpio/actualización | MSVC/SDK listos; aprobación administrativa | Limpia, actualización, reinstalación | P0 |
| Aplicaciones móviles/web admin | Multidispositivo | No iniciado | Diseñar API y clientes; no reutilizar automáticamente Tauri nativo | Backend central | Sesiones, permisos, sincronización | P3 |
| Seguridad y respaldos | Seguridad/ops | Base implementada parcialmente | Completar cifrado, auditoría, restauración probada y retención | Tauri/SQLite/Rust | Copia, restauración, integridad, permisos | P0 |
| Diseño claro/oscuro | UI | Base implementada; pendiente visual nativo | Validar contraste, accesibilidad, táctil y tamaños | CSS/Tailwind | Navegadores y WebView en tamaños reales | P1 |

