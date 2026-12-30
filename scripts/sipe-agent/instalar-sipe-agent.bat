@echo off
title Instalador SIPE Agent Unificado
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "DEFAULT_SERVER_URL=https://sys.sipesv.com"
set "INSTALL_DIR=%LOCALAPPDATA%\SIPE-Agent"
set "TASK_NAME=SIPE-Agent"

echo ================================================================
echo   INSTALADOR AUTOMATICO - SIPE AGENT UNIFICADO
echo   (Impresion POS + Auto-Lider Fusion / Camaras / Biometrico)
echo ================================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js no esta instalado. Descargue Node.js LTS desde https://nodejs.org
    pause
    exit /b 1
)

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"

rem Detener instancia previa de SIPE-Agent si existia
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe' AND CommandLine LIKE '%sipe-agent.js%'\" | Invoke-CimMethod -MethodName Terminate" >nul 2>&1

copy /y "sipe-agent.js" "%INSTALL_DIR%\" >nul
copy /y "iniciar-sipe-agent.bat" "%INSTALL_DIR%\" >nul
copy /y "detener-sipe-agent.bat" "%INSTALL_DIR%\" >nul
copy /y "desinstalar-sipe-agent.bat" "%INSTALL_DIR%\" >nul

if exist "config.json" (
    copy /y "config.json" "%INSTALL_DIR%\" >nul
) else if exist "config.json.example" (
    if not exist "%INSTALL_DIR%\config.json" (
        copy /y "config.json.example" "%INSTALL_DIR%\config.json" >nul
    )
)

schtasks /create /tn "%TASK_NAME%" /tr "\"%INSTALL_DIR%\iniciar-sipe-agent.bat\"" /sc onlogon /rl limited /f >nul 2>&1
if errorlevel 1 (
    echo [AVISO] No se pudo crear tarea de inicio automatico. Puede ejecutar iniciar-sipe-agent.bat manualmente.
) else (
    echo [OK] Inicio automatico configurado ^(%TASK_NAME%^).
)

echo.
echo Iniciando SIPE Agent Unificado en segundo plano...
start "" /min cmd /c "\"%INSTALL_DIR%\iniciar-sipe-agent.bat\""
echo.
echo [LISTO] Instalado en: %INSTALL_DIR%
echo No necesita configurar nada mas:
echo  - Esta PC ya cuenta con Impresion POS automatica.
echo  - El servidor asigna automaticamente 1 solo lider de Fusion/Camaras/Biometrico
echo    por sucursal sin duplicar datos ni generar conflictos.
pause
