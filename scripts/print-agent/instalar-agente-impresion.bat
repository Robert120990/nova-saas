@echo off
setlocal enabledelayedexpansion
title Instalador Agente de Impresion Directa POS - SIPE WEB
color 0B
cd /d "%~dp0"

set "DEFAULT_SERVER_URL=https://sys.sipesv.com"

echo ========================================================================
echo    INSTALADOR DE IMPRESION DIRECTA POS - SIPE WEB NOVASAAS
echo ========================================================================
echo Carpeta de instalacion: %cd%
echo.

:: 1. Verificar Node.js
set "NODE_EXE="
for /f "delims=" %%i in ('where node 2^>nul') do (
    if not defined NODE_EXE set "NODE_EXE=%%i"
)
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"

if not defined NODE_EXE (
    color 0C
    echo [ERROR] No se encontro Node.js instalado en esta PC.
    echo Descargue e instale Node.js LTS desde https://nodejs.org y vuelva a ejecutar este instalador.
    pause
    exit /b 1
)

if not exist "print-agent.js" (
    color 0C
    echo [ERROR] No se encontro print-agent.js en %cd%
    echo Asegurese de extraer todos los archivos del paquete ZIP en una carpeta fija, por ejemplo C:\sipe-print-agent
    pause
    exit /b 1
)

echo [OK] Node.js detectado: %NODE_EXE%
echo.
echo [INFO] Deteniendo instancias previas del agente de impresion si existen...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe' AND CommandLine LIKE '%%print-agent.js%%'\" -ErrorAction SilentlyContinue | Invoke-CimMethod -MethodName Terminate" >nul 2>nul

:: 2. Listar impresoras instaladas y permitir elegir cual usara ESTA caja POS
echo.
echo ------------------------------------------------------------------------
echo   IMPRESORAS INSTALADAS EN ESTE EQUIPO:
echo ------------------------------------------------------------------------
set "TMP_PRINTERS=%TEMP%\sipe_printers_%RANDOM%.txt"
powershell -NoProfile -Command "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; (Get-Printer | Sort-Object Name | Select-Object -ExpandProperty Name) | Out-File -FilePath '%TMP_PRINTERS%' -Encoding UTF8" 2>nul

set /a P_COUNT=0
if exist "%TMP_PRINTERS%" (
    for /f "usebackq delims=" %%p in ("%TMP_PRINTERS%") do (
        set /a P_COUNT+=1
        set "P_!P_COUNT!=%%p"
        echo   [!P_COUNT!] %%p
    )
    del /q "%TMP_PRINTERS%" >nul 2>nul
)

if !P_COUNT! EQU 0 (
    echo   (No se pudieron enumerar impresoras; se usara la impresora predeterminada de Windows)
)

echo.
set "SELECTED_PRINTER="
set /p "CHOICE=Escriba el NUMERO de la impresora para ESTA caja POS (o Enter para predeterminada/actual): "
if defined CHOICE (
    call set "SELECTED_PRINTER=%%P_%CHOICE%%%"
    if not defined SELECTED_PRINTER (
        echo [AVISO] Numero no valido. Se conservara la impresora actual o predeterminada de Windows.
    )
)

:: 3. Ancho del rollo (80mm por defecto)
set "PAPER_WIDTH=80"
set /p "PW_INPUT=Ancho de rollo en mm [Enter = 80mm / escriba 58 para 58mm]: "
if "%PW_INPUT%"=="58" set "PAPER_WIDTH=58"

:: 4. Crear o actualizar config.json sin perder personalizaciones
echo.
echo [INFO] Guardando configuracion en config.json...
set "SIPE_SEL_PRINTER=%SELECTED_PRINTER%"
set "SIPE_PAPER_W=%PAPER_WIDTH%"
set "SIPE_SRV_URL=%DEFAULT_SERVER_URL%"
set "SIPE_CFG_FILE=%cd%\config.json"

powershell -NoProfile -Command ^
  "$cfgPath = $env:SIPE_CFG_FILE; " ^
  "$cfg = [ordered]@{ port=18181; printerName=''; paperWidthMm=80; contentWidthMm=72; dpiScale=2.12; serverUrl=$env:SIPE_SRV_URL; autoUpdate=$true; updateIntervalMinutes=60; copies=1 }; " ^
  "if (Test-Path $cfgPath) { try { $existing = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json; foreach ($p in $existing.PSObject.Properties) { $cfg[$p.Name] = $p.Value } } catch {} } " ^
  "if (-not [string]::IsNullOrWhiteSpace($env:SIPE_SEL_PRINTER)) { $cfg['printerName'] = $env:SIPE_SEL_PRINTER } " ^
  "$cfg['paperWidthMm'] = [int]$env:SIPE_PAPER_W; " ^
  "if ($cfg['paperWidthMm'] -le 62) { $cfg['contentWidthMm'] = 52 } else { $cfg['contentWidthMm'] = 72 } " ^
  "$cfg['serverUrl'] = $env:SIPE_SRV_URL; " ^
  "$json = ($cfg | ConvertTo-Json -Depth 4); " ^
  "[System.IO.File]::WriteAllText($cfgPath, $json + \"`r`n\", (New-Object System.Text.UTF8Encoding($false)))"

if %errorlevel% neq 0 (
    color 0C
    echo [ERROR] No se pudo escribir config.json.
    pause
    exit /b 1
)

:: 5. Crear lanzador oculto VBS (cero ventanas negras)
set "VBS_PATH=%cd%\run-hidden.vbs"
(
    echo Set WshShell = CreateObject("WScript.Shell"^)
    echo WshShell.CurrentDirectory = "%cd%"
    echo WshShell.Run """%NODE_EXE%"" ""%cd%\print-agent.js""", 0, False
) > "%VBS_PATH%"

:: 6. Registrar auto-arranque en Windows (sin requerir permisos de administrador)
schtasks /Delete /TN "SIPE_Agente_Impresion_POS" /F >nul 2>nul
schtasks /Create /TN "SIPE_Agente_Impresion_POS" /TR "wscript.exe \"%VBS_PATH%\"" /SC ONLOGON /RL LIMITED /F >nul 2>nul

if %errorlevel% neq 0 (
    echo [INFO] Copiando acceso directo a la carpeta de Inicio de Windows...
    copy /y "%VBS_PATH%" "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\SIPE-Agente-Impresion.vbs" >nul 2>nul
) else (
    echo [OK] Arranque automatico registrado en Programador de Tareas (SIPE_Agente_Impresion_POS).
)

:: 7. Iniciar inmediatamente y verificar /health
echo [INFO] Iniciando agente de impresion en segundo plano...
start "" wscript.exe "%VBS_PATH%"
timeout /t 2 /nobreak >nul

echo [INFO] Verificando estado en http://127.0.0.1:18181/health ...
powershell -NoProfile -Command ^
  "try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:18181/health' -TimeoutSec 5; if ($r.ok) { Write-Host ('[OK] Agente activo v' + $r.version + ' | Impresora: ' + ($r.printerName -replace '^$','Predeterminada')) -ForegroundColor Green } else { exit 1 } } catch { Write-Host '[AVISO] El agente aun esta iniciando o requiere revision en print-agent.log' -ForegroundColor Yellow }"

echo.
echo ========================================================================
echo   INSTALACION COMPLETADA.
echo   Esta caja ya puede imprimir tickets directo sin F10 + Enter.
echo   Puede probar o cambiar la impresora desde SIPE:
echo   Configuracion -^> Agentes y Conectores
echo ========================================================================
echo.
pause
exit /b 0
