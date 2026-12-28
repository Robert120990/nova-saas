@echo off
title Instalador Conector Local CCTV - SIPE WEB
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "DEFAULT_SERVER_URL=https://sys.sipesv.com"
set "INSTALL_DIR=%LOCALAPPDATA%\SIPE-Camera-Agent"
set "TASK_NAME=SIPE-Camera-Agent"

echo ================================================================
echo   INSTALADOR - CONECTOR LOCAL DE CAMARAS CCTV (go2rtc)
echo ================================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js no esta instalado. Descargue Node.js LTS desde https://nodejs.org
    pause
    exit /b 1
)

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
copy /y "camera-agent.js" "%INSTALL_DIR%\" >nul
copy /y "go2rtc.yaml" "%INSTALL_DIR%\" >nul
copy /y "iniciar-agente.bat" "%INSTALL_DIR%\" >nul
copy /y "detener-agente.bat" "%INSTALL_DIR%\" >nul
copy /y "desinstalar-agente.bat" "%INSTALL_DIR%\" >nul

if exist "config.json" (
    copy /y "config.json" "%INSTALL_DIR%\" >nul
) else if exist "config.json.example" (
    copy /y "config.json.example" "%INSTALL_DIR%\config.json" >nul
)

set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
set "GO2RTC_ZIP=go2rtc_win64.zip"
if /i "%ARCH%"=="x86" set "GO2RTC_ZIP=go2rtc_win32.zip"
if /i "%ARCH%"=="ARM64" set "GO2RTC_ZIP=go2rtc_win_arm64.zip"
set "GO2RTC_URL=https://github.com/AlexxIT/go2rtc/releases/latest/download/%GO2RTC_ZIP%"

if not exist "%INSTALL_DIR%\go2rtc.exe" (
    echo Descargando go2rtc oficial ^(%GO2RTC_ZIP%^)...
    where curl.exe >nul 2>&1
    if not errorlevel 1 (
        curl.exe -fsSL -L "%GO2RTC_URL%" -o "%INSTALL_DIR%\go2rtc.zip"
    )
    if not exist "%INSTALL_DIR%\go2rtc.zip" (
        powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri '%GO2RTC_URL%' -OutFile '%INSTALL_DIR%\go2rtc.zip'"
    )
    if exist "%INSTALL_DIR%\go2rtc.zip" (
        where tar.exe >nul 2>&1
        if not errorlevel 1 (
            tar.exe -xf "%INSTALL_DIR%\go2rtc.zip" -C "%INSTALL_DIR%"
        ) else (
            powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Path '%INSTALL_DIR%\go2rtc.zip' -DestinationPath '%INSTALL_DIR%' -Force"
        )
        del /f /q "%INSTALL_DIR%\go2rtc.zip" >nul 2>&1
    )
    if not exist "%INSTALL_DIR%\go2rtc.exe" (
        echo [AVISO] El instalador no pudo bajar go2rtc.exe ahora; el conector lo reintentara automaticamente al iniciar.
        echo         Si hay proxy/firewall, descarguelo de: %GO2RTC_URL%
        echo         y coloquelo en: %INSTALL_DIR%\go2rtc.exe
    ) else (
        echo [OK] go2rtc.exe descargado correctamente.
    )
)

schtasks /create /tn "%TASK_NAME%" /tr "\"%INSTALL_DIR%\iniciar-agente.bat\"" /sc onlogon /rl limited /f >nul 2>&1
if errorlevel 1 (
    echo [AVISO] No se pudo crear la tarea automatica de inicio. Puede ejecutar iniciar-agente.bat manualmente.
) else (
    echo [OK] Inicio automatico configurado ^(%TASK_NAME%^).
)

echo.
echo Iniciando conector CCTV en segundo plano...
start "" /min cmd /c "\"%INSTALL_DIR%\iniciar-agente.bat\""
echo.
echo [LISTO] Conector instalado en: %INSTALL_DIR%
echo Puede verificar el estado "En Linea" dentro de SIPE Web -> Seguridad -> Camaras / Monitoreo.
pause
