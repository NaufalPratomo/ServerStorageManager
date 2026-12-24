@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"
set "NODE_EXE=%APP_DIR%\runtime\node.exe"
set "ENTRY_JS=%APP_DIR%\server\src\index.js"
set "DATA_DIR=%APP_DIR%\data"
set "STOP_FLAG=%DATA_DIR%\.stop-requested"
set "BG_MODE=0"

if /i "%~1"=="--bg" set "BG_MODE=1"

if not exist "%NODE_EXE%" (
  echo [ERROR] runtime\node.exe tidak ditemukan di:
  echo   "%NODE_EXE%"
  echo Pastikan seluruh folder ServerStorageManager sudah diekstrak dengan lengkap.
  if "%BG_MODE%"=="0" pause
  exit /b 1
)

if not exist "%ENTRY_JS%" (
  echo [ERROR] server\src\index.js tidak ditemukan di:
  echo   "%ENTRY_JS%"
  if "%BG_MODE%"=="0" pause
  exit /b 1
)

if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
if exist "%STOP_FLAG%" del /f /q "%STOP_FLAG%" >nul 2>&1

set "PORT="
set "SSM_APP_DIR=%APP_DIR%"
for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=3000; $f=Join-Path $env:SSM_APP_DIR 'config.json'; if(Test-Path -LiteralPath $f){ try { $c=Get-Content -LiteralPath $f -Raw | ConvertFrom-Json; $n=0; if([int]::TryParse([string]$c.port,[ref]$n) -and $n -ge 1 -and $n -le 65535){ $p=$n } } catch {} }; Write-Output $p"`) do set "PORT=%%P"
if not defined PORT set "PORT=3000"

echo ========================================================
echo   Server Storage Manager
echo ========================================================
echo Folder : "%APP_DIR%"
echo Lokal  : http://localhost:%PORT%
set "SSM_PORT=%PORT%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$port=$env:SSM_PORT; $ips=@(); try { $ips=Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.AddressState -eq 'Preferred' } | Select-Object -ExpandProperty IPAddress -Unique } catch { $ips=[System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) | Where-Object { $_.AddressFamily -eq 'InterNetwork' -and $_.IPAddressToString -notlike '127.*' -and $_.IPAddressToString -notlike '169.254.*' } | ForEach-Object { $_.IPAddressToString } | Select-Object -Unique }; foreach($ip in $ips){ Write-Output ('LAN    : http://' + $ip + ':' + $port) }"
echo ========================================================
echo.

if "%BG_MODE%"=="1" (
  if not exist "%APP_DIR%\run-hidden.vbs" (
    echo [ERROR] run-hidden.vbs tidak ditemukan.
    exit /b 1
  )
  start "" wscript.exe "%APP_DIR%\run-hidden.vbs"
  echo Server dijalankan di latar belakang.
  echo Log    : "%DATA_DIR%\server.log"
  echo Stop   : jalankan stop.bat
  exit /b 0
)

echo Tekan Ctrl+C untuk menghentikan server.
echo.
cd /d "%APP_DIR%\"
"%NODE_EXE%" "%ENTRY_JS%"
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
  echo.
  echo [ERROR] Server berhenti dengan kode %EXIT_CODE%.
  echo Jika port %PORT% sedang dipakai aplikasi lain, ubah nilai "port" di config.json.
  pause
)

exit /b %EXIT_CODE%
