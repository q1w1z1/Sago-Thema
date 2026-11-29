#!/usr/bin/env sh
set -e

REPO_RAW="https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main"
INSTALL_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/sago-ui-audio-sync"
SYSTEMD_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
SCRIPT_PATH="$INSTALL_DIR/audio-sync-linux.py"
SERVICE_PATH="$SYSTEMD_DIR/sago-audio-sync.service"

echo "=================================================="
echo "  Sago UI - Live Audio Sync Installer (Linux)"
echo "  PipeWire / PulseAudio Spotify-Only Bridge"
echo "=================================================="

if ! command -v python3 >/dev/null 2>&1; then
    echo "[Sago UI] ERROR: python3 is required."
    exit 1
fi

if ! command -v parec >/dev/null 2>&1 || ! command -v pactl >/dev/null 2>&1; then
    echo "[Sago UI] WARNING: 'parec' or 'pactl' not found. Install 'pulseaudio-utils' or 'pipewire-pulse'."
fi

mkdir -p "$INSTALL_DIR" "$SYSTEMD_DIR"

if [ -f "./audio-sync-linux.py" ]; then
    cp "./audio-sync-linux.py" "$SCRIPT_PATH"
else
    curl -fsSL "$REPO_RAW/audio-sync-linux.py" -o "$SCRIPT_PATH"
fi
chmod +x "$SCRIPT_PATH"

cat > "$SERVICE_PATH" <<EOF
[Unit]
Description=Sago UI Spotify-Isolated Live Audio Sync Bridge
After=pipewire-pulse.service pulseaudio.service

[Service]
Type=simple
ExecStart=/usr/bin/env python3 "$SCRIPT_PATH"
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF

if command -v systemctl >/dev/null 2>&1 && systemctl --user daemon-reload >/dev/null 2>&1 && systemctl --user enable --now sago-audio-sync.service >/dev/null 2>&1; then
    echo "[Sago UI] Done! User service 'sago-audio-sync.service' is active."
else
    pkill -f "audio-sync-linux.py" 2>/dev/null || true
    nohup python3 "$SCRIPT_PATH" >/dev/null 2>&1 &
    echo "[Sago UI] Started in background (no active systemd user session detected)."
fi
