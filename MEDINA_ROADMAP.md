# Roadmap de MEDINA POS

Fecha base: 2026-12-29

## Objetivo

Convertir la aplicación local existente en una plataforma comercial integral,
priorizando integridad financiera, estabilidad local y seguridad. Cada fase
terminará con implementación, pruebas, documentación y actualización de esta
matriz.

## Estado global

La aplicación tiene una base funcional de local administrativo/POS con 13
migraciones versionadas y módulos React/Rust. Frontend, 18 pruebas Rust y el
flujo principal Tauri/WebView2 fueron verificados el 29-12-2026. MSVC y SDK
están instalados. El MSI real se generó, pero su instalación por máquina aún
requiere autorización UAC. La base comercial existente no se tocó.

## Fases obligatorias

| Orden | Fase | Estado | Entregable mínimo |
|---:|---|---|---|
| 0 | Auditoría y matriz | Completado | `SICAR_FEATURE_MATRIX.md`, `MEDINA_ARCHITECTURE.md`, matriz y evidencia |
| 1 | Consolidación POS | En progreso; flujo básico verificado | Atajos, barcode, unidades/peso, espera, cotizaciones, promociones y devoluciones verificadas |
| 2 | Inventario avanzado | En progreso; venta/stock verificados | Variantes, almacenes, lotes, serie, caducidad, traspasos y kardex |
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
| 18 | Pruebas integrales | En progreso | Ampliar cobertura Tauri; 18 pruebas Rust y flujo POS aislado pasan |
| 19 | Compilación Windows | EXE/MSI generados; instalación pendiente | UAC, Windows limpio, actualización y desinstalación |

## Próximos pasos recomendados

1. Instalar el MSI generado tras obtener autorización UAC, sin usar la base
   comercial existente como fixture de prueba.
2. Completar el POS antes de ampliar nuevos módulos:
   barcode y unidades/peso, atajos configurables, ventas en espera,
   cotizaciones y motor básico de promociones.
3. Transformar el inventario de producto único a variantes, almacenes y lotes,
   sin perder la compatibilidad con ventas y compras existentes.
4. Mantener el local SQLite offline como fuente operativa hasta que exista el
   backend central; no hacer que una venta dependa de Internet.
5. Introducir fiscal y nube sólo con proveedores, contratos y datos reales
   autorizados. No generar CFDI ni transacciones financieras simuladas.

