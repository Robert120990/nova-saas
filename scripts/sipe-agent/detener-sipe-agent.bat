@echo off
title Detener SIPE Agent Unificado
echo Deteniendo SIPE Agent Unificado y sus modulos...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe' AND (CommandLine LIKE '%sipe-agent.js%' OR CommandLine LIKE '%SIPE-Agent\\modules%')\" | Invoke-CimMethod -MethodName Terminate" >nul 2>&1
taskkill /im go2rtc.exe /f >nul 2>&1
echo [OK] SIPE Agent detenido.
pause
