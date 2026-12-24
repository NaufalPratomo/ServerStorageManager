@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"
set "TASK_NAME=ServerStorageManager"

net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Script ini harus dijalankan sebagai Administrator.
  echo Klik kanan uninstall-autostart.bat lalu pilih "Run as administrator".
  pause
  exit /b 1
)

echo Menghapus auto-start "%TASK_NAME%" dan menghentikan server...

call "%APP_DIR%\stop.bat" --nopause >nul 2>&1

set "SSM_TASK_NAME=%TASK_NAME%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$taskName=$env:SSM_TASK_NAME; $existing=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue; if($existing){ Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction Stop; Write-Output ('[OK] Scheduled Task ' + $taskName + ' berhasil dihapus.') } else { Write-Output ('[INFO] Scheduled Task ' + $taskName + ' tidak ditemukan.') }"

call "%APP_DIR%\stop.bat" --nopause

echo.
echo Catatan: Aturan Firewall "Server Storage Manager" masih tersimpan.
echo Untuk menghapusnya manual, jalankan (Admin):
echo   netsh advfirewall firewall delete rule name="Server Storage Manager"
echo.
pause
exit /b 0
