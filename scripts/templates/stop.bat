@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"
set "DATA_DIR=%APP_DIR%\data"
set "PID_FILE=%DATA_DIR%\server.pid"
set "STOP_FLAG=%DATA_DIR%\.stop-requested"
set "NO_PAUSE=0"
set "IS_ADMIN=0"

if /i "%~1"=="--nopause" set "NO_PAUSE=1"

net session >nul 2>&1
if not errorlevel 1 set "IS_ADMIN=1"

if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
>"%STOP_FLAG%" echo stop

echo Menghentikan Server Storage Manager...

if "%IS_ADMIN%"=="1" (
  schtasks /End /TN "ServerStorageManager" >nul 2>&1
)

set "SSM_APP_DIR=%APP_DIR%"
set "SSM_PID_FILE=%PID_FILE%"
set "SSM_IS_ADMIN=%IS_ADMIN%"
set "STOP_CODE=0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$app=$env:SSM_APP_DIR; $pidFile=$env:SSM_PID_FILE; $isAdmin=($env:SSM_IS_ADMIN -eq '1'); $entry=Join-Path $app 'server\src\index.js'; $bat=Join-Path $app 'run-service.bat'; $vbs=Join-Path $app 'run-hidden.vbs'; $taskActive=$false; try { $t=Get-ScheduledTask -TaskName 'ServerStorageManager' -ErrorAction SilentlyContinue; if($t -and $t.State -eq 'Running'){ $taskActive=$true } } catch { $taskActive=$false }; if(-not $taskActive -and -not $isAdmin){ $q=(schtasks /Query /TN 'ServerStorageManager' /FO CSV /NH 2>&1 | Out-String); if($q -match 'Running'){ $taskActive=$true } }; $needAdmin=$false; $killError=$false; $unverifiedPid=$false; if(Test-Path -LiteralPath $pidFile){ $raw=(Get-Content -LiteralPath $pidFile -Raw -ErrorAction SilentlyContinue); if($raw){ $raw=$raw.Trim() }; $pidVal=0; if([int]::TryParse([string]$raw,[ref]$pidVal) -and $pidVal -gt 0){ $p=Get-CimInstance Win32_Process -Filter ('ProcessId=' + $pidVal) -ErrorAction SilentlyContinue; if($p){ if($p.Name -ieq 'node.exe'){ if($p.CommandLine -and $p.CommandLine.IndexOf($entry,[StringComparison]::OrdinalIgnoreCase) -ge 0){ Write-Output ('Menghentikan proses server PID ' + $pidVal + '...'); try { Stop-Process -Id $pidVal -Force -ErrorAction Stop } catch { $killError=$true } } elseif(-not $p.CommandLine -and -not $isAdmin){ $unverifiedPid=$true; $needAdmin=$true } else { Write-Output ('[INFO] PID ' + $pidVal + ' bukan proses Server Storage Manager (PID sudah dipakai ulang). Tidak dihentikan.') } } else { Write-Output ('[INFO] PID ' + $pidVal + ' bukan node.exe (' + $p.Name + '). Tidak dihentikan.') } } } }; $matches=@(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -and ( ($_.Name -ieq 'cmd.exe' -and $_.CommandLine.IndexOf($bat,[StringComparison]::OrdinalIgnoreCase) -ge 0) -or ($_.Name -ieq 'wscript.exe' -and $_.CommandLine.IndexOf($vbs,[StringComparison]::OrdinalIgnoreCase) -ge 0) -or ($_.Name -ieq 'node.exe' -and $_.CommandLine.IndexOf($entry,[StringComparison]::OrdinalIgnoreCase) -ge 0) ) }); $ordered=@($matches | Where-Object { $_.Name -ine 'node.exe' }) + @($matches | Where-Object { $_.Name -ieq 'node.exe' }); foreach($m in $ordered){ try { Stop-Process -Id $m.ProcessId -Force -ErrorAction Stop } catch { $killError=$true } }; Start-Sleep -Milliseconds 300; $remaining=@(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -and ( ($_.Name -ieq 'cmd.exe' -and $_.CommandLine.IndexOf($bat,[StringComparison]::OrdinalIgnoreCase) -ge 0) -or ($_.Name -ieq 'wscript.exe' -and $_.CommandLine.IndexOf($vbs,[StringComparison]::OrdinalIgnoreCase) -ge 0) -or ($_.Name -ieq 'node.exe' -and $_.CommandLine.IndexOf($entry,[StringComparison]::OrdinalIgnoreCase) -ge 0) ) }); if($remaining.Count -gt 0 -or $killError){ exit 1 }; if($needAdmin -or ($taskActive -and -not $isAdmin)){ exit 2 }; if(Test-Path -LiteralPath $pidFile){ Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue }; exit 0"
set "STOP_CODE=%ERRORLEVEL%"

if "%STOP_CODE%"=="2" (
  echo [PERINGATAN] Task "ServerStorageManager" atau proses server berjalan sebagai SYSTEM dan tidak dapat dihentikan tanpa hak Administrator.
  echo Klik kanan stop.bat lalu pilih "Run as administrator".
  if "%NO_PAUSE%"=="0" pause
  exit /b 1
)

if not "%STOP_CODE%"=="0" (
  echo [PERINGATAN] Proses server masih berjalan atau gagal dihentikan.
  echo Jika server berjalan lewat Task Scheduler sebagai SYSTEM, klik kanan stop.bat lalu pilih "Run as administrator".
  if "%NO_PAUSE%"=="0" pause
  exit /b 1
)

echo Server Storage Manager telah dihentikan.
if "%NO_PAUSE%"=="0" pause
exit /b 0
