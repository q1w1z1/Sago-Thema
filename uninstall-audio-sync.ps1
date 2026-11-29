$ErrorActionPreference = "SilentlyContinue"

$installDir = Join-Path $env:LOCALAPPDATA "SagoUIAudioSync"

Write-Host "[Sago UI] Removing Windows startup entry..." -ForegroundColor DarkGray
Remove-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" -Name "SagoUIAudioSync" -ErrorAction SilentlyContinue

Write-Host "[Sago UI] Stopping background audio-sync process..." -ForegroundColor DarkGray
Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" |
    Where-Object { $_.CommandLine -like '*audio-sync.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

if (Test-Path $installDir) {
    Start-Sleep -Milliseconds 300
    Remove-Item -Path $installDir -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "[Sago UI] Uninstalled cleanly." -ForegroundColor Green
