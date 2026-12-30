@echo off
echo Deteniendo Conector Local CCTV...
wmic process where "commandline like '%%camera-agent.js%%'" call terminate >nul 2>&1
taskkill /im go2rtc.exe /f >nul 2>&1
echo [OK] Conector detenido.
pause
