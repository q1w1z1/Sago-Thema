#!/usr/bin/env sh
set -e

REPO_RAW="https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main"
LABEL="com.sagoui.audiosync"
INSTALL_DIR="$HOME/Library/Application Support/SagoUIAudioSync"
APP_PATH="$INSTALL_DIR/SagoAudioSync.app"
CONTENTS_DIR="$APP_PATH/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
BIN_PATH="$MACOS_DIR/SagoAudioSync"
INFO_PLIST="$CONTENTS_DIR/Info.plist"
SRC_PATH="$INSTALL_DIR/audio-sync-macos.swift"
LAUNCH_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$LAUNCH_DIR/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs"
LOG_PATH="$LOG_DIR/sago-audio-sync.log"
UID_NUM="$(id -u)"

echo "=================================================="
echo "  Sago UI - Live Audio Sync Installer (macOS)"
echo "  CoreAudio Process Tap (Spotify Only, 0ms)"
echo "=================================================="

if [ "$(uname -s)" != "Darwin" ]; then
    echo "[Sago UI] ERROR: This installer is for macOS only."
    exit 1
fi

MACOS_VER="$(sw_vers -productVersion 2>/dev/null || echo "0.0")"
MACOS_MAJOR="$(echo "$MACOS_VER" | awk -F. '{print $1+0}')"
MACOS_MINOR="$(echo "$MACOS_VER" | awk -F. '{print $2+0}')"

if [ "$MACOS_MAJOR" -lt 14 ] || { [ "$MACOS_MAJOR" -eq 14 ] && [ "$MACOS_MINOR" -lt 2 ]; }; then
    echo "[Sago UI] ERROR: macOS $MACOS_VER detected."
    echo "[Sago UI] Native Spotify-only CoreAudio Process Tap requires macOS 14.2 (Sonoma) or newer."
    echo "[Sago UI] Fallback for older macOS:"
    echo "          1) brew install blackhole-2ch"
    echo "          2) Audio MIDI Setup -> Multi-Output Device (Speakers + BlackHole 2ch)"
    echo "          3) Press Alt+F in Spotify and click 'Loopback'."
    exit 1
fi

if ! xcode-select -p >/dev/null 2>&1 || ! xcrun --find swiftc >/dev/null 2>&1; then
    echo "[Sago UI] Apple Command Line Tools (swiftc) are required to compile the local audio bridge."
    echo "[Sago UI] Launching installer prompt now (xcode-select --install)..."
    xcode-select --install 2>/dev/null || true
    echo "[Sago UI] After Command Line Tools finish installing, re-run this command."
    exit 1
fi

echo "[Sago UI] macOS $MACOS_VER detected. Stopping any previous bridge..."
launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || launchctl unload "$PLIST_PATH" 2>/dev/null || true
pkill -f "SagoAudioSync.app/Contents/MacOS/SagoAudioSync" 2>/dev/null || true
sleep 0.4

mkdir -p "$MACOS_DIR" "$LAUNCH_DIR" "$LOG_DIR"

if [ -f "./audio-sync-macos.swift" ]; then
    echo "[Sago UI] Using local audio-sync-macos.swift..."
    cp "./audio-sync-macos.swift" "$SRC_PATH"
else
    echo "[Sago UI] Downloading audio-sync-macos.swift..."
    curl -fsSL "$REPO_RAW/audio-sync-macos.swift" -o "$SRC_PATH"
fi

echo "[Sago UI] Compiling native Swift CoreAudio bridge (takes ~2-4 seconds)..."
xcrun swiftc -O "$SRC_PATH" -o "$BIN_PATH"
chmod +x "$BIN_PATH"

cat > "$INFO_PLIST" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleDisplayName</key>
    <string>Sago UI Audio Sync</string>
    <key>CFBundleExecutable</key>
    <string>SagoAudioSync</string>
    <key>CFBundleIdentifier</key>
    <string>com.sagoui.audiosync</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>SagoAudioSync</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>3.0.0</string>
    <key>CFBundleVersion</key>
    <string>3</string>
    <key>LSMinimumSystemVersion</key>
    <string>14.2</string>
    <key>LSUIElement</key>
    <true/>
    <key>NSAudioCaptureUsageDescription</key>
    <string>Sago UI captures Spotify audio locally (127.0.0.1:29771) to drive real-time bass and visualizer effects. No audio leaves your Mac.</string>
</dict>
</plist>
EOF

echo "[Sago UI] Signing local app bundle..."
codesign --force --deep --sign - --identifier "$LABEL" \
    --requirements "=designated => identifier \"$LABEL\"" "$APP_PATH" >/dev/null 2>&1 \
    || codesign --force --deep --sign - --identifier "$LABEL" "$APP_PATH" >/dev/null 2>&1

echo ""
echo "[Sago UI] Requesting System Audio Recording permission (one-time)..."
echo "          -> If macOS pops up an alert for 'SagoAudioSync', click ALLOW."
open -W -a "$APP_PATH" --args --prime-tcc >/dev/null 2>&1 || true

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$LABEL</string>
    <key>ProgramArguments</key>
    <array>
        <string>$BIN_PATH</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <dict>
        <key>SuccessfulExit</key>
        <false/>
    </dict>
    <key>LimitLoadToSessionType</key>
    <string>Aqua</string>
    <key>StandardOutPath</key>
    <string>$LOG_PATH</string>
    <key>StandardErrorPath</key>
    <string>$LOG_PATH</string>
</dict>
</plist>
EOF

echo "[Sago UI] Enabling LaunchAgent auto-start..."
launchctl bootstrap "gui/$UID_NUM" "$PLIST_PATH" 2>/dev/null || launchctl load -w "$PLIST_PATH"

READY=0
for _ in 1 2 3 4 5 6; do
    if curl -sf "http://127.0.0.1:29771/" >/dev/null 2>&1; then
        READY=1
        break
    fi
    sleep 0.5
done

echo ""
if [ "$READY" -eq 1 ]; then
    echo "[Sago UI] Done! Live Audio Sync Bridge is active on 127.0.0.1:29771."
else
    echo "[Sago UI] Installed LaunchAgent. Check log if Spotify does not connect: $LOG_PATH"
fi
echo ""
echo "[Sago UI] IMPORTANT (macOS Privacy):"
echo "  - If bass stays flat while Spotify is playing, open:"
echo "    System Settings -> Privacy & Security -> Screen & System Audio Recording"
echo "    -> 'System Audio Recording Only' -> enable SagoAudioSync."
echo "  - Runs silently in background (no Dock icon, ~0% CPU when Spotify is closed)."
echo "  - Self-check anytime: \"$BIN_PATH\" --check"
