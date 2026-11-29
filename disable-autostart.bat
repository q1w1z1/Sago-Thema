@echo off
echo [Sago UI] Removing Windows startup entry...
reg.exe delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "SagoUIAudioSync" /f >nul 2>&1
echo [Sago UI] Stopping background audio-sync process...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe' OR Name='pwsh.exe'\" | Where-Object { $_.CommandLine -like '*audio-sync.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo.
echo [Sago UI] Auto-start removed and background service stopped.
echo.
timeout /t 3 >nul
