$ErrorActionPreference = "Stop"

$repoRaw = "https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main"
$installDir = Join-Path $env:LOCALAPPDATA "SagoUIAudioSync"
$psPath = Join-Path $installDir "audio-sync.ps1"
$vbsPath = Join-Path $installDir "start-audio-sync-silent.vbs"

Write-Host ""
Write-Host "==================================================" -ForegroundColor DarkGray
Write-Host "  Sago UI - Live Audio Sync Installer (Windows)" -ForegroundColor Gray
Write-Host "  Spotify-only WASAPI Process Loopback | 0.1% CPU" -ForegroundColor DarkCyan
Write-Host "==================================================" -ForegroundColor DarkGray
Write-Host ""

Write-Host "[1/4] Stopping any previous audio-sync process..." -ForegroundColor DarkGray
Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*audio-sync.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Write-Host "[2/4] Downloading audio-sync bridge to $installDir ..." -ForegroundColor DarkGray
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Invoke-WebRequest -UseBasicParsing -Uri "$repoRaw/audio-sync.ps1" -OutFile $psPath
Invoke-WebRequest -UseBasicParsing -Uri "$repoRaw/start-audio-sync-silent.vbs" -OutFile $vbsPath

Write-Host "[3/4] Registering silent Windows startup (no admin required)..." -ForegroundColor DarkGray
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
Set-ItemProperty -Path $runKey -Name "SagoUIAudioSync" -Value "wscript.exe `"$vbsPath`""

Write-Host "[4/4] Launching silent background bridge..." -ForegroundColor DarkGray
Start-Process -FilePath "wscript.exe" -ArgumentList "`"$vbsPath`""

Write-Host ""
Write-Host "[Sago UI] Done! Live audio sync is now running silently in the background." -ForegroundColor Green
Write-Host "          Open Spotify and press Alt+F - you should see 'LIVE WS' in the bottom-right." -ForegroundColor Gray
Write-Host "          To uninstall anytime:" -ForegroundColor DarkGray
Write-Host "          irm $repoRaw/uninstall-audio-sync.ps1 | iex" -ForegroundColor DarkCyan
Write-Host ""
