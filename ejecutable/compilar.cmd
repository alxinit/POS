@echo off
setlocal

where.exe link.exe >nul 2>nul
if errorlevel 1 (
    echo ERROR: falta link.exe de MSVC. Abre Developer Command Prompt y comprueba la instalacion de Visual Studio.
    exit /b 1
)

where.exe cl.exe >nul 2>nul
if errorlevel 1 (
    echo ERROR: falta cl.exe de MSVC.
    exit /b 1
)

if not defined VCToolsInstallDir (
    echo ERROR: VCToolsInstallDir no esta definida. Ejecuta este archivo desde Developer PowerShell o x64 Native Tools Command Prompt.
    exit /b 1
)

if not defined WindowsSdkDir (
    echo ERROR: WindowsSdkDir no esta definida. Instala un Windows SDK compatible.
    exit /b 1
)

pushd "%~dp0.."
call npm.cmd run tauri -- build --no-bundle --ci
if errorlevel 1 (
    popd
    echo ERROR: fallo la compilacion de Tauri.
    exit /b 1
)

if not exist "src-tauri\target\release\medina-pos.exe" (
    popd
    echo ERROR: Cargo no produjo src-tauri\target\release\medina-pos.exe.
    exit /b 1
)

copy /Y "src-tauri\target\release\medina-pos.exe" "%~dp0MEDINA-POS.exe" >nul
if errorlevel 1 (
    popd
    echo ERROR: no se pudo copiar el ejecutable de release.
    exit /b 1
)

popd
echo Ejecutable creado: "%~dp0MEDINA-POS.exe"
certutil -hashfile "%~dp0MEDINA-POS.exe" SHA256
echo El equipo de destino requiere Microsoft Edge WebView2 Runtime.
endlocal
