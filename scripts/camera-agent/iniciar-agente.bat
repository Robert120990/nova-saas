@echo off
title Conector Local CCTV - SIPE WEB
cd /d "%~dp0"
:loop
node camera-agent.js
echo [AVISO] El conector se detuvo. Reintentando en 5 segundos...
timeout /t 5 /nobreak >nul
goto loop
