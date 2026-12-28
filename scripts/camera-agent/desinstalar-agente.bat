@echo off
echo Desinstalando tarea automatica SIPE-Camera-Agent...
schtasks /delete /tn "SIPE-Camera-Agent" /f >nul 2>&1
wmic process where "commandline like '%%camera-agent.js%%'" call terminate >nul 2>&1
taskkill /im go2rtc.exe /f >nul 2>&1
echo [OK] Conector detenido y tarea de inicio eliminada.
echo Si desea borrar archivos, elimine: %LOCALAPPDATA%\SIPE-Camera-Agent
pause
