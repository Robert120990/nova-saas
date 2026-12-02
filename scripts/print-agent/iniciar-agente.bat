@echo off
title Consola Diagnostico - Agente Impresion POS (SIPE WEB)
color 0A
cd /d "%~dp0"

set "NODE_EXE="
for /f "delims=" %%i in ('where node 2^>nul') do (
    if not defined NODE_EXE set "NODE_EXE=%%i"
)
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"

if not defined NODE_EXE (
    color 0C
    echo [ERROR] Node.js no encontrado. Descargue e instale Node.js LTS desde https://nodejs.org
    pause
    exit /b 1
)

echo Deteniendo instancias previas en segundo plano...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe' AND CommandLine LIKE '%%print-agent.js%%'\" -ErrorAction SilentlyContinue | Invoke-CimMethod -MethodName Terminate" >nul 2>nul

set "SIPE_PRINT_CONSOLE=1"
echo Iniciando Agente de Impresion SIPE en modo consola...
"%NODE_EXE%" "%cd%\print-agent.js"
pause
