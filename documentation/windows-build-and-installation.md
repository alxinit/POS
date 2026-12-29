# Compilación, instalación y persistencia en Windows

## Estado de esta máquina

Verificado el 2026-12-29:

- Visual Studio Community 2026 18.11.3 y el componente
  `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` están instalados.
- MSVC 14.51.36231: `link.exe` y `cl.exe` disponibles desde
  `VsDevCmd.bat -arch=x64 -host_arch=x64`.
- Windows SDK 10.0.26100.0 y target Rust `x86_64-pc-windows-msvc` detectados.
- `cargo check`, `cargo fmt --check` y 19 pruebas Rust pasaron.
- Tauri generó un EXE de release y MSI x64 reales con icono y metadatos.
- Tauri/WebView2 159.0.4402.78 inició; setup, login, producto, barcode, caja,
  venta e inventario se probaron con una base aislada, incluso tras reiniciar.
- La base comercial preexistente no se abrió ni modificó.
- El MSI declara `ALLUSERS=1` y necesita elevación. La sesión no es
  administradora y Copilot Computer Use no está disponible en modo desatendido;
  por eso no se inició UAC ni se afirmó una instalación.

Los artefactos del build POS actual, sin firma de código, están en
`ejecutable\entrega-3246\`:

- `POS.exe`
- `POS_0.1.0_x64_en-US.msi`

La configuración actual etiqueta la aplicación como POS. El identificador
interno `com.alexis-marquez.medina-pos` se conserva para no cambiar la ubicación
de datos de instalaciones existentes.

Los artefactos de la entrega anterior permanecen en
`ejecutable\entrega-2026-12-29\` y no fueron sobrescritos.

Los binarios que ya existían en `ejecutable\` se conservaron sin sobrescribir.
La prueba aislada usó `com.medina-pos.validation` y creó su SQLite bajo
`%APPDATA%`; el identificador de producción `com.alexis-marquez.medina-pos`
se mantuvo intacto.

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

Para generar sólo el ejecutable de release, abrir **Developer Command Prompt
for Visual Studio** o **x64 Native Tools Command Prompt** en la raíz del
proyecto y ejecutar:

```cmd
ejecutable\compilar.cmd
```

El script comprueba `link.exe`, `cl.exe`, `VCToolsInstallDir` y `WindowsSdkDir`,
usa un target temporal y crea un directorio `ejecutable\entrega-*` nuevo para
no reemplazar archivos existentes. No crea un archivo falso si falla la
compilación. El ejecutable requiere Microsoft Edge WebView2 Runtime en el
equipo de destino.

El build ejecuta el frontend configurado y después compila y empaqueta Tauri.
Se verificó `npm run tauri -- build --bundles msi`; los bundles se generaron en
un target temporal y se copiaron a la carpeta de entrega indicada arriba.
NSIS no se solicitó en esta entrega.

### Instalación pendiente de autorización UAC

El MSI es por máquina. Para instalarlo, abre **PowerShell como administrador**
mediante el menú de Windows y acepta la elevación UAC. Ejecuta:

```powershell
$msi = (Resolve-Path '.\ejecutable\entrega-3246\POS_0.1.0_x64_en-US.msi').Path
$process = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -ArgumentList @('/i', "`"$msi`"") -Wait -PassThru
if ($process.ExitCode -ne 0) { throw "MSI installer exited with code $($process.ExitCode)" }
```

La instalación no se inició desde esta sesión desatendida: no fue posible
mostrar/autorizar el UAC de forma interactiva. Después de instalar, probar con
una copia de respaldo; no operar sobre la base comercial existente sin respaldo
verificado.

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
primer inicio, SQLx aplica las migraciones al archivo persistente. La ruta y
persistencia tras reinicio se comprobaron con el identificador aislado; la base
de producción existente se dejó intacta.

La migración actual llega a `0013_partial_sale_returns.sql`. Antes de actualizar
una instalación que contenga datos comerciales, crear y verificar un respaldo.
La migración marca las reversiones completas existentes como devueltas y
preserva sus cantidades en el nuevo ledger; la devolución parcial posterior
conserva usuario autorizador, motivo, pagos, inventario y movimientos de caja.
Node verifica SQLite y las pruebas Rust/Tauri ya compilan en esta máquina; las
devoluciones requieren todavía una prueba dedicada de extremo a extremo.

## Actualizar o reinstalar

1. Crear un respaldo desde POS y verificar que aparece en la lista.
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
