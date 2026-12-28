@echo off
title Instalador Conector Local CCTV - SIPE WEB
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "DEFAULT_SERVER_URL=https://sys.sipesv.com"
set "INSTALL_DIR=%LOCALAPPDATA%\SIPE-Camera-Agent"
set "TASK_NAME=SIPE-Camera-Agent"

echo ================================================================
echo   INSTALADOR - CONECTOR LOCAL DE CAMARAS CCTV (go2rtc)
echo ================================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js no esta instalado. Descargue Node.js LTS desde https://nodejs.org
    pause
    exit /b 1
)

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
copy /y "camera-agent.js" "%INSTALL_DIR%\" >nul
copy /y "go2rtc.yaml" "%INSTALL_DIR%\" >nul
copy /y "iniciar-agente.bat" "%INSTALL_DIR%\" >nul
copy /y "detener-agente.bat" "%INSTALL_DIR%\" >nul
copy /y "desinstalar-agente.bat" "%INSTALL_DIR%\" >nul

if exist "config.json" (
    copy /y "config.json" "%INSTALL_DIR%\" >nul
) else if exist "config.json.example" (
    copy /y "config.json.example" "%INSTALL_DIR%\config.json" >nul
)

set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
set "GO2RTC_ZIP=go2rtc_win64.zip"
if /i "%ARCH%"=="x86" set "GO2RTC_ZIP=go2rtc_win32.zip"
if /i "%ARCH%"=="ARM64" set "GO2RTC_ZIP=go2rtc_win_arm64.zip"
set "GO2RTC_URL=https://github.com/AlexxIT/go2rtc/releases/latest/download/%GO2RTC_ZIP%"

if not exist "%INSTALL_DIR%\go2rtc.exe" (
    echo Descargando go2rtc oficial ^(%GO2RTC_ZIP%^)...
    where curl.exe >nul 2>&1
    if not errorlevel 1 (
        curl.exe -fsSL -L "%GO2RTC_URL%" -o "%INSTALL_DIR%\go2rtc.zip"
    )
    if not exist "%INSTALL_DIR%\go2rtc.zip" (
        powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri '%GO2RTC_URL%' -OutFile '%INSTALL_DIR%\go2rtc.zip'"
    )
    if exist "%INSTALL_DIR%\go2rtc.zip" (
        where tar.exe >nul 2>&1
        if not errorlevel 1 (
            tar.exe -xf "%INSTALL_DIR%\go2rtc.zip" -C "%INSTALL_DIR%"
        ) else (
            powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Path '%INSTALL_DIR%\go2rtc.zip' -DestinationPath '%INSTALL_DIR%' -Force"
        )
        del /f /q "%INSTALL_DIR%\go2rtc.zip" >nul 2>&1
        if not exist "%INSTALL_DIR%\go2rtc.exe" (
            for %%F in ("%INSTALL_DIR%\go2rtc_windows_*.exe" "%INSTALL_DIR%\go2rtc_win*.exe") do (
                if exist "%%~fF" move /y "%%~fF" "%INSTALL_DIR%\go2rtc.exe" >nul
            )
        )
    )
    if not exist "%INSTALL_DIR%\go2rtc.exe" (
        echo Descargando go2rtc con Node.js...
        node -e "const fs=require('fs'),path=require('path'),http=require('http'),https=require('https'),zlib=require('zlib');const dl=(u,n=8)=>new Promise((ok,no)=>{const m=u.startsWith('https')?https:http;m.get(u,{headers:{'User-Agent':'SIPE-Camera-Agent/1.2.3'}},r=>{if([301,302,303,307,308].includes(r.statusCode)&&r.headers.location){r.resume();return dl(new URL(r.headers.location,u).toString(),n-1).then(ok,no);}if(r.statusCode<200||r.statusCode>=300){r.resume();return no(new Error('HTTP '+r.statusCode));}const c=[];r.on('data',d=>c.push(d));r.on('end',()=>ok(Buffer.concat(c)));}).on('error',no);});dl(process.argv[1]).then(b=>{let e=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(b.readUInt32LE(i)===0x06054b50){e=i;break;}if(e<0)throw new Error('ZIP invalido');let o=b.readUInt32LE(e+16),t=b.readUInt16LE(e+10);for(let k=0;k<t;k++){const m=b.readUInt16LE(o+10),cs=b.readUInt32LE(o+20),fn=b.readUInt16LE(o+28),ex=b.readUInt16LE(o+30),cm=b.readUInt16LE(o+32),lo=b.readUInt32LE(o+42),nm=b.subarray(o+46,o+46+fn).toString('utf8');o+=46+fn+ex+cm;if(!nm.toLowerCase().endsWith('.exe'))continue;const lfn=b.readUInt16LE(lo+26),lex=b.readUInt16LE(lo+28),dt=b.subarray(lo+30+lfn+lex,lo+30+lfn+lex+cs);const out=m===0?dt:zlib.inflateRawSync(dt);fs.writeFileSync(path.join(process.argv[2],'go2rtc.exe'),out);return;}throw new Error('EXE no encontrado en ZIP');}).catch(err=>{console.error(err.message);process.exit(1);});" "%GO2RTC_URL%" "%INSTALL_DIR%"
    )
    if not exist "%INSTALL_DIR%\go2rtc.exe" (
        echo [AVISO] El instalador no pudo bajar go2rtc.exe ahora; el conector lo reintentara automaticamente al iniciar.
        echo         Si hay proxy/firewall, descarguelo de: %GO2RTC_URL%
        echo         y coloquelo en: %INSTALL_DIR%\go2rtc.exe
    ) else (
        echo [OK] go2rtc.exe instalado correctamente.
    )
)

schtasks /create /tn "%TASK_NAME%" /tr "\"%INSTALL_DIR%\iniciar-agente.bat\"" /sc onlogon /rl limited /f >nul 2>&1
if errorlevel 1 (
    echo [AVISO] No se pudo crear la tarea automatica de inicio. Puede ejecutar iniciar-agente.bat manualmente.
) else (
    echo [OK] Inicio automatico configurado ^(%TASK_NAME%^).
)

echo.
echo Iniciando conector CCTV en segundo plano...
start "" /min cmd /c "\"%INSTALL_DIR%\iniciar-agente.bat\""
echo.
echo [LISTO] Conector instalado en: %INSTALL_DIR%
echo Puede verificar el estado "En Linea" dentro de SIPE Web -> Seguridad -> Camaras / Monitoreo.
pause
