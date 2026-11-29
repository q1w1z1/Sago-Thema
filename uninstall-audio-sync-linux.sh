#!/usr/bin/env sh

INSTALL_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/sago-ui-audio-sync"
SERVICE_PATH="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/sago-audio-sync.service"

if command -v systemctl >/dev/null 2>&1; then
    systemctl --user disable --now sago-audio-sync.service 2>/dev/null || true
    rm -f "$SERVICE_PATH"
    systemctl --user daemon-reload 2>/dev/null || true
fi

pkill -f "audio-sync-linux.py" 2>/dev/null || true
rm -rf "$INSTALL_DIR"

echo "[Sago UI] Linux audio sync bridge uninstalled cleanly."
