@echo off
title Desinstalar SIPE Agent Unificado
set "INSTALL_DIR=%LOCALAPPDATA%\SIPE-Agent"
set "TASK_NAME=SIPE-Agent"
echo Eliminando tarea programada y deteniendo procesos...
schtasks /delete /tn "%TASK_NAME%" /f >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe' AND (CommandLine LIKE '%sipe-agent.js%' OR CommandLine LIKE '%SIPE-Agent\\modules%')\" | Invoke-CimMethod -MethodName Terminate" >nul 2>&1
taskkill /im go2rtc.exe /f >nul 2>&1
if exist "%INSTALL_DIR%" rmdir /s /q "%INSTALL_DIR%"
echo [OK] SIPE Agent Unificado desinstalado.
pause
