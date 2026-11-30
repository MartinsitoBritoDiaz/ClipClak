@echo off
setlocal
title Panel Casa Clips
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo No encuentro Node.js en este PC.
  echo Avisale a Claude: "el panel no abre porque no encuentra node".
  pause
  exit /b 1
)
rem --- Variables del panel (esta carpeta, herramientas ya instaladas en la carpeta de GTA que SOLO se leen, puerto) ---
set "GTA_DIR=%~dp0"
if "%GTA_DIR:~-1%"=="\" set "GTA_DIR=%GTA_DIR:~0,-1%"
set "GTA_TOOLS=D:\CLIPS OBS LAPTOP\gta 6\herramientas"
set "PANEL_PORT=4181"
curl.exe -s -o nul http://localhost:%PANEL_PORT%/api/config
if not errorlevel 1 (
  echo El panel ya estaba encendido.
  if /i not "%~1"=="/nobrowser" start "" "http://localhost:%PANEL_PORT%"
  exit /b 0
)
echo Arrancando el panel, espera unos segundos...
start "Servidor del panel Casa Clips - no cierres esta ventana" /min cmd /k node "%~dp0panel\server.mjs" --port %PANEL_PORT%
set /a intentos=0
:espera
set /a intentos+=1
curl.exe -s -o nul http://localhost:%PANEL_PORT%/api/config
if not errorlevel 1 goto listo
if %intentos% GEQ 45 goto fallo
ping -n 2 127.0.0.1 >nul
goto espera
:listo
echo Listo: el panel esta en http://localhost:%PANEL_PORT%
if /i not "%~1"=="/nobrowser" start "" "http://localhost:%PANEL_PORT%"
echo Para apagarlo del todo, cierra la ventana minimizada "Servidor del panel Casa Clips".
ping -n 7 127.0.0.1 >nul
exit /b 0
:fallo
echo El panel no arranco en 45 segundos.
echo Abre la ventana "Servidor del panel Casa Clips" (barra de tareas) para ver el error y mandale una captura a Claude.
pause
exit /b 1
