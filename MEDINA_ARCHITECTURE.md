# Arquitectura actual y objetivo de MEDINA POS

## Arquitectura presente

- Aplicación nativa: Tauri 2 sobre Windows.
- Presentación: React 19, TypeScript, Vite, Tailwind, Zustand, TanStack Table y
  Recharts.
- IPC: comandos Tauri registrados en `src-tauri/src/lib.rs`.
- Backend local: módulos Rust de comandos, servicios, repositorios y modelos.
- Persistencia: SQLite local gestionada por SQLx y migraciones versionadas.
- Seguridad: sesiones en memoria, Argon2, permisos RBAC, CSP restrictiva y
  controles administrativos en comandos.
- Operaciones: importes enteros en centavos y cantidades con precisión histórica
  de 1/10 000 para devoluciones.
- Escritorio: la base persiste en el directorio de datos de Tauri y las
  restauraciones se preparan antes de reiniciar el pool.

## Límites conocidos

- MSVC 14.51, Windows SDK 10.0.26100.0 y WebView2 Runtime están disponibles;
  `cargo check`, 18 pruebas Rust y Tauri release/MSI pasan. El MSI requiere
  elevación para instalarse (`ALLUSERS=1`).
- Se comprobó el ciclo principal Tauri con una base de validación aislada; la
  base comercial preexistente fue preservada.
- El esquema actual tiene una empresa implícita, sin tenant, sucursales,
  almacenes independientes ni sincronización.
- El catálogo no incluye variantes, unidades de conversión, múltiples
  códigos de barras ni lotes.
- No existe backend HTTP central ni PostgreSQL.
- No existen integraciones fiscales, pagos externos, mensajería, hardware,
  eCommerce ni proveedores de recarga reales.
- Las pruebas Node verifican frontend, SQL y restricciones SQLite. La suite
  Rust y un flujo UI Tauri/IPC/WebView2 también se ejecutaron; la matriz no
  declara probados otros módulos que no formaron parte del smoke test.

## Diseño objetivo

```text
React/TypeScript
  -> Contratos TypeScript
  -> Tauri Commands
  -> RBAC / Sesión / Validación
  -> Servicios de negocio
  -> Repositorios
  -> SQLite local

SQLite local  -> Cola de sincronización -> API segura -> PostgreSQL central
```

### Responsabilidades

- **Commands**: autorización, sesión y traducción de errores.
- **Services**: reglas comerciales, transacciones y idempotencia.
- **Repositories**: SQL, consultas y actualizaciones con integridad.
- **Models**: payloads y respuestas de contratos.
- **Frontend**: navegación, validación visual y presentación; no debe confiar
  en que el rol/campo llegue protegido sólo desde React.
- **Sync**: cola local, UUID global, reintentos, conflictos y auditoría.

## Persistencia objetivo

1. Mantener claves primarias y referencias existentes sin reemplazar datos.
2. Añadir empresas/sucursales/almacenes como entidades explícitas.
3. Separar catálogos centrales de stocks locales cuando exista multitenancy.
4. Usar claves idempotentes y UUID global en ventas, pagos, movimientos y
   sincronización.
5. Mantener el SQLite local funcional sin internet.

## Integraciones futuras

- Capa fiscal con interfaz `FiscalProvider`/adaptador PAC.
- Capa de hardware con capacidades declaradas por dispositivo; ninguna
  compatibilidad se afirmará sin prueba.
- Capa de comunicación para WhatsApp/correo usando proveedores oficiales.
- Capa de pasarela de pagos/eCommerce separada de cobro local.
- API segura para panel web y aplicaciones móviles sin reutilizar Tauri.

## Seguridad obligatoria

- Validación backend de cada operación sensible.
- RBAC granular por módulo y acción.
- Auditoría con actor, entidad, evento y timestamp.
- Contraseñas Argon2 y secretos fuera del repositorio.
- Parámetros SQL; no concatenar entradas.
- Transacciones, claves idempotentes y migraciones reversibles.
- Separación estricta de empresa/sucursal en backend central.
