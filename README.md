# Sago UI — Spicetify Theme

> **English** | [Türkçe](#-türkçe)

[![Spicetify](https://img.shields.io/badge/Spicetify-Theme-1DB954?style=flat-square&logo=spotify&logoColor=white)](https://spicetify.app/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20Linux%20%7C%20macOS-3a3a44?style=flat-square)](#live-audio-sync-setup-optional--100-local)
[![Languages](https://img.shields.io/badge/UI-TR%20%7C%20EN-565664?style=flat-square)](#1-minimal-frosted-glass-settings-panel-alt--s)
[![License: MIT](https://img.shields.io/badge/License-MIT-6e6e7a?style=flat-square)](LICENSE)

A dark, misty, melancholic glassmorphism theme for **Spotify (Spicetify)** inspired by Sagopa Kajmer's nocturnal atmosphere — featuring a **hue-histogram album-adaptive & classic fog palette engine**, **"Night Rain" & street mist atmosphere**, **real-time Spotify-isolated audio explosions (Windows, macOS & Linux)**, a **minimal `Alt + S` settings panel (`TR / EN`)**, a **cinematic track-change intro**, and an interactive **`Alt + F` 3D Focus Mode** with **5-line click-to-seek synced lyrics**.

---

## Previews

### Main Theme
![Sago UI — Main Theme](assets/preview.png)

### 3D Fullscreen Focus Mode (`Alt + F`)
![Sago UI — 3D Focus Mode](assets/focus-mode.png)

---

## Features

### 1. Minimal Frosted-Glass Settings Panel (`Alt + S`)
- **Self-Contained Dark Glass UI:** Opens directly over Spotify or `Alt + F` Focus Mode (`z-index: 10200`) with instant visual feedback and zero restarts.
- **Auto & Live Localization (`TR | EN`):** Automatically matches your system language on first launch and switches live between Turkish and English.
- **Hardware Performance Profiles:** `Potato PC`, `Balanced`, and `Cinematic` scale canvas DPR, particle/shockwave/rain budgets, and GPU effects automatically.
- **Live Glass Blur (`0px – 28px`):** Tunes `--sago-blur` smoothly; setting `0px` disables `backdrop-filter` across all glass surfaces for maximum GPU savings.
- **Dual Color Engine (`src/engine.js`):**
  - **Album Cover Adaptive:** Hue-histogram weighted color extraction that preserves true album hues while strictly capping saturation and lightness — **zero harsh neon colors**, transitioning smoothly over `1.8s`.
  - **4 Fixed Classic Sago Palettes:** *Pesimist Grey-Black*, *Night Fog (Cold Slate)*, *Muted Amber & Ash*, and *Crimson Shadow*.
- **Fine Controls:** `Explosion & Beat Intensity (40%–150%)`, `Rain Density (25%–100%)`, `Track Intro Duration (2.5s–7.0s)`, Midnight Clock toggle, one-click `Preview Intro`, `Audio Sync Setup`, and `Reset Defaults`.

### 2. "Night Rain" & Street Mist Atmosphere (`G`)
- Runs inside the single existing canvas using **2 batched stroke calls** (no extra `<canvas>` or DOM nodes).
- Renders distant and foreground slanted rain streaks, wet-ground splash ripples, and drifting low street mist.
- Reacts organically to real bass/kick impacts (`rainShiver` / `rainGust`) when audio sync is active; falls peacefully with zero fake waves when silent or when `Bass Theme` is off.

### 3. Real-Time Spotify-Isolated Audio Explosions (`src/visualizer.js` + Bridges)
- **Zero Fake Sine Waves — 100% Real Audio Sync:**
  - **Windows 10/11 (`audio-sync.ps1`):** Zero-dependency PowerShell + C# **WASAPI Process Loopback** (`VAD\Process_Loopback`) captures **exclusively `Spotify.exe`** — games, YouTube, and Discord never interfere. Runs completely windowless (`~0.1% CPU` playing, `0.0% CPU` sleep when Spotify is closed), auto-reconnects when Spotify restarts, requires no admin/UAC, and restricts localhost origins to Spotify.
  - **macOS 14.2+ (`audio-sync-macos.swift`):** Native Swift **CoreAudio Process Tap** (`AudioHardwareCreateProcessTap`) captures **exclusively Spotify (`com.spotify.client` + helpers)** — **no BlackHole, no Multi-Output Device, volume keys stay intact, zero Dock icon**, compiled locally on your Mac as a silent `LaunchAgent` speaking the exact same `127.0.0.1:29771` protocol.
  - **Linux (`audio-sync-linux.py`):** Zero-pip Python 3 + `pactl`/`parec --monitor-stream` bridge isolating exclusively Spotify's PipeWire/PulseAudio stream (with optional `numpy` FFT acceleration) using the exact same `127.0.0.1:29771` (`WS` / `SSE` / `HTTP`) protocol.
  - **Browser Loopback Fallback (Older macOS `< 14.2` / Stereo Mix):** Click **`Loopback`** inside `Alt + F` Focus Mode to bind directly to `BlackHole 2ch`, `Stereo Mix`, or a PipeWire `Monitor` input.
  - **Spotify Internal Analysis Fallback:** Automatically uses `Spicetify.getAudioData` whenever available.
- **Genre-Aware DSP (Rap, EDM, Rock & Classical/Piano):**
  - **Kicks / Sub-Bass:** Concentric shockwave rings, volumetric radial shatter rays, and batched ember bursts.
  - **True Drops:** Double chromatic shockwaves + subtle impact recoil triggered only on genuine breakdowns/climaxes (no drop spam).
  - **Snares / Claps:** Crisp directional fracture glints.
  - **Classical / Piano / Acoustic:** Bounded AGC + `-50 dBFS` silence gate prevents false triggers in quiet passages while rendering delicate ripples synced to melodic notes.

### 4. `Alt + F` 3D Focus Mode & 5-Line Synced Lyrics (`src/fullscreen.js`, `src/lyrics.js`)
- **5-Line Smooth-Scrolling & Click-to-Seek Lyrics:**
  - Multi-source cascade (`CosmosAsync` → `Platform.LyricsAPI` → `GraphQL` → duration & artist verified **LRCLIB** fallback).
  - **Privacy-First Lazy Loading:** Lyrics are only fetched and ticked while `Alt + F` Focus Mode is open — zero background network requests when closed.
  - Long verses wrap cleanly up to 2 lines without `...` truncation; click any synced line to seek directly to that timestamp, or scroll with the mouse wheel to peek ahead/back (auto-returns after 4s).
- **Full Media & Volume Controls:** Heart (`♥`), Shuffle (`⇄`), Repeat (`Off / All / 1`), Mute, Volume slider (plus `±5%` mouse-wheel adjustment over the volume box), optional dimmed Midnight Clock (`HH:MM`), album + release year info, and smart auto-hiding HUD (`3.6s`).
- **60 / 144 / 240Hz Ready:** Frame-rate-independent inertia-damped 3D cover tilt, double-click cover to replay `Track Intro`, cover-locked circular frequency corona, and a batched 36-bar mirrored spectrum with gravity peak-hold caps.

### 5. Cinematic Track-Change Intro (`I`)
- On track change (or manually via `I` / Settings preview / cover double-click), panels recede smoothly for a cinematic reveal: blurred album backdrop, light flare sweep, sliced letter-by-letter title & artist, rotating kinetic background typography, and decoded corner micro-tags — dynamically scaled to your `introDuration` (`2.5s–7.0s`) and localized (`TR / EN`).

### 6. Complete Dark Glass Coverage & Zero External Dependencies
- Full dark frosted-glass restyling for Spotify's popups, dialogs, warning banners, snackbars/toasts, tooltips, and context menus — **no blinding white Encore dialogs**.
- Pure native HTML5 Canvas, CSS, and vanilla JavaScript — zero external CDNs, crash-isolated modules, keyboard accessible (`:focus-visible`, modal focus trap, `prefers-reduced-motion`).

---

## Installation

### Option 1: Spicetify Marketplace (Recommended)
1. Open **Marketplace** in Spotify → **Themes**.
2. Search for **Sago UI** and click **Install**.
3. *(Optional, for 0ms Spotify-isolated Live Audio Sync)* Open **`Alt + S`** → **`Audio Sync Setup`** (or click **`SYNC SETUP`** inside `Alt + F`) and copy the 1-line command for your OS.

### Option 2: Manual Installation
```powershell
git clone https://github.com/q1w1z1/Sago-Thema.git "$(spicetify config-dir)/Themes/sago-theme"
spicetify config current_theme sago-theme color_scheme Dark inject_theme_js 1
spicetify apply
```

---

## Live Audio Sync Setup (Optional — 100% Local)

Because Spotify deprecated its cloud `audio-analysis` API on newer desktop clients, Sago UI includes open-source **100% local** audio bridges (`127.0.0.1:29771` only — zero internet traffic, zero telemetry, Origin-restricted to Spotify).

### Windows 10/11 (PowerShell — Silent & Auto-Starts, No Admin)
```powershell
irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync.ps1 | iex
```
Uninstall anytime:
```powershell
irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync.ps1 | iex
```
> If you cloned the repo manually, you can also double-click **`enable-autostart.bat`** (or **`start-audio-sync.bat`** for a debug console) and **`disable-autostart.bat`** to remove it.

### Linux (PipeWire / PulseAudio — `systemd --user` Service)
```sh
curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync-linux.sh | sh
```
Uninstall anytime:
```sh
curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync-linux.sh | sh
```

### macOS 14.2+ (Sonoma / Sequoia — Native CoreAudio Process Tap, Spotify-Only)
No BlackHole, no Multi-Output Device, no Dock icon, and your Mac volume keys keep working normally:
```sh
curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync-macos.sh | sh
```
Uninstall anytime:
```sh
curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync-macos.sh | sh
```
> **First-Time Permission (macOS Privacy):**
> - During install, macOS will ask once to allow **`SagoAudioSync`** to access **System Audio Recording** — click **Allow** (requires Apple Command Line Tools / `swiftc`; the installer will prompt `xcode-select --install` automatically if missing).
> - If bass stays flat while Spotify is playing, check **System Settings → Privacy & Security → Screen & System Audio Recording → System Audio Recording Only** and toggle **`SagoAudioSync`** on — the bridge auto-recovers within seconds.
> - **Older macOS (`< 14.2` Ventura or earlier):** Install **BlackHole 2ch** (`brew install blackhole-2ch`), create a **Multi-Output Device** in **Audio MIDI Setup** (Speakers + BlackHole 2ch), then press **`Alt + F`** in Spotify and click **`Loopback`**.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :---: | :--- |
| `Alt + F` | Toggle 3D Fullscreen Focus Mode (anywhere) |
| `Alt + S` | Toggle Minimal Settings Panel (anywhere) |
| `Space` | Play / Pause (in Focus Mode, double-fire protected) |
| `←` / `→` | Seek `-5s` / `+5s` (`Shift` for `±15s`) |
| `↑` / `↓` | Volume `+5%` / `-5%` |
| `M` | Mute / Unmute |
| `L` | Save / Remove Liked Song (`♥`) |
| `S` | Toggle Shuffle |
| `R` | Cycle Repeat (`Off → All → One`) |
| `I` | Replay Cinematic Track Intro |
| `G` | Toggle Night Rain atmosphere |
| `Esc` | Close open modal or Focus Mode |

---

## Feedback, Bug Reports & Feature Suggestions

Have an idea for a new feature, spotted something missing, or ran into a bug? **I'm completely open to suggestions!**

- **Email:** [zickrambles@gmail.com](mailto:zickrambles@gmail.com)
- **GitHub Issues:** [Open an issue](https://github.com/q1w1z1/Sago-Thema/issues)

---

## Development / Build

`user.css` and `theme.js` are build outputs generated from `styles/` and `src/`. After editing source files, rebuild with:

- **Windows:**
  ```powershell
  powershell -ExecutionPolicy Bypass -File build.ps1
  spicetify apply
  ```
- **Linux / macOS:**
  ```sh
  sh build.sh
  spicetify apply
  ```

---

## Türkçe

Sagopa Kajmer'in karanlık, sisli ve yağmurlu gece atmosferinden ilham alan; **albüm kapağına uyumlu ve klasik sis paletli**, **"Gece Yağmuru" & sokak sisli**, **gerçek zamanlı ve sadece Spotify'a izole patlamalı ses senkronlu (Windows, macOS & Linux)**, **`Alt + S` minimal ayarlar panelli (`TR / EN`)**, **sinematik şarkı geçişli** ve **5 satırlı tıklanabilir sözlü `Alt + F` 3D Odak Modlu** **Spicetify** teması.

### Özellikler
- **Minimal Sisli Cam Ayarlar Paneli (`Alt + S` veya Üst Bar Butonu):** Hem ana ekranda hem `Alt + F` Odak Modu üzerinde canlı önizlemeyle açılır; canlı **`TR | EN`** dil geçişi, **`Patates PC / Dengeli / Sinematik`** performans profilleri, canlı **`0–28px`** cam bulanıklığı, **Albüm Kapağına Uyumlu** (hue-histogram) veya **4 Sabit Klasik Sago Paleti** (*Pesimist Gri-Siyah*, *Gece Sisi Arduvaz*, *Soluk Kehribar & Kül*, *Bordo Gölge*), patlama/yağmur şiddeti, `Track Intro` süresi (`2.5s–7.0s`), `Intro Önizle` ve canlı `FPS / ms / dB` telemetri satırı sunar.
- **"Gece Yağmuru" & Sokak Sisi (`G`):** Ek `<canvas>` açmadan mevcut motor içinde 2 toplu çizim çağrısıyla çalışan çift derinlikli eğimli yağmur çizgileri, ıslak zemin su halkaları ve süzülen alçak sokak sisi. Canlı bass vuruşlarında hafifçe titrer; `Bass Theme` kapalıyken de tek başına sakin gece yağmuru olarak çalışır.
- **Gerçek Zamanlı & Spotify'a İzole Ses Motoru:** Sahte sinüs dalgası olmadan Windows'ta **WASAPI Process Loopback** (`audio-sync.ps1`), macOS 14.2+'da yerel Swift **CoreAudio Process Tap** (`audio-sync-macos.swift` — BlackHole gerektirmez, ses tuşlarını bozmaz), Linux'ta saf Python 3 + `pactl`/`parec` (`audio-sync-linux.py`) desteği sunar. Spotify kapalıyken `%0.0 CPU` uykuda bekler, açılınca otomatik bağlanır ve yerel `127.0.0.1:29771` köprüsü yalnızca Spotify kökenlerine izin verir.
- **`Alt + F` 3D Odak Modu & Tıklanabilir Sözler:**
  - **5 satırlık kayar ve tıklanınca o saniyeye saran sözler** (uzun dizeler `...` ile kesilmez, fare tekerleği ile kıtalara göz atılabilir; gizlilik için yalnızca Odak Modu açıkken yüklenir).
  - **Beğen (`♥`), Karıştır (`Shuffle`), Tekrarla (`Kapalı / Tümü / Tek`), Sessiz (`Mute`) ve Ses Çubuğu** (ses kutusu üzerinde fare tekerleği ile `±%5` kontrol).
  - Sol üstte açılıp kapatılabilir **Gece Saati (`HH:MM`)**, albüm + yıl bilgisi, 60/144/240Hz uyumlu atalet yumuşatmalı 3D kapak eğimi, kapağa çift tıkla `Track Intro` oynatma ve 36 bar aynalı spektrum.
- **Sinematik Şarkı Geçişi (`I`):** Şarkı değişiminde bulanık albüm arka planı, ışık süzmesi, harf harf yükselen başlık/sanatçı, kinetik arka plan tipografisi ve köşe etiketleri (`2.5s–7.0s` arası ayarlanabilir).
- **Tam Koyu Cam Arayüz & Sıfır Dış Bağımlılık:** Spotify'ın beyaz açılan tüm modal, uyarı, bildirim (snackbar), tooltip ve sağ tık menüleri koyu sisli cama uyarlanmıştır; harici CDN veya kütüphane gerektirmez.

### Kurulum

#### 1. Spicetify Marketplace (Önerilen)
1. Spotify'da **Marketplace → Themes** sekmesini aç.
2. **Sago UI** aratıp **Install** butonuna tıkla.
3. *(İsteğe bağlı — 0ms Spotify'a izole canlı ses senkronu için)* `Alt + S` → **Ses Köprüsü Kurulumu** (veya `Alt + F` sağ alttaki **`SYNC KURULUM`**) üzerinden işletim sistemine uygun tek satırlık komutu kopyalayıp çalıştır.

#### 2. Manuel Kurulum
```powershell
git clone https://github.com/q1w1z1/Sago-Thema.git "$(spicetify config-dir)/Themes/sago-theme"
spicetify config current_theme sago-theme color_scheme Dark inject_theme_js 1
spicetify apply
```

### Canlı Ses Senkronu Kurulumu (İsteğe Bağlı — %100 Yerel `127.0.0.1:29771`)
- **Windows 10/11 (PowerShell — Yönetici izni istemez, penceresiz, Spotify kapalıyken `%0.0 CPU`):**
  ```powershell
  irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync.ps1 | iex
  ```
  Kaldırmak için:
  ```powershell
  irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync.ps1 | iex
  ```
  *(Repoyu manuel indirdiysen **`enable-autostart.bat`** ve **`disable-autostart.bat`** dosyalarına çift tıklayabilirsin.)*
- **Linux (PipeWire / PulseAudio):**
  ```sh
  curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync-linux.sh | sh
  ```
  Kaldırmak için:
  ```sh
  curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync-linux.sh | sh
  ```
- **macOS 14.2+ (Sonoma / Sequoia — CoreAudio Process Tap, BlackHole gerektirmez, ses tuşları bozulmaz, Dock ikonu açmaz):**
  ```sh
  curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync-macos.sh | sh
  ```
  Kaldırmak için:
  ```sh
  curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync-macos.sh | sh
  ```
  *(Kurulum sırasında çıkan **Sistem Sesi Kaydı** iznine **İzin Ver** de; ses tepkisi gelmezse **Sistem Ayarları → Gizlilik ve Güvenlik → Ekran ve Sistem Sesi Kaydı → Yalnızca Sistem Sesi Kaydı** altından `SagoAudioSync`'i aç. Daha eski macOS `< 14.2` sürümlerinde `brew install blackhole-2ch` + Multi-Output Device + `Alt + F` içinde `Loopback` kullanabilirsin.)*

### Klavye Kısayolları

| Kısayol | Görev |
| :---: | :--- |
| `Alt + F` | 3D Odak Modunu aç / kapat (her yerden) |
| `Alt + S` | Minimal Ayarlar Panelini aç / kapat (her yerden) |
| `Space` | Oynat / Duraklat (Odak Modunda, çift tetikleme korumalı) |
| `←` / `→` | `-5 sn` / `+5 sn` sar (`Shift` ile `±15 sn`) |
| `↑` / `↓` | Sesi `%5` artır / azalt |
| `M` | Sesi kapat / aç (`Mute`) |
| `L` | Parçayı beğenilenlere ekle / çıkar (`♥`) |
| `S` | Karıştırmayı (`Shuffle`) aç / kapat |
| `R` | Tekrar modunu değiştir (`Kapalı → Tümü → Tek`) |
| `I` | Sinematik `Track Intro` geçişini anında oynat |
| `G` | `Gece Yağmuru` atmosferini aç / kapat |
| `Esc` | Açık pencereyi veya Odak Modunu kapat |

### Geri Bildirim, Eksikler & Özellik Önerileri

Eksik gördüğün bir şey, karşılaştığın bir hata veya eklenmesini istediğin herhangi bir özellik fikri varsa çekinmeden ulaşabilirsin — **tüm önerilere açığım!**

- **E-posta:** [zickrambles@gmail.com](mailto:zickrambles@gmail.com)
- **GitHub Issues:** [Issue aç](https://github.com/q1w1z1/Sago-Thema/issues)

---

## License
MIT © [q1w1z1](https://github.com/q1w1z1)
