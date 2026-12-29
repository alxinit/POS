# Compilación, instalación y persistencia en Windows

## Estado de esta máquina

Visual Studio Community 2026 18.11 está instalado, pero falta el toolchain C++
MSVC x64 y un Windows SDK. En esta sesión no se dispone de permisos de
administrador; no se modificó la instalación ni se intentó eludir UAC. No se
ejecutó nuevamente Cargo/Tauri nativo mientras este bloqueo continúa.

Tauri está configurado con `bundle.targets: "all"` e iconos existentes. Las
herramientas WiX/NSIS no se encontraron en PATH ni en las ubicaciones estándar
inspeccionadas. Tauri administra una caché de herramientas del bundler; la
disponibilidad de red y la generación real de MSI/NSIS deberán comprobarse
cuando se resuelva el bloqueo MSVC.

## Requisitos para compilar

En Visual Studio Installer, modificar Visual Studio Community 2026 e instalar:

- `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` (MSVC para x64/x86).
- `Microsoft.VisualStudio.Component.Windows11SDK.26100` o un Windows SDK
  compatible.

La modificación puede requerir elevación autorizada. Después de la instalación,
abrir **Developer PowerShell for Visual Studio** o **x64 Native Tools Command
Prompt** para heredar el entorno de compilación y comprobar:

```powershell
where.exe link.exe
where.exe cl.exe
rustup show active-toolchain
rustup target list --installed
```

El target nativo esperado es `x86_64-pc-windows-msvc`. Si no aparece, instalarlo
con `rustup target add x86_64-pc-windows-msvc`.

Desde la raíz del proyecto, con dependencias npm ya instaladas:

```powershell
npm run build
npm run test
npm run test:db
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

Para validar ejecución, IPC y WebView2 antes de empaquetar, iniciar y cerrar la
sesión de desarrollo:

```powershell
npm run tauri -- dev
```

Después, generar la aplicación de producción y los instaladores:

```powershell
npm run tauri -- build
```

Para generar sólo el ejecutable de release y copiarlo a
`ejecutable\MEDINA-POS.exe`, abrir **Developer Command Prompt for Visual
Studio** o **x64 Native Tools Command Prompt** en la raíz del proyecto y
ejecutar:

```cmd
ejecutable\compilar.cmd
```

El script comprueba `link.exe`, `cl.exe`, `VCToolsInstallDir` y `WindowsSdkDir`
antes de compilar con `--no-bundle`; no crea un archivo falso si falla la
compilación. En el entorno auditado faltan MSVC y Windows SDK, por lo que el
`.exe` aún no se ha generado. El ejecutable requiere el runtime Microsoft Edge
WebView2 en el equipo de destino.

El build ejecuta el frontend configurado y después compila y empaqueta Tauri.
Los destinos configurados incluyen MSI y NSIS; si la caché de
herramientas del bundler está vacía, puede ser necesario disponer de internet
durante la primera generación. Los resultados se esperan bajo
`src-tauri/target/release/bundle/msi/` y
`src-tauri/target/release/bundle/nsis/`. No se ha generado ni inspeccionado un
instalador en esta sesión.

## WebView2 y distribución

La configuración actual omite `bundle.windows.webviewInstallMode`; el esquema
Tauri 2.13.1 asigna `downloadBootstrapper` como valor predeterminado. Si el
equipo de destino no tiene WebView2 Evergreen instalado, el instalador requiere
conexión a internet para descargarlo. Para una instalación totalmente offline,
el modo `offlineInstaller` debe configurarse explícitamente y añade alrededor
de 127 MB al instalador; esa decisión no se ha aplicado ni probado.

No hay firma de código configurada. Antes de distribuir públicamente una versión
comercial, el propietario debe proporcionar un certificado de firma y probar
la firma del ejecutable y los instaladores. No se ha verificado SmartScreen ni
un instalador firmado.

## Ubicación y conservación de los datos

El backend obtiene `app_data_dir()` de Tauri y guarda el archivo
`medina-pos.sqlite3` allí, fuera de la carpeta de instalación. En Windows, con
el identificador actual `com.alexis-marquez.medina-pos`, la ubicación esperada
es:

```text
%APPDATA%\com.alexis-marquez.medina-pos\medina-pos.sqlite3
```

Los respaldos se guardan en el subdirectorio `backups` de esa carpeta. En el
primer inicio, SQLx aplica las migraciones al archivo persistente. La ruta
precisa, el reinicio y la persistencia aún deben comprobarse ejecutando la
aplicación Tauri nativa.

La migración actual llega a `0013_partial_sale_returns.sql`. Antes de actualizar
una instalación que contenga datos comerciales, crear y verificar un respaldo.
La migración marca las reversiones completas existentes como devueltas y
preserva sus cantidades en el nuevo ledger; la devolución parcial posterior
conserva usuario autorizador, motivo, pagos, inventario y movimientos de caja.
El escenario de SQLite con Node se prueba, pero la migración mediante el arranque
real de SQLx/Tauri debe validarse cuando MSVC esté instalado.

## Actualizar o reinstalar

1. Crear un respaldo desde MEDINA POS y verificar que aparece en la lista.
2. Instalar la nueva versión MSI o NSIS con el mismo identificador de
   aplicación. No borrar manualmente `%APPDATA%\com.alexis-marquez.medina-pos`.
3. Iniciar la aplicación; SQLx aplica las migraciones pendientes al archivo
   existente.
4. Comprobar login, catálogo, historial y caja antes de volver a operar.
5. Si se necesita restaurar un respaldo, usar la función de restauración de la
   aplicación; el backend prepara la copia y la aplica antes de abrir la base en
   el siguiente inicio, guardando primero un snapshot del estado activo.

No existe un actualizador automático configurado. La instalación, actualización
y restauración deben probarse en una máquina Windows de validación con una copia
de datos, nunca con la base operativa del negocio.
