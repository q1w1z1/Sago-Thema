# Sago UI — Spicetify Theme

> **English** | [Türkçe](#-türkçe)

A dark, misty, melancholic glassmorphism theme for **Spotify (Spicetify)** inspired by Sagopa Kajmer's nocturnal atmosphere — featuring an **album-cover adaptive color engine**, **real-time Spotify-isolated audio explosions**, a **cinematic track-change intro**, and an interactive **`Alt + F` 3D Focus Mode** with synced lyrics.

---

## Previews

### Main Theme
![Sago UI — Main Theme](assets/preview.png)

### 3D Fullscreen Focus Mode (`Alt + F`)
![Sago UI — 3D Focus Mode](assets/focus-mode.png)

---

## Features

### 1. Dynamic Album-Cover Adaptive Theme (`src/engine.js`)
- Automatically samples the currently playing track's album artwork (`16×16` weighted extraction) on every song change.
- Desaturates and darkens the extracted hue into a calm, moody fog palette — **no harsh neon colors**.
- Smoothly transitions the entire Spotify interface over **`1.8 seconds`**: misty animated backdrop gradients, card hover accents, progress bar, active pills, scrollbars, visualizer lighting, and intro highlights.

### 2. Frosted Glassmorphism & Full Dark UI Coverage (`styles/base.css`, `styles/fixes.css`)
- Translucent floating panels (`backdrop-filter: blur(14px)`) with thin glass borders and minimal accent scrollbars.
- Full dark frosted-glass restyling for Spotify's popups, modals, warning banners, toast notifications, tooltips, and context menus — **no blinding white screens or broken Encore light dialogs**.

### 3. Real-Time Audio-Synced Explosive Visualizer (`src/visualizer.js` + `audio-sync.ps1`)
- **Zero Fake Sine Waves — 100% Real Audio Sync:**
  - **Windows 10/11 (Recommended):** Built-in zero-dependency PowerShell + C# **WASAPI Process Loopback** bridge (`VAD\Process_Loopback`) isolates **exclusively `Spotify.exe` audio**. Games, YouTube, and Discord never interfere! Runs completely windowless in the background (`~0.1% CPU` while playing, `0.0% CPU` idle sleep when Spotify is closed).
  - **Linux (PipeWire / PulseAudio) & Stereo Mix:** Click **`Loopback`** in Focus Mode (`Alt + F`) to bind directly to your system monitor device (`Monitor of ...` / `Stereo Mix`) with zero extra scripts.
  - **Spotify Internal Analysis Fallback:** Automatically uses `Spicetify.getAudioData` whenever available.
- **Genre-Aware DSP (Rap, EDM, Rock & Classical/Piano):**
  - **Kicks / Sub-Bass:** Concentric shockwave rings, volumetric radial shatter rays, and motion-trail ember bursts.
  - **True Drops:** Double chromatic shockwaves + subtle camera impact recoil triggered only after genuine breakdowns/intros (no drop spam).
  - **Snares / Claps:** Crisp directional fracture glints.
  - **Classical / Piano / Acoustic:** Bounded AGC + dBFS silence gate prevents false triggers in quiet sections while rendering delicate crystalline ripples synced to piano notes.
- **Potato-PC Optimized:** Zero per-frame DOM/shadow repaints, pre-rendered offscreen glow sprites, cached layout metrics, and clean Alt+Tab recovery for locked 60 FPS even on low-end integrated GPUs.

### 4. Cinematic Track-Change Intro (`src/intro.js`, `styles/intro.css`)
- Whenever the song changes (both in Main UI and Focus Mode), panels smoothly recede while a cinematic transition plays:
  - Blurred album backdrop with subtle light flare sweep
  - Album cover reveal + letter-by-letter rising song title & artist
  - Rotating kinetic background typography
  - Decoded/scrambled micro-tags along the edges with animated underline sweeps
- Returns smoothly to Spotify after ~4.4s (can be toggled on/off anytime).

### 5. 3D Fullscreen Focus Mode (`Alt + F` — `src/fullscreen.js`, `src/lyrics.js`)
- Accessible via **`Alt + F`** or the topbar button; close with **`Esc`**.
- **Interactive 3D Cover Art:** Tilts smoothly with mouse movement and physically pulses on every beat.
- **Cover-Locked Epicenter:** Shockwaves, shatter rays, ember bursts, and a live circular frequency corona radiate directly from behind the floating album cover.
- **Multi-Source Synced Lyrics:** Displays current + upcoming line automatically via Spotify's internal APIs (`CosmosAsync`, `LyricsAPI`, `GraphQL`) with seamless **LRCLIB** fallback.
- **Live 36-Bar Mirrored Spectrum:** Real-time frequency bars with gravity peak-hold caps.
- **Smart Auto-Hiding HUD:** Controls and toggles fade out cleanly after `3.5s` of inactivity when playing.
- **Persistent Toggles & Built-In Setup:** `Bass Theme` and `Track Intro` states save in `localStorage`; clicking **`SYNC SETUP`** opens a dark modal with a 1-click copy button for the live audio sync command.

### 6. Zero External Theme Dependencies
- Pure native HTML5 Canvas, CSS, and vanilla JavaScript — no external CDN scripts, no third-party libraries, and crash-isolated modules.

---

## Installation

### Option 1: Spicetify Marketplace (Recommended)
1. Open **Marketplace** in Spotify → **Themes**.
2. Search for **Sago UI** and click **Install**.
3. *(Optional, for 0ms Spotify-isolated Live Audio Sync on Windows)* Run the 1-line PowerShell installer below (or click **`SYNC SETUP`** inside `Alt + F` Focus Mode).

### Option 2: Manual Installation
```powershell
git clone https://github.com/q1w1z1/Sago-Thema.git "$(spicetify config-dir)/Themes/sago-theme"
spicetify config current_theme sago-theme color_scheme Dark inject_theme_js 1
spicetify apply
```

---

## Live Audio Sync Setup (Windows 10/11 — Optional)

Because Spotify deprecated its cloud `audio-analysis` API on newer desktop clients, Sago UI ships with a **100% local & open-source** Windows WASAPI Process Loopback bridge (`127.0.0.1:29771` only — zero internet traffic, zero telemetry, no admin/UAC required).

### One-Line Silent Install (Windowless + Auto-Starts with Windows)
Open **PowerShell** and run:
```powershell
irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync.ps1 | iex
```
> If you cloned the repo manually, you can also double-click **`enable-autostart.bat`** (or **`start-audio-sync.bat`** for a visible debug terminal).

### Uninstall Live Audio Sync Anytime
```powershell
irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync.ps1 | iex
```
*(Or double-click **`disable-autostart.bat`** if cloned manually.)*

### Linux / macOS
- All visual theme features (adaptive palette, glassmorphism, track intro, 3D focus mode, synced lyrics) work out of the box on Linux & macOS.
- For live audio sync on **Linux (PipeWire / PulseAudio)**, press `Alt + F` and click **`Loopback`** in the bottom-right HUD — Sago UI automatically selects your system `Monitor` audio input.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :---: | :--- |
| `Alt + F` | Toggle 3D Fullscreen Focus Mode |
| `Esc` | Close Focus Mode |

---

## Development / Build

`user.css` and `theme.js` are build outputs generated from `styles/` and `src/`. After editing source files, rebuild with:
```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
spicetify apply
```

---

## Türkçe

Sagopa Kajmer'in karanlık, sisli ve melankolik atmosferinden ilham alan; **albüm kapağına göre dinamik renk değiştiren**, **gerçek zamanlı ve sadece Spotify'a izole patlamalı ses senkronlu**, **sinematik şarkı geçişli** ve senkronize sözlü **`Alt + F` 3D Odak Modlu** **Spicetify** teması.

### Önizleme

#### Ana Tema
![Sago UI — Ana Tema](assets/preview.png)

#### 3D Tam Ekran Odak Modu (`Alt + F`)
![Sago UI — 3D Odak Modu](assets/focus-mode.png)

---

### Tüm Özellikler

#### 1. Albüm Kapağına Göre Dinamik Renk Motoru (`src/engine.js`)
- Her şarkı değişiminde çalan parçanın albüm kapağından `16×16` ağırlıklı baskın renk çıkarır.
- Çıkan rengin doygunluğunu ve parlaklığını kısarak gözü yormayan karanlık, sisli bir renk paletine dönüştürür (**asla çiğ/neon renk basmaz**).
- **`1.8 saniyelik`** yumuşak geçişle tüm Spotify arayüzünü günceller: arka plan sis gradyanları, kart vurguları, ilerleme çubuğu, aktif butonlar, ince scrollbar'lar, patlama ışıkları ve geçiş efektleri albüm kapağıyla bütünleşir.

#### 2. Yarı Saydam Cam Paneller & Tam Koyu Arayüz (`styles/base.css`, `styles/fixes.css`)
- `backdrop-filter: blur(14px)` buzlu cam paneller, ince çerçeveler ve minimal kaydırma çubukları.
- Spotify'ın beyaz açılan bildirim (toast/snackbar), uyarı banner'ları, onay/dialog pencereleri, tooltip ve sağ tık menülerinin tamamı koyu sisli cam temasına uyarlanmıştır (**bembeyaz patlayan ekran yok**).

#### 3. Gerçek Zamanlı Patlamalı Ses Motoru (`src/visualizer.js` + `audio-sync.ps1`)
- **Sahte Dalga Yok — %100 Gerçek Ses Senkronu:**
  - **Windows 10/11 (Önerilen):** Sıfır ek kurulumlu PowerShell + C# **WASAPI Process Loopback** (`VAD\Process_Loopback`) köprüsü **sadece `Spotify.exe` sesini** izole olarak dinler — arkadaki oyun, YouTube veya Discord sesi karışmaz! Penceresiz arka planda ~`%0,1 CPU` ile çalışır, Spotify kapanınca `%0,0 CPU` uyku moduna geçer.
  - **Linux (PipeWire / PulseAudio) & Stereo Karışımı:** Ek script kurmadan `Alt + F` içindeki **`Loopback`** butonuna basarak sistem monitör girişine (`Monitor of ...` / `Stereo Karışımı`) bağlanabilir.
  - **Spotify Dahili Analiz Desteği:** Destekleyen istemcilerde `Spicetify.getAudioData` otomatik devreye girer.
- **Türe Duyarlı DSP (Rap, EDM, Rock & Klasik/Piyano):**
  - **Kick / Bass:** Keskin şok dalgası halkaları, radyal ışık hüzmeleri ve hareket izli kor/kıvılcım patlamaları.
  - **Gerçek Drop:** Sadece gerçek sessiz giriş / breakdown sonrası ani patlamalarda çift kromatik şok dalgası + hafif darbe sarsıntısı.
  - **Snare / Trampet:** Keskin yönlü ışık çatlakları.
  - **Klasik Müzik / Piyano:** Sınırlı AGC + dBFS sessizlik eşiği sayesinde sessiz yerlerde yanlış patlama yapmaz; piyano notalarında zarif, ince ışıklı dalgalar üretir.
- **Düşük Sistem (Patates PC) Dostu:** Sıfır DOM/gölge yeniden boyaması, önceden işlenmiş offscreen glow sprite, önbellekli yerleşim ve temiz Alt+Tab kurtarması ile entegre ekran kartlarında bile akıcı 60 FPS.

#### 4. Sinematik Şarkı Değişim Geçişi (`src/intro.js`, `styles/intro.css`)
- Şarkı değiştiğinde (hem ana ekranda hem odak modunda) paneller yumuşakça geriye çekilir; bulanık albüm arka planı, hafif ışık süzmesi, albüm kapağı, harf harf yükselen parça/sanatçı adı, dönen kinetik arka plan tipografisi ve çözülen köşe etiketleri akıp ~4.4 saniyede arayüze geri döner (istenirse kapatılabilir).

#### 5. 3D Tam Ekran Odak Modu (`Alt + F` — `src/fullscreen.js`, `src/lyrics.js`)
- **`Alt + F`** veya üst bar butonuyla açılır, **`Esc`** ile kapanır.
- Fareye göre 3D eğilen ve her bass vuruşunda fiziksel tepki veren albüm kapağı.
- Tüm patlama halkaları, kıvılcımlar ve canlı dairesel frekans korona halkası doğrudan **albüm kapağının tam arkasından** dışarı yayılır.
- **Çok Kaynaklı Senkronize Sözler:** Spotify dahili API'leri + otomatik **LRCLIB** yedek kaynağı ile aktif ve sıradaki söz satırını gösterir.
- **Canlı 36 Bar Spektrum:** Peak-cap'li aynalı frekans görselleştirici.
- **Otomatik Gizlenen Arayüz:** Fare 3.5 sn hareketsiz kalınca kontroller ve anahtarlar gizlenir; `Bass Theme` ve `Track Intro` ayarları `localStorage`'da saklanır. Sağ alttaki **`SYNC SETUP`** butonundan kurulum komutu tek tıkla kopyalanabilir.

#### 6. Sıfır Dış Bağımlılık
- Harici CDN, kütüphane veya dış font bağlantısı gerektirmez; tamamen native HTML5 Canvas, CSS ve vanilla JS ile çalışır.

---

### Kurulum

#### 1. Spicetify Marketplace (Önerilen)
1. Spotify'da **Marketplace → Themes** sekmesini aç.
2. **Sago UI** aratıp **Install** butonuna tıkla.
3. *(İsteğe bağlı — Windows'ta 0ms Spotify'a izole canlı ses senkronu için)* PowerShell'de aşağıdaki tek satırlık komutu çalıştır (veya `Alt + F` içindeki **`SYNC SETUP`** butonuna basıp kopyala).

#### 2. Manuel Kurulum
```powershell
git clone https://github.com/q1w1z1/Sago-Thema.git "$(spicetify config-dir)/Themes/sago-theme"
spicetify config current_theme sago-theme color_scheme Dark inject_theme_js 1
spicetify apply
```

### Canlı Ses Senkronu Kurulumu (Windows 10/11 — Tek Satır, Penceresiz)
Spotify yeni sürümlerde `audio-analysis` servisini kapattığı için, %100 gerçek ses senkronu sağlayan açık kaynaklı yerel köprüyü (**yönetici izni istemez, internete veri göndermez, sadece `127.0.0.1:29771`**) tek satırla kurabilirsin:
```powershell
irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync.ps1 | iex
```
İstediğin zaman kaldırmak için:
```powershell
irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync.ps1 | iex
```
*(Repoyu manuel indirdiysen doğrudan **`enable-autostart.bat`** ve **`disable-autostart.bat`** dosyalarına çift tıklayabilirsin.)*

**Linux (PipeWire / PulseAudio):** Tüm tema özellikleri doğrudan çalışır; canlı ses senkronu için `Alt + F` sağ alttaki **`Loopback`** butonuna tıklaman yeterlidir.

### Kısayollar
- `Alt + F` — 3D Odak Modunu aç / kapat
- `Esc` — Odak Modunu kapat

---

## License
MIT © [q1w1z1](https://github.com/q1w1z1)
