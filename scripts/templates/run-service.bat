@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"
set "NODE_EXE=%APP_DIR%\runtime\node.exe"
set "ENTRY_JS=%APP_DIR%\server\src\index.js"
set "DATA_DIR=%APP_DIR%\data"
set "LOG_FILE=%DATA_DIR%\server.log"
set "LOG_OLD=%DATA_DIR%\server.log.old"
set "STOP_FLAG=%DATA_DIR%\.stop-requested"
set "MAX_LOG_BYTES=5242880"

if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
cd /d "%APP_DIR%\"

if not exist "%NODE_EXE%" (
  echo [%DATE% %TIME%] [ERROR] runtime\node.exe not found: "%NODE_EXE%">>"%LOG_FILE%"
  exit /b 1
)

if not exist "%ENTRY_JS%" (
  echo [%DATE% %TIME%] [ERROR] server\src\index.js not found: "%ENTRY_JS%">>"%LOG_FILE%"
  exit /b 1
)

:loop
if exist "%STOP_FLAG%" (
  echo [%DATE% %TIME%] Stop requested. Exiting supervisor loop.>>"%LOG_FILE%"
  exit /b 0
)

call :rotate_log

echo [%DATE% %TIME%] Starting Server Storage Manager...>>"%LOG_FILE%"
"%NODE_EXE%" "%ENTRY_JS%" >>"%LOG_FILE%" 2>&1
set "EXIT_CODE=%ERRORLEVEL%"
echo [%DATE% %TIME%] Process exited with code %EXIT_CODE%.>>"%LOG_FILE%"

if exist "%STOP_FLAG%" (
  echo [%DATE% %TIME%] Stop requested. Exiting supervisor loop.>>"%LOG_FILE%"
  exit /b 0
)

echo [%DATE% %TIME%] Unexpected exit. Restarting in 5 seconds...>>"%LOG_FILE%"
ping -n 6 127.0.0.1 >nul
goto loop

:rotate_log
if not exist "%LOG_FILE%" exit /b 0
set "SSM_LOG_FILE=%LOG_FILE%"
set "SSM_LOG_OLD=%LOG_OLD%"
set "SSM_MAX_BYTES=%MAX_LOG_BYTES%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f=$env:SSM_LOG_FILE; $old=$env:SSM_LOG_OLD; $max=[int64]$env:SSM_MAX_BYTES; if(Test-Path -LiteralPath $f){ if((Get-Item -LiteralPath $f).Length -ge $max){ Move-Item -LiteralPath $f -Destination $old -Force } }" >nul 2>&1
exit /b 0
