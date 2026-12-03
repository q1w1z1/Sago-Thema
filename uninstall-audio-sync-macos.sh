#!/usr/bin/env sh
set -e

LABEL="com.sagoui.audiosync"
INSTALL_DIR="$HOME/Library/Application Support/SagoUIAudioSync"
PLIST_PATH="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_PATH="$HOME/Library/Logs/sago-audio-sync.log"
DSP_LOG_PATH="$HOME/Library/Logs/sago-audio-sync-dsp.csv"
UID_NUM="$(id -u)"

echo "=================================================="
echo "  Sago UI - Uninstall Live Audio Sync (macOS)"
echo "=================================================="

launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || launchctl unload "$PLIST_PATH" 2>/dev/null || true
pkill -f "SagoAudioSync.app/Contents/MacOS/SagoAudioSync" 2>/dev/null || true

rm -f "$PLIST_PATH" "$LOG_PATH" "$DSP_LOG_PATH" "/tmp/sago_ui_audio_sync_${UID_NUM}_29771.lock"
rm -rf "$INSTALL_DIR"

echo "[Sago UI] Uninstalled macOS Live Audio Sync Bridge and removed LaunchAgent."
