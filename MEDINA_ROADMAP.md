# Roadmap de MEDINA POS

Fecha base: 2026-12-29

## Objetivo

Convertir la aplicación local existente en una plataforma comercial integral,
priorizando integridad financiera, estabilidad local y seguridad. Cada fase
terminará con implementación, pruebas, documentación y actualización de esta
matriz.

## Estado global

La aplicación tiene una base funcional de local administrativo/POS con 13
migraciones versionadas y módulos React/Rust. El frontend y 25 pruebas Node
pasaron el 29-12-2026. La ejecución Tauri/Rust, MSVC/Windows SDK y el
instalador siguen bloqueados por el entorno y requieren autorización del usuario
para instalar componentes de Visual Studio.

## Fases obligatorias

| Orden | Fase | Estado | Entregable mínimo |
|---:|---|---|---|
| 0 | Auditoría y matriz | En progreso completado | `SICAR_FEATURE_MATRIX.md`, `MEDINA_ARCHITECTURE.md`, matriz y evidencia |
| 1 | Consolidación POS | Iniciado | Atajos, barcode, unidades/peso, espera, cotizaciones, promociones y devoluciones verificadas |
| 2 | Inventario avanzado | Iniciado | Variantes, almacenes, lotes, serie, caducidad, traspasos y kardex |
| 3 | Compras/proveedores | Base implementada | Órdenes, recepción parcial, facturas, cuentas por pagar y devoluciones |
| 4 | Clientes/crédito/cobranza | Iniciado | Crédito, cobranza, abonos, estados de cuenta y puntos |
| 5 | Caja/finanzas | Base implementada parcialmente | Cierres X/Z, arqueos, bancos, conciliación y flujo de efectivo |
| 6 | Fiscal México | No iniciado | Contratos PAC, CFDI 4.0, XML/PDF, cancelación y complementos |
| 7 | Multisucursal | No iniciado | Tenant, sucursales, almacenes, caja, permisos y reportes consolidados |
| 8 | Nube/sync | No iniciado | API/PostgreSQL, cola, UUID global, offline y conflictos |
| 9 | eCommerce | No iniciado | Tienda, checkout, pedidos y sincronización de catálogo/inventario |
| 10 | WhatsApp/comunicaciones | No iniciado | API oficial, plantillas y historial |
| 11 | Recargas/multiservicios | No iniciado | Integraciones autorizadas y ledger financiero |
| 12 | Órdenes de servicio | No iniciado | Taller, equipos, diagnósticos, técnicos y entrega |
| 13 | BI/reportes | Base implementada parcialmente | Centro avanzado, fórmulas documentadas y exportación |
| 14 | Hardware | Parcial | Catálogo configurable con evidencias reales por dispositivo |
| 15 | Multidispositivo | Diseño pendiente | API reusable y aplicaciones separadas |
| 16 | Seguridad | En progreso | Auditoría completa, RBAC granular y restauración probada |
| 17 | Diseño/optimización | En progreso | Identidad propia, accesibilidad y rendimiento |
| 18 | Pruebas integrales | Bloqueada parcialmente | MSVC/SDK, Rust, Tauri y E2E nativo |
| 19 | Compilación Windows | Bloqueada | EXE/MSI/NSIS, prueba limpia y actualización |

## Próximos pasos recomendados

1. Instalar en Windows los componentes MSVC y SDK, con autorización/elevación
   legítima del usuario, y ejecutar las pruebas Rust/Tauri.
2. Completar el POS antes de ampliar nuevos módulos:
   barcode y unidades/peso, atajos configurables, ventas en espera,
   cotizaciones y motor básico de promociones.
3. Transformar el inventario de producto único a variantes, almacenes y lotes,
   sin perder la compatibilidad con ventas y compras existentes.
4. Mantener el local SQLite offline como fuente operativa hasta que exista el
   backend central; no hacer que una venta dependa de Internet.
5. Introducir fiscal y nube sólo con proveedores, contratos y datos reales
   autorizados. No generar CFDI ni transacciones financieras simuladas.

