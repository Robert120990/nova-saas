@echo off
title Detener Agente de Impresion POS - SIPE WEB
color 0E
cd /d "%~dp0"

echo Deteniendo Agente de Impresion POS en segundo plano...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe' AND CommandLine LIKE '%%print-agent.js%%'\" -ErrorAction SilentlyContinue | Invoke-CimMethod -MethodName Terminate" >nul 2>nul
echo [OK] Agente detenido.
pause
