@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"
set "TASK_NAME=ServerStorageManager"
set "DATA_DIR=%APP_DIR%\data"
set "STOP_FLAG=%DATA_DIR%\.stop-requested"
set "NODE_EXE=%APP_DIR%\runtime\node.exe"
set "ENTRY_JS=%APP_DIR%\server\src\index.js"
set "VBS_FILE=%APP_DIR%\run-hidden.vbs"
set "SVC_FILE=%APP_DIR%\run-service.bat"

net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Script ini harus dijalankan sebagai Administrator.
  echo Klik kanan install-autostart.bat lalu pilih "Run as administrator".
  pause
  exit /b 1
)

if not exist "%NODE_EXE%" (
  echo [ERROR] runtime\node.exe tidak ditemukan: "%NODE_EXE%"
  pause
  exit /b 1
)
if not exist "%ENTRY_JS%" (
  echo [ERROR] server\src\index.js tidak ditemukan: "%ENTRY_JS%"
  pause
  exit /b 1
)
if not exist "%VBS_FILE%" (
  echo [ERROR] run-hidden.vbs tidak ditemukan: "%VBS_FILE%"
  pause
  exit /b 1
)
if not exist "%SVC_FILE%" (
  echo [ERROR] run-service.bat tidak ditemukan: "%SVC_FILE%"
  pause
  exit /b 1
)

if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"

set "PORT="
set "SSM_APP_DIR=%APP_DIR%"
for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=3000; $f=Join-Path $env:SSM_APP_DIR 'config.json'; if(Test-Path -LiteralPath $f){ try { $c=Get-Content -LiteralPath $f -Raw | ConvertFrom-Json; $n=0; if([int]::TryParse([string]$c.port,[ref]$n) -and $n -ge 1 -and $n -le 65535){ $p=$n } } catch {} }; Write-Output $p"`) do set "PORT=%%P"
if not defined PORT set "PORT=3000"

echo ========================================================
echo   Instalasi Auto-Start Server Storage Manager
echo ========================================================
echo Folder : "%APP_DIR%"
echo Port   : %PORT%
echo.

echo [1/4] Mengatur aturan Windows Firewall...
call "%APP_DIR%\allow-firewall.bat" --nopause
if errorlevel 1 (
  echo [ERROR] Gagal mengatur Firewall. Instalasi dibatalkan.
  pause
  exit /b 1
)
echo.

echo [2/4] Menghentikan instance lama (jika ada)...
call "%APP_DIR%\stop.bat" --nopause >nul 2>&1
if exist "%STOP_FLAG%" del /f /q "%STOP_FLAG%" >nul 2>&1
echo.

echo [3/4] Mendaftarkan task auto-start "%TASK_NAME%" (ONSTART, SYSTEM)...
set "SSM_APP_DIR=%APP_DIR%"
set "SSM_TASK_NAME=%TASK_NAME%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $appDir=$env:SSM_APP_DIR; $taskName=$env:SSM_TASK_NAME; $vbs=Join-Path $appDir 'run-hidden.vbs'; $existing=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue; if($existing){ Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue }; $action=New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ([char]34 + $vbs + [char]34) -WorkingDirectory $appDir; $trigger=New-ScheduledTaskTrigger -AtStartup; $principal=New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest; $settings=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew; Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Server Storage Manager - Offline LAN File Manager' -Force | Out-Null; Start-ScheduledTask -TaskName $taskName"
if errorlevel 1 (
  echo [ERROR] Gagal mendaftarkan atau menjalankan Scheduled Task "%TASK_NAME%".
  pause
  exit /b 1
)
echo [OK] Scheduled Task "%TASK_NAME%" berhasil didaftarkan dan dijalankan.
echo.

echo [4/4] Memeriksa port %PORT%...
set "SSM_PORT=%PORT%"
set "LISTENING=0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$port=[int]$env:SSM_PORT; $ok=$false; for($i=0; $i -lt 12; $i++){ Start-Sleep -Seconds 1; try { $conn=Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue; if($conn){ $ok=$true; break } } catch { $hit=netstat -ano | Select-String -Pattern (':' + $port + '\s+.*LISTENING'); if($hit){ $ok=$true; break } } }; if($ok){ exit 0 } else { exit 1 }"
if not errorlevel 1 set "LISTENING=1"

echo.
echo ========================================================
if "%LISTENING%"=="1" (
  echo   [OK] Server aktif dan mendengarkan port %PORT%!
) else (
  echo   [ERROR] Port %PORT% belum terdeteksi LISTENING setelah 12 detik.
  echo   Cek log di: "%DATA_DIR%\server.log"
)
echo --------------------------------------------------------
echo   Lokal  : http://localhost:%PORT%
powershell -NoProfile -ExecutionPolicy Bypass -Command "$port=$env:SSM_PORT; $ips=@(); try { $ips=Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.AddressState -eq 'Preferred' } | Select-Object -ExpandProperty IPAddress -Unique } catch { $ips=[System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) | Where-Object { $_.AddressFamily -eq 'InterNetwork' -and $_.IPAddressToString -notlike '127.*' -and $_.IPAddressToString -notlike '169.254.*' } | ForEach-Object { $_.IPAddressToString } | Select-Object -Unique }; foreach($ip in $ips){ Write-Output ('  LAN    : http://' + $ip + ':' + $port) }"
echo   Log    : "%DATA_DIR%\server.log"
echo   Task   : %TASK_NAME% (otomatis jalan saat server boot)
echo ========================================================
echo.
pause
if not "%LISTENING%"=="1" exit /b 1
exit /b 0
