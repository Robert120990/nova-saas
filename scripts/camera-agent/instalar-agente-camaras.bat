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

if not exist "%INSTALL_DIR%\go2rtc.exe" (
    echo Descargando go2rtc oficial para Windows ^(64-bit^)...
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; " ^
      "Invoke-WebRequest -Uri 'https://github.com/AlexxIT/go2rtc/releases/latest/download/go2rtc_win64.zip' -OutFile '%INSTALL_DIR%\go2rtc.zip'; " ^
      "Expand-Archive -Path '%INSTALL_DIR%\go2rtc.zip' -DestinationPath '%INSTALL_DIR%' -Force; " ^
      "Remove-Item '%INSTALL_DIR%\go2rtc.zip' -Force"
    if not exist "%INSTALL_DIR%\go2rtc.exe" (
        echo [ADVERTENCIA] No se pudo descargar go2rtc.exe automaticamente.
        echo Descarguelo manualmente de https://github.com/AlexxIT/go2rtc/releases y coloquelo en:
        echo %INSTALL_DIR%\go2rtc.exe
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
