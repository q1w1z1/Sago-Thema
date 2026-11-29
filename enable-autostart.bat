@echo off
setlocal
set "DIR=%~dp0"
if "%DIR:~-1%"=="\" set "DIR=%DIR:~0,-1%"
set "VBS=%DIR%\start-audio-sync-silent.vbs"
echo [Sago UI] Stopping any previous audio-sync process...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe' OR Name='pwsh.exe'\" | Where-Object { $_.CommandLine -like '*audio-sync.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo [Sago UI] Registering silent Windows startup (no console window)...
reg.exe add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "SagoUIAudioSync" /t REG_SZ /d "wscript.exe \"%VBS%\"" /f >nul
if errorlevel 1 (
    echo [Sago UI] ERROR: Failed to write startup registry entry!
    pause
    exit /b 1
)
echo [Sago UI] Launching silent background service...
wscript.exe "%VBS%"
echo.
echo [Sago UI] Done! Running silently in the background with no console window.
echo           Locks onto Spotify.exe automatically and sleeps at 0%% CPU when closed.
echo           Run disable-autostart.bat anytime to uninstall.
echo.
timeout /t 4 >nul
