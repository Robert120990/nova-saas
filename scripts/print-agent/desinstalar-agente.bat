@echo off
title Desinstalar Agente de Impresion POS - SIPE WEB
color 0C
cd /d "%~dp0"

echo Deteniendo proceso del agente...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe' AND CommandLine LIKE '%%print-agent.js%%'\" -ErrorAction SilentlyContinue | Invoke-CimMethod -MethodName Terminate" >nul 2>nul

echo Eliminando tarea programada SIPE_Agente_Impresion_POS...
schtasks /Delete /TN "SIPE_Agente_Impresion_POS" /F >nul 2>nul

if exist "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\SIPE-Agente-Impresion.vbs" (
    del /q "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\SIPE-Agente-Impresion.vbs" >nul 2>nul
)

echo.
echo [OK] El inicio automatico ha sido removido de este equipo.
pause
