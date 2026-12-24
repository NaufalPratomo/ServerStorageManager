@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"
set "RULE_NAME=Server Storage Manager"
set "NO_PAUSE=0"

if /i "%~1"=="--nopause" set "NO_PAUSE=1"

net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Script ini harus dijalankan sebagai Administrator.
  echo Klik kanan allow-firewall.bat lalu pilih "Run as administrator".
  if "%NO_PAUSE%"=="0" pause
  exit /b 1
)

set "PORT="
set "SSM_APP_DIR=%APP_DIR%"
for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=3000; $f=Join-Path $env:SSM_APP_DIR 'config.json'; if(Test-Path -LiteralPath $f){ try { $c=Get-Content -LiteralPath $f -Raw | ConvertFrom-Json; $n=0; if([int]::TryParse([string]$c.port,[ref]$n) -and $n -ge 1 -and $n -le 65535){ $p=$n } } catch {} }; Write-Output $p"`) do set "PORT=%%P"
if not defined PORT set "PORT=3000"

echo Mengatur Windows Firewall untuk port TCP %PORT%...
netsh advfirewall firewall delete rule name="%RULE_NAME%" >nul 2>&1
netsh advfirewall firewall add rule name="%RULE_NAME%" dir=in action=allow protocol=TCP localport=%PORT% profile=any
if errorlevel 1 (
  echo [ERROR] Gagal menambahkan aturan Windows Firewall untuk port %PORT%.
  if "%NO_PAUSE%"=="0" pause
  exit /b 1
)

echo [OK] Aturan Firewall "%RULE_NAME%" berhasil dibuka untuk TCP port %PORT% (profile=any).
if "%NO_PAUSE%"=="0" pause
exit /b 0
