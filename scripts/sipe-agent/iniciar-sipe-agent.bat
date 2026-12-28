@echo off
title SIPE Agent Unificado - Conector Local
cd /d "%~dp0"
:loop
node sipe-agent.js
echo [AVISO] SIPE Agent se detuvo. Reiniciando en 4 segundos...
timeout /t 4 /nobreak >nul
goto loop
