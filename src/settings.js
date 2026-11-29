Sago.Settings = (() => {
    const KEYS = {
        language: "sago_lang",
        perfMode: "sago_perf_mode",
        blurPx: "sago_blur_px",
        colorMode: "sago_color_mode",
        classicPreset: "sago_classic_preset",
        bassTheme: "sago_bass_theme",
        bassIntensity: "sago_bass_intensity",
        nightRain: "sago_night_rain",
        rainIntensity: "sago_rain_intensity",
        trackIntro: "sago_track_intro",
        introDuration: "sago_intro_duration",
        fsClock: "sago_fs_clock"
    };

    const detectedLang = /^tr\b/i.test(navigator.language || navigator.userLanguage || "") ? "tr" : "en";

    const DEFAULTS = {
        language: detectedLang,
        perfMode: "balanced",       // "potato" | "balanced" | "cinematic"
        blurPx: 14,                 // 0 .. 28
        colorMode: "adaptive",      // "adaptive" | "classic"
        classicPreset: "pesimist",  // "pesimist" | "fogslate" | "amberash" | "crimsonmist"
        bassTheme: true,
        bassIntensity: 100,         // 40 .. 150 (%)
        nightRain: true,
        rainIntensity: 65,          // 25 .. 100 (%)
        trackIntro: true,
        introDuration: 4.4,         // 2.5 .. 7.0 (sec)
        fsClock: true
    };

    const VALID_ENUMS = {
        language: ["tr", "en"],
        perfMode: ["potato", "balanced", "cinematic"],
        colorMode: ["adaptive", "classic"],
        classicPreset: ["pesimist", "fogslate", "amberash", "crimsonmist"]
    };

    const NUM_RANGES = {
        blurPx: [0, 28],
        bassIntensity: [40, 150],
        rainIntensity: [25, 100],
        introDuration: [2.5, 7.0]
    };

    const STRINGS = {
        tr: {
            topbarSettings: "Sago Ayarlar (Alt+S)",
            topbarFocus: "Sago Odak Modu (Alt+F)",
            settingsTitle: "Sago UI — Minimal Ayarlar",
            settingsSubtitle: "Karanlık, sisli ve müzikle nefes alan atmosfer kontrolü",
            secPerformance: "Performans & Cam Yüzey",
            perfLabel: "Performans Seviyesi",
            perfHint: "Parçacık bütçesini, çözünürlük çarpanını (DPR) ve arka plan efektlerini ayarlar",
            perfPotato: "Patates PC",
            perfBalanced: "Dengeli",
            perfCinematic: "Sinematik",
            blurLabel: "Cam Bulanıklığı (Blur)",
            blurOff: "Kapalı (0px)",
            secPalette: "Renk & Sis Paleti",
            colorModeLabel: "Renk Modu",
            colorAdaptive: "Albüm Kapağına Uyumlu",
            colorClassic: "Sabit Klasik Sago",
            presetPesimist: "Pesimist Gri-Siyah",
            presetFogslate: "Gece Sisi (Arduvaz)",
            presetAmberash: "Soluk Kehribar & Kül",
            presetCrimsonmist: "Bordo Gölge",
            secAtmosphere: "Ses Tepkisi & Atmosfer",
            bassThemeLabel: "Bass Patlama Motoru",
            bassThemeHint: "Şok dalgası halkaları, kor kıvılcımlar ve 3D kapak darbesi",
            bassIntensityLabel: "Patlama & Vuruş Şiddeti",
            nightRainLabel: "Gece Yağmuru Atmosferi",
            nightRainHint: "Karanlık yağmur çizgileri ve bass ile hafifçe titreşen sokak sisi",
            rainIntensityLabel: "Yağmur Yoğunluğu",
            secIntroFocus: "Şarkı Geçişi & Odak Modu",
            trackIntroLabel: "Sinematik Şarkı Geçişi (Track Intro)",
            trackIntroHint: "Şarkı değişiminde kinetik tipografi ve kapak sahnesi",
            introDurLabel: "Track Intro Süresi",
            fsClockLabel: "Odak Modu Gece Saati",
            fsClockHint: "Alt+F sol üst köşede soluk gece saati gösterimi",
            btnPreviewIntro: "Intro Önizle",
            btnSyncSetup: "Ses Köprüsü Kurulumu",
            btnResetDefaults: "Varsayılanlar",
            notifReset: "Sago UI ayarları varsayılana döndürüldü.",
            syncStandby: "SYNC KURULUM",
            loopbackStart: "Loopback",
            loopbackStop: "Durdur",
            loopbackStopped: "Canlı ses girişi kapatıldı.",
            loopbackUnsupported: "Ses girişi bu istemcide desteklenmiyor.",
            loopbackConnected: "Canlı ses bağlı: ",
            loopbackFailed: "Loopback aygıtı açılamadı. Ses Köprüsü Kurulumu'nu kullanın.",
            unknownTrack: "Bilinmeyen parça",
            unknownArtist: "Bilinmeyen sanatçı",
            noLyrics: "♪  Enstrümantal / Söz bulunamadı",
            lyricsLoading: "Sözler aranıyor…",
            clickToSeek: "Bu satıra sarmak için tıkla",
            fsClose: "Kapat (Esc)",
            fsSettings: "Ayarlar (Alt+S)",
            fsPrev: "Önceki",
            fsPlayPause: "Oynat / Duraklat (Space)",
            fsNext: "Sonraki",
            fsShuffle: "Karıştır (S)",
            fsRepeat: "Tekrarla (R)",
            fsLike: "Beğenilenlere Ekle / Çıkar (L)",
            fsMute: "Sesi Kapat / Aç (M)",
            fsBassShort: "Bass Motoru",
            fsRainShort: "Gece Yağmuru",
            fsIntroShort: "Şarkı Girişi",
            fsShortcutsTitle: "Kısayollar: Space Oynat/Duraklat · ←/→ ±5sn · ↑/↓ Ses · M Sessiz · L Beğen · S Karıştır · R Tekrar · I Intro · G Yağmur",
            hudOn: "AÇIK",
            hudOff: "KAPALI",
            hudShuffle: "Karıştır",
            hudRepeatOff: "Tekrar: KAPALI",
            hudRepeatAll: "Tekrar: TÜMÜ",
            hudRepeatOne: "Tekrar: TEK",
            hudMuted: "Sessiz",
            hudVol: "Ses",
            introKicker: "ŞİMDİ ÇALIYOR",
            introLiveStream: "CANLI AKIŞ",
            introDurPrefix: "SÜRE",
            introMicro1: "SAGO // OTURUM",
            introMicro3: "DERİNDEN DİNLE",
            introMicro4Fallback: "VAROLUŞ",
            introMicro5: "SESSİZLİĞİ KUCAKLA",
            introMicro6: "GECE SİSİ",
            introMicro7Fallback: "MELANKOLİ",
            introMicro8: "ŞİMDİ ÇALIYOR",
            introMicro9: "ODAK",
            introMicro10: "DİNGİNLİK",
            syncModalTitle: "Sago UI — İzole Canlı Ses Köprüsü Kurulumu",
            syncModalSubtitle: "%100 yerel (127.0.0.1:29771) · 0ms gecikme · Sadece Spotify sesini dinler",
            syncModalDesc: "Spotify yeni masaüstü sürümlerinde bulut audio-analysis servisini kapattı. Sadece Spotify sesine kilitlenen gerçek zamanlı patlamalar için işletim sistemine uygun kurulumu kullanabilirsin:",
            syncTabWin: "Windows 10/11 (WASAPI)",
            syncTabLinux: "Linux (PipeWire / Pulse)",
            syncTabMac: "macOS (BlackHole)",
            syncInstallLabel: "Tek Satırlık Sessiz Kurulum & Otomatik Başlatma:",
            syncUninstallLabel: "İstediğin Zaman Kaldırma Komutu:",
            syncCopyInstall: "Kurulum Komutunu Kopyala",
            syncCopyUninstall: "Kaldırma Komutunu Kopyala",
            syncUseLoopback: "Tarayıcı Loopback Bağla (Stereo Mix / Monitor)",
            syncNoteWin: "Yönetici (UAC) izni istemez, siyah pencere açmaz, Spotify kapalıyken %0.0 CPU uyku modunda bekler.",
            syncNoteLinux: "Standart Python 3 + pactl/parec ile sadece Spotify sink-input akışını izole dinler (harici pip paketi gerekmez).",
            syncNoteMac: "macOS'ta BlackHole (2ch) sanal ses aygıtını kurup Multi-Output Device oluşturduktan sonra aşağıdaki 'Tarayıcı Loopback Bağla' butonuna tıklaman yeterlidir.",
            syncMacSteps: "# 1. Homebrew ile BlackHole kur:\nbrew install blackhole-2ch\n# 2. Audio MIDI Setup -> Multi-Output Device (Hoparlör + BlackHole 2ch)\n# 3. Aşağıdaki 'Tarayıcı Loopback Bağla' butonuna tıkla.",
            copiedNotif: "Komut panoya kopyalandı! Terminale yapıştırıp çalıştırabilirsin.",
            copyManualNotif: "Komutu kutudan seçip kopyalayabilirsin."
        },
        en: {
            topbarSettings: "Sago Settings (Alt+S)",
            topbarFocus: "Sago Focus Mode (Alt+F)",
            settingsTitle: "Sago UI — Minimal Settings",
            settingsSubtitle: "Dark, misty, music-breathing atmosphere controls",
            secPerformance: "Performance & Glass Surface",
            perfLabel: "Performance Profile",
            perfHint: "Adjusts particle budgets, canvas DPR scaling, and background effects",
            perfPotato: "Potato PC",
            perfBalanced: "Balanced",
            perfCinematic: "Cinematic",
            blurLabel: "Frosted Glass Blur",
            blurOff: "Off (0px)",
            secPalette: "Color & Mist Palette",
            colorModeLabel: "Color Mode",
            colorAdaptive: "Album Cover Adaptive",
            colorClassic: "Fixed Classic Sago",
            presetPesimist: "Pesimist Grey-Black",
            presetFogslate: "Night Fog (Cold Slate)",
            presetAmberash: "Muted Amber & Ash",
            presetCrimsonmist: "Crimson Shadow",
            secAtmosphere: "Audio Reactivity & Atmosphere",
            bassThemeLabel: "Bass Explosion Engine",
            bassThemeHint: "Shockwave rings, ember shards, and 3D cover beat recoil",
            bassIntensityLabel: "Explosion & Beat Intensity",
            nightRainLabel: "Night Rain Atmosphere",
            nightRainHint: "Nocturnal slanted rain streaks and street mist shivering on bass",
            rainIntensityLabel: "Rain Density",
            secIntroFocus: "Track Intro & Focus Mode",
            trackIntroLabel: "Cinematic Track Intro",
            trackIntroHint: "Kinetic typography & cover reveal on every song change",
            introDurLabel: "Track Intro Duration",
            fsClockLabel: "Focus Mode Midnight Clock",
            fsClockHint: "Subtle dimmed clock in the top-left corner of Alt+F",
            btnPreviewIntro: "Preview Intro",
            btnSyncSetup: "Audio Sync Setup",
            btnResetDefaults: "Reset Defaults",
            notifReset: "Sago UI settings restored to defaults.",
            syncStandby: "SYNC SETUP",
            loopbackStart: "Loopback",
            loopbackStop: "Stop",
            loopbackStopped: "Live audio loopback stopped.",
            loopbackUnsupported: "Audio input capture is not supported in this client.",
            loopbackConnected: "Live audio connected: ",
            loopbackFailed: "Could not open loopback input. Open Audio Sync Setup.",
            unknownTrack: "Unknown track",
            unknownArtist: "Unknown artist",
            noLyrics: "♪  Instrumental / No lyrics found",
            lyricsLoading: "Searching lyrics…",
            clickToSeek: "Click to seek to this line",
            fsClose: "Close (Esc)",
            fsSettings: "Settings (Alt+S)",
            fsPrev: "Previous",
            fsPlayPause: "Play / Pause (Space)",
            fsNext: "Next",
            fsShuffle: "Shuffle (S)",
            fsRepeat: "Repeat (R)",
            fsLike: "Save / Remove Liked Song (L)",
            fsMute: "Mute / Unmute (M)",
            fsBassShort: "Bass Theme",
            fsRainShort: "Night Rain",
            fsIntroShort: "Track Intro",
            fsShortcutsTitle: "Shortcuts: Space Play/Pause · ←/→ ±5s · ↑/↓ Volume · M Mute · L Like · S Shuffle · R Repeat · I Intro · G Rain",
            hudOn: "ON",
            hudOff: "OFF",
            hudShuffle: "Shuffle",
            hudRepeatOff: "Repeat: OFF",
            hudRepeatAll: "Repeat: ALL",
            hudRepeatOne: "Repeat: 1",
            hudMuted: "Muted",
            hudVol: "Vol",
            introKicker: "NOW PLAYING",
            introLiveStream: "LIVE STREAM",
            introDurPrefix: "DUR",
            introMicro1: "SAGO // SESSION",
            introMicro3: "LISTEN DEEPLY",
            introMicro4Fallback: "PRESENCE",
            introMicro5: "EMBRACE SILENCE",
            introMicro6: "NIGHT FOG",
            introMicro7Fallback: "MELANCHOLY",
            introMicro8: "NOW PLAYING",
            introMicro9: "FOCUS",
            introMicro10: "STILLNESS",
            syncModalTitle: "Sago UI — Isolated Live Audio Sync Setup",
            syncModalSubtitle: "100% local (127.0.0.1:29771) · 0ms latency · Captures Spotify only",
            syncModalDesc: "Spotify deprecated its cloud audio-analysis API on newer clients. Follow the setup for your OS to unlock real-time audio sync:",
            syncTabWin: "Windows 10/11 (WASAPI)",
            syncTabLinux: "Linux (PipeWire / Pulse)",
            syncTabMac: "macOS (BlackHole)",
            syncInstallLabel: "One-Line Silent Install & Auto-Start:",
            syncUninstallLabel: "Uninstall Anytime:",
            syncCopyInstall: "Copy Install Command",
            syncCopyUninstall: "Copy Uninstall Command",
            syncUseLoopback: "Use Browser Loopback (Stereo Mix / Monitor)",
            syncNoteWin: "No admin/UAC prompt, zero console window, sleeps at 0.0% CPU when Spotify is closed.",
            syncNoteLinux: "Isolates exclusively Spotify's sink-input via standard Python 3 + pactl/parec (zero pip packages needed).",
            syncNoteMac: "On macOS, install BlackHole (2ch), create a Multi-Output Device in Audio MIDI Setup, then click 'Use Browser Loopback' below.",
            syncMacSteps: "# 1. Install BlackHole via Homebrew:\nbrew install blackhole-2ch\n# 2. Audio MIDI Setup -> Multi-Output Device (Speakers + BlackHole 2ch)\n# 3. Click 'Use Browser Loopback' below.",
            copiedNotif: "Command copied! Paste and run it in your terminal.",
            copyManualNotif: "Select and copy the command from the box above."
        }
    };

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function readRaw(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    function writeRaw(key, val) {
        try { localStorage.setItem(key, String(val)); } catch (e) {}
    }

    function readBool(key, fallback) {
        const raw = readRaw(key);
        if (raw === null) return fallback;
        return raw === "1" || raw === "true";
    }

    function readEnum(key, valid, fallback) {
        const raw = readRaw(key);
        return valid.includes(raw) ? raw : fallback;
    }

    function readNum(key, range, fallback) {
        const raw = readRaw(key);
        if (raw === null || raw === "") return fallback;
        const n = Number(raw);
        return Number.isFinite(n) ? clamp(n, range[0], range[1]) : fallback;
    }

    function detectOsTab() {
        const plat = (navigator.platform || navigator.userAgent || "").toLowerCase();
        if (plat.includes("mac")) return "mac";
        if (plat.includes("linux")) return "linux";
        return "win";
    }

    const state = {
        language: readEnum(KEYS.language, VALID_ENUMS.language, DEFAULTS.language),
        perfMode: readEnum(KEYS.perfMode, VALID_ENUMS.perfMode, DEFAULTS.perfMode),
        blurPx: Math.round(readNum(KEYS.blurPx, NUM_RANGES.blurPx, DEFAULTS.blurPx)),
        colorMode: readEnum(KEYS.colorMode, VALID_ENUMS.colorMode, DEFAULTS.colorMode),
        classicPreset: readEnum(KEYS.classicPreset, VALID_ENUMS.classicPreset, DEFAULTS.classicPreset),
        bassTheme: readBool(KEYS.bassTheme, DEFAULTS.bassTheme),
        bassIntensity: Math.round(readNum(KEYS.bassIntensity, NUM_RANGES.bassIntensity, DEFAULTS.bassIntensity)),
        nightRain: readBool(KEYS.nightRain, DEFAULTS.nightRain),
        rainIntensity: Math.round(readNum(KEYS.rainIntensity, NUM_RANGES.rainIntensity, DEFAULTS.rainIntensity)),
        trackIntro: readBool(KEYS.trackIntro, DEFAULTS.trackIntro),
        introDuration: Number(readNum(KEYS.introDuration, NUM_RANGES.introDuration, DEFAULTS.introDuration).toFixed(1)),
        fsClock: readBool(KEYS.fsClock, DEFAULTS.fsClock)
    };

    const listeners = [];
    let settingsModalEl = null;
    let syncModalEl = null;
    let telemetryTimer = 0;
    let syncOsTab = detectOsTab();
    let prevFocusBeforeSettings = null;
    let prevFocusBeforeSync = null;

    function t(key) {
        const dict = STRINGS[state.language] || STRINGS.en;
        return dict[key] ?? STRINGS.en[key] ?? key;
    }

    function get(name) {
        return state[name];
    }

    function syncRangeFill(input) {
        if (!input) return;
        const min = Number(input.min) || 0;
        const max = Number(input.max) || 100;
        const val = Number(input.value);
        const pct = max > min ? clamp(((val - min) / (max - min)) * 100, 0, 100) : 0;
        input.style.setProperty("--rng-pct", `${pct.toFixed(1)}%`);
    }

    function syncOpenModalControl(name) {
        if (!settingsModalEl || settingsModalEl.classList.contains("hidden")) return;
        const panel = settingsModalEl.querySelector(".sago-modal-panel");
        if (!panel) return;

        if (name === "language") {
            renderSettingsContent();
            return;
        }
        if (name === "perfMode") {
            panel.querySelectorAll("[data-perf]").forEach(b => b.classList.toggle("active", b.dataset.perf === state.perfMode));
        } else if (name === "colorMode") {
            panel.querySelectorAll("[data-cmode]").forEach(b => b.classList.toggle("active", b.dataset.cmode === state.colorMode));
            panel.querySelector("#sago-preset-grid")?.classList.toggle("disabled", state.colorMode === "adaptive");
        } else if (name === "classicPreset") {
            panel.querySelectorAll("[data-preset]").forEach(b => b.classList.toggle("active", b.dataset.preset === state.classicPreset));
        } else if (typeof DEFAULTS[name] === "boolean") {
            const sw = panel.querySelector(`[data-switch="${name}"]`);
            if (sw) sw.setAttribute("aria-checked", String(state[name]));
        } else if (name === "blurPx") {
            const rng = panel.querySelector("#sago-rng-blur");
            const val = panel.querySelector("#sago-val-blur");
            if (rng) { rng.value = state.blurPx; syncRangeFill(rng); }
            if (val) val.textContent = state.blurPx === 0 ? t("blurOff") : `${state.blurPx}px`;
        } else if (name === "bassIntensity") {
            const rng = panel.querySelector("#sago-rng-bass");
            const val = panel.querySelector("#sago-val-bass");
            if (rng) { rng.value = state.bassIntensity; syncRangeFill(rng); }
            if (val) val.textContent = `${state.bassIntensity}%`;
        } else if (name === "rainIntensity") {
            const rng = panel.querySelector("#sago-rng-rain");
            const val = panel.querySelector("#sago-val-rain");
            if (rng) { rng.value = state.rainIntensity; syncRangeFill(rng); }
            if (val) val.textContent = `${state.rainIntensity}%`;
        } else if (name === "introDuration") {
            const rng = panel.querySelector("#sago-rng-intro");
            const val = panel.querySelector("#sago-val-intro");
            if (rng) { rng.value = state.introDuration; syncRangeFill(rng); }
            if (val) val.textContent = `${state.introDuration.toFixed(1)}s`;
        }
    }

    function set(name, value) {
        if (!(name in state)) return;
        let next = value;
        if (typeof DEFAULTS[name] === "boolean") {
            next = Boolean(value);
            if (state[name] === next) return;
            state[name] = next;
            writeRaw(KEYS[name], next ? "1" : "0");
        } else if (VALID_ENUMS[name]) {
            if (!VALID_ENUMS[name].includes(value)) return;
            if (state[name] === value) return;
            state[name] = value;
            writeRaw(KEYS[name], value);
        } else if (NUM_RANGES[name]) {
            const n = Number(value);
            if (!Number.isFinite(n)) return;
            const clamped = clamp(n, NUM_RANGES[name][0], NUM_RANGES[name][1]);
            next = name === "introDuration" ? Number(clamped.toFixed(1)) : Math.round(clamped);
            if (state[name] === next) return;
            state[name] = next;
            writeRaw(KEYS[name], next);
        }

        listeners.forEach(fn => {
            try { fn(name, state[name]); } catch (e) {}
        });

        syncOpenModalControl(name);
        if (name === "language" && syncModalEl && !syncModalEl.classList.contains("hidden")) {
            renderSyncContent();
        }
    }

    function toggle(name) {
        if (typeof DEFAULTS[name] !== "boolean") return state[name];
        set(name, !state[name]);
        return state[name];
    }

    function resetDefaults() {
        Object.keys(DEFAULTS).forEach(k => {
            if (k !== "language") set(k, DEFAULTS[k]);
        });
        if (settingsModalEl && !settingsModalEl.classList.contains("hidden")) {
            renderSettingsContent();
        }
        Spicetify.showNotification?.(t("notifReset"));
    }

    function onChange(fn) {
        if (typeof fn === "function") listeners.push(fn);
    }

    // Focus trap helper for accessible keyboard navigation inside open modals
    function trapModalFocus(container, e) {
        if (e.key !== "Tab") return;
        const focusables = Array.from(container.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )).filter(el => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
            if (document.activeElement === first || !container.contains(document.activeElement)) {
                e.preventDefault();
                last.focus();
            }
        } else if (document.activeElement === last || !container.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
        }
    }

    // =========================================================================
    // SELF-CONTAINED SAGO FROSTED GLASS MODALS (Works over Main UI & Alt+F!)
    // =========================================================================
    function updateTelemetryLine() {
        if (!settingsModalEl || settingsModalEl.classList.contains("hidden")) return;
        const el = settingsModalEl.querySelector("#sago-settings-telemetry");
        if (!el) return;
        const stats = Sago.Visualizer?.getDebugStats?.();
        const status = Sago.Visualizer?.getSyncStatus?.();
        if (!stats || !status) {
            el.textContent = "Sago UI";
            return;
        }
        const dbStr = Number.isFinite(stats.db) && stats.db > -99 ? `${stats.db.toFixed(1)} dB` : "— dB";
        el.textContent = `${status.label}  ·  ${stats.fps} FPS (${stats.frameMs}ms)  ·  ${dbStr}`;
    }

    function renderSettingsContent() {
        if (!settingsModalEl) return;
        const panel = settingsModalEl.querySelector(".sago-modal-panel");
        if (!panel) return;

        const blurValText = state.blurPx === 0 ? t("blurOff") : `${state.blurPx}px`;
        const presets = [
            { id: "pesimist", label: t("presetPesimist"), color: "#7d7d88" },
            { id: "fogslate", label: t("presetFogslate"), color: "#708092" },
            { id: "amberash", label: t("presetAmberash"), color: "#8e7d6c" },
            { id: "crimsonmist", label: t("presetCrimsonmist"), color: "#8a686e" }
        ];

        panel.innerHTML = `
            <div class="sago-modal-header">
                <div class="sago-modal-title-wrap">
                    <h2 class="sago-modal-title" id="sago-settings-title">${t("settingsTitle")}</h2>
                    <p class="sago-modal-subtitle">${t("settingsSubtitle")}</p>
                </div>
                <div class="sago-modal-header-actions">
                    <div class="sago-lang-pill" role="group" aria-label="Language">
                        <button type="button" class="sago-lang-btn ${state.language === "tr" ? "active" : ""}" data-lang="tr">TR</button>
                        <button type="button" class="sago-lang-btn ${state.language === "en" ? "active" : ""}" data-lang="en">EN</button>
                    </div>
                    <button type="button" class="sago-modal-close" id="sago-settings-close" title="Esc" aria-label="${t("fsClose")}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
                    </button>
                </div>
            </div>

            <div class="sago-modal-body">
                <!-- 1. Performance & Glass Blur -->
                <div class="sago-settings-section">
                    <h3 class="sago-section-heading">${t("secPerformance")}</h3>
                    <div class="sago-setting-row col">
                        <div class="sago-setting-label-group">
                            <span class="sago-setting-label">${t("perfLabel")}</span>
                            <span class="sago-setting-hint">${t("perfHint")}</span>
                        </div>
                        <div class="sago-seg-group">
                            <button type="button" class="sago-seg-btn ${state.perfMode === "potato" ? "active" : ""}" data-perf="potato">${t("perfPotato")}</button>
                            <button type="button" class="sago-seg-btn ${state.perfMode === "balanced" ? "active" : ""}" data-perf="balanced">${t("perfBalanced")}</button>
                            <button type="button" class="sago-seg-btn ${state.perfMode === "cinematic" ? "active" : ""}" data-perf="cinematic">${t("perfCinematic")}</button>
                        </div>
                    </div>
                    <div class="sago-divider-thin"></div>
                    <div class="sago-setting-row col">
                        <div class="sago-setting-row">
                            <span class="sago-setting-label">${t("blurLabel")}</span>
                            <span class="sago-setting-val" id="sago-val-blur">${blurValText}</span>
                        </div>
                        <input type="range" class="sago-range" id="sago-rng-blur" min="0" max="28" step="1" value="${state.blurPx}">
                    </div>
                </div>

                <!-- 2. Color & Mist Palette -->
                <div class="sago-settings-section">
                    <h3 class="sago-section-heading">${t("secPalette")}</h3>
                    <div class="sago-setting-row col">
                        <span class="sago-setting-label">${t("colorModeLabel")}</span>
                        <div class="sago-seg-group">
                            <button type="button" class="sago-seg-btn ${state.colorMode === "adaptive" ? "active" : ""}" data-cmode="adaptive">${t("colorAdaptive")}</button>
                            <button type="button" class="sago-seg-btn ${state.colorMode === "classic" ? "active" : ""}" data-cmode="classic">${t("colorClassic")}</button>
                        </div>
                    </div>
                    <div class="sago-preset-grid ${state.colorMode === "adaptive" ? "disabled" : ""}" id="sago-preset-grid">
                        ${presets.map(p => `
                            <button type="button" class="sago-preset-btn ${state.classicPreset === p.id ? "active" : ""}" data-preset="${p.id}">
                                <span class="sago-preset-swatch" style="background:${p.color}"></span>
                                <span>${p.label}</span>
                            </button>
                        `).join("")}
                    </div>
                </div>

                <!-- 3. Audio Reactivity & Night Rain -->
                <div class="sago-settings-section">
                    <h3 class="sago-section-heading">${t("secAtmosphere")}</h3>
                    <div class="sago-setting-row sago-switch-row" data-row-switch="bassTheme">
                        <div class="sago-setting-label-group">
                            <span class="sago-setting-label">${t("bassThemeLabel")}</span>
                            <span class="sago-setting-hint">${t("bassThemeHint")}</span>
                        </div>
                        <button type="button" class="sago-switch" data-switch="bassTheme" role="switch" aria-checked="${state.bassTheme}"></button>
                    </div>
                    <div class="sago-setting-row col">
                        <div class="sago-setting-row">
                            <span class="sago-setting-label">${t("bassIntensityLabel")}</span>
                            <span class="sago-setting-val" id="sago-val-bass">${state.bassIntensity}%</span>
                        </div>
                        <input type="range" class="sago-range" id="sago-rng-bass" min="40" max="150" step="5" value="${state.bassIntensity}">
                    </div>
                    <div class="sago-divider-thin"></div>
                    <div class="sago-setting-row sago-switch-row" data-row-switch="nightRain">
                        <div class="sago-setting-label-group">
                            <span class="sago-setting-label">${t("nightRainLabel")}</span>
                            <span class="sago-setting-hint">${t("nightRainHint")}</span>
                        </div>
                        <button type="button" class="sago-switch" data-switch="nightRain" role="switch" aria-checked="${state.nightRain}"></button>
                    </div>
                    <div class="sago-setting-row col">
                        <div class="sago-setting-row">
                            <span class="sago-setting-label">${t("rainIntensityLabel")}</span>
                            <span class="sago-setting-val" id="sago-val-rain">${state.rainIntensity}%</span>
                        </div>
                        <input type="range" class="sago-range" id="sago-rng-rain" min="25" max="100" step="5" value="${state.rainIntensity}">
                    </div>
                </div>

                <!-- 4. Track Intro & Focus Mode -->
                <div class="sago-settings-section">
                    <h3 class="sago-section-heading">${t("secIntroFocus")}</h3>
                    <div class="sago-setting-row sago-switch-row" data-row-switch="trackIntro">
                        <div class="sago-setting-label-group">
                            <span class="sago-setting-label">${t("trackIntroLabel")}</span>
                            <span class="sago-setting-hint">${t("trackIntroHint")}</span>
                        </div>
                        <button type="button" class="sago-switch" data-switch="trackIntro" role="switch" aria-checked="${state.trackIntro}"></button>
                    </div>
                    <div class="sago-setting-row col">
                        <div class="sago-setting-row">
                            <span class="sago-setting-label">${t("introDurLabel")}</span>
                            <span class="sago-setting-val" id="sago-val-intro">${state.introDuration.toFixed(1)}s</span>
                        </div>
                        <input type="range" class="sago-range" id="sago-rng-intro" min="2.5" max="7.0" step="0.5" value="${state.introDuration}">
                    </div>
                    <div class="sago-divider-thin"></div>
                    <div class="sago-setting-row sago-switch-row" data-row-switch="fsClock">
                        <div class="sago-setting-label-group">
                            <span class="sago-setting-label">${t("fsClockLabel")}</span>
                            <span class="sago-setting-hint">${t("fsClockHint")}</span>
                        </div>
                        <button type="button" class="sago-switch" data-switch="fsClock" role="switch" aria-checked="${state.fsClock}"></button>
                    </div>
                </div>
            </div>

            <div class="sago-modal-footer">
                <span class="sago-telemetry-strip" id="sago-settings-telemetry"></span>
                <div class="sago-footer-btns">
                    <button type="button" class="sago-btn" id="sago-btn-reset">${t("btnResetDefaults")}</button>
                    <button type="button" class="sago-btn" id="sago-btn-preview-intro">${t("btnPreviewIntro")}</button>
                    <button type="button" class="sago-btn primary" id="sago-btn-open-sync">${t("btnSyncSetup")}</button>
                </div>
            </div>
        `;

        panel.querySelector("#sago-settings-close").onclick = closeModal;
        panel.querySelectorAll("[data-lang]").forEach(btn => {
            btn.onclick = () => set("language", btn.dataset.lang);
        });
        panel.querySelectorAll("[data-perf]").forEach(btn => {
            btn.onclick = () => set("perfMode", btn.dataset.perf);
        });
        panel.querySelectorAll("[data-cmode]").forEach(btn => {
            btn.onclick = () => set("colorMode", btn.dataset.cmode);
        });
        panel.querySelectorAll("[data-preset]").forEach(btn => {
            btn.onclick = () => set("classicPreset", btn.dataset.preset);
        });
        panel.querySelectorAll("[data-row-switch]").forEach(row => {
            row.onclick = e => {
                if (e.target.closest("[data-switch]")) return;
                toggle(row.dataset.rowSwitch);
            };
        });
        panel.querySelectorAll("[data-switch]").forEach(sw => {
            sw.onclick = e => {
                e.stopPropagation();
                toggle(sw.dataset.switch);
            };
        });

        const rngBlur = panel.querySelector("#sago-rng-blur");
        syncRangeFill(rngBlur);
        rngBlur.oninput = e => set("blurPx", Number(e.target.value));

        const rngBass = panel.querySelector("#sago-rng-bass");
        syncRangeFill(rngBass);
        rngBass.oninput = e => set("bassIntensity", Number(e.target.value));

        const rngRain = panel.querySelector("#sago-rng-rain");
        syncRangeFill(rngRain);
        rngRain.oninput = e => set("rainIntensity", Number(e.target.value));

        const rngIntro = panel.querySelector("#sago-rng-intro");
        syncRangeFill(rngIntro);
        rngIntro.oninput = e => set("introDuration", Number(e.target.value));

        panel.querySelector("#sago-btn-reset").onclick = resetDefaults;
        panel.querySelector("#sago-btn-preview-intro").onclick = () => {
            closeModal();
            Sago.Intro?.play?.(true);
        };
        panel.querySelector("#sago-btn-open-sync").onclick = () => {
            openSyncModal();
        };

        updateTelemetryLine();
    }

    function ensureSettingsDom() {
        if (settingsModalEl) return;
        settingsModalEl = document.createElement("div");
        settingsModalEl.id = "sago-settings-backdrop";
        settingsModalEl.className = "sago-modal-backdrop hidden";
        settingsModalEl.innerHTML = `<div class="sago-modal-panel" role="dialog" aria-modal="true" aria-labelledby="sago-settings-title"></div>`;
        settingsModalEl.addEventListener("click", e => {
            if (e.target === settingsModalEl) closeModal();
        });
        settingsModalEl.addEventListener("keydown", e => trapModalFocus(settingsModalEl, e));
        document.body.appendChild(settingsModalEl);
    }

    function openModal() {
        ensureSettingsDom();
        prevFocusBeforeSettings = document.activeElement;
        renderSettingsContent();
        settingsModalEl.classList.remove("hidden");
        settingsModalEl.querySelector("#sago-settings-close")?.focus?.();
        clearInterval(telemetryTimer);
        telemetryTimer = setInterval(updateTelemetryLine, 500);
    }

    function closeModal() {
        if (!settingsModalEl) return;
        settingsModalEl.classList.add("hidden");
        clearInterval(telemetryTimer);
        telemetryTimer = 0;
        if (prevFocusBeforeSettings && typeof prevFocusBeforeSettings.focus === "function" && prevFocusBeforeSettings.isConnected) {
            try { prevFocusBeforeSettings.focus(); } catch (e) {}
        }
        prevFocusBeforeSettings = null;
    }

    function toggleModal() {
        if (isModalOpen()) closeModal();
        else openModal();
    }

    function isModalOpen() {
        return Boolean(settingsModalEl && !settingsModalEl.classList.contains("hidden"));
    }

    // =========================================================================
    // LIVE AUDIO SYNC SETUP MODAL (Windows WASAPI + Linux PipeWire + macOS)
    // =========================================================================
    function renderSyncContent() {
        if (!syncModalEl) return;
        const panel = syncModalEl.querySelector(".sago-modal-panel");
        if (!panel) return;

        const isWin = syncOsTab === "win";
        const isLinux = syncOsTab === "linux";
        const isMac = syncOsTab === "mac";

        const installCmd = isWin
            ? "irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync.ps1 | iex"
            : isLinux
                ? "curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync-linux.sh | sh"
                : "brew install blackhole-2ch";
        const uninstallCmd = isWin
            ? "irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync.ps1 | iex"
            : isLinux
                ? "curl -fsSL https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/uninstall-audio-sync-linux.sh | sh"
                : "brew uninstall blackhole-2ch";

        const bodySection = isMac
            ? `
                <div class="sago-settings-section">
                    <span class="sago-setting-label">BlackHole + Loopback</span>
                    <pre class="sago-code-box">${t("syncMacSteps")}</pre>
                    <span class="sago-setting-hint">${t("syncNoteMac")}</span>
                </div>
            `
            : `
                <div class="sago-settings-section">
                    <span class="sago-setting-label">${t("syncInstallLabel")}</span>
                    <pre class="sago-code-box">${installCmd}</pre>
                    <span class="sago-setting-hint">${isWin ? t("syncNoteWin") : t("syncNoteLinux")}</span>
                    <div class="sago-divider-thin"></div>
                    <span class="sago-setting-label">${t("syncUninstallLabel")}</span>
                    <pre class="sago-code-box">${uninstallCmd}</pre>
                </div>
            `;

        panel.innerHTML = `
            <div class="sago-modal-header">
                <div class="sago-modal-title-wrap">
                    <h2 class="sago-modal-title" id="sago-sync-title">${t("syncModalTitle")}</h2>
                    <p class="sago-modal-subtitle">${t("syncModalSubtitle")}</p>
                </div>
                <button type="button" class="sago-modal-close" id="sago-sync-close" title="Esc" aria-label="${t("fsClose")}">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
                </button>
            </div>
            <div class="sago-modal-body">
                <p class="sago-sync-desc">${t("syncModalDesc")}</p>
                <div class="sago-os-tabs">
                    <button type="button" class="sago-seg-btn ${isWin ? "active" : ""}" data-ostab="win">${t("syncTabWin")}</button>
                    <button type="button" class="sago-seg-btn ${isLinux ? "active" : ""}" data-ostab="linux">${t("syncTabLinux")}</button>
                    <button type="button" class="sago-seg-btn ${isMac ? "active" : ""}" data-ostab="mac">${t("syncTabMac")}</button>
                </div>
                ${bodySection}
            </div>
            <div class="sago-modal-footer">
                <button type="button" class="sago-btn" id="sago-sync-loopback-btn">${t("syncUseLoopback")}</button>
                <div class="sago-footer-btns">
                    ${isMac ? "" : `<button type="button" class="sago-btn" id="sago-copy-uninstall">${t("syncCopyUninstall")}</button>`}
                    <button type="button" class="sago-btn primary" id="sago-copy-install">${t("syncCopyInstall")}</button>
                </div>
            </div>
        `;

        panel.querySelector("#sago-sync-close").onclick = closeSyncModal;
        panel.querySelectorAll("[data-ostab]").forEach(btn => {
            btn.onclick = () => {
                syncOsTab = btn.dataset.ostab;
                renderSyncContent();
            };
        });
        const copyText = async txt => {
            try {
                await navigator.clipboard.writeText(txt);
                Spicetify.showNotification?.(t("copiedNotif"));
            } catch (e) {
                Spicetify.showNotification?.(t("copyManualNotif"));
            }
        };
        panel.querySelector("#sago-copy-install").onclick = () => copyText(installCmd);
        const btnCopyUn = panel.querySelector("#sago-copy-uninstall");
        if (btnCopyUn) btnCopyUn.onclick = () => copyText(uninstallCmd);
        panel.querySelector("#sago-sync-loopback-btn").onclick = async () => {
            closeSyncModal();
            await Sago.Visualizer?.toggleLoopback?.();
        };
    }

    function openSyncModal() {
        if (!syncModalEl) {
            syncModalEl = document.createElement("div");
            syncModalEl.id = "sago-sync-backdrop";
            syncModalEl.className = "sago-modal-backdrop sago-sync-layer hidden";
            syncModalEl.innerHTML = `<div class="sago-modal-panel" role="dialog" aria-modal="true" aria-labelledby="sago-sync-title"></div>`;
            syncModalEl.addEventListener("click", e => {
                if (e.target === syncModalEl) closeSyncModal();
            });
            syncModalEl.addEventListener("keydown", e => trapModalFocus(syncModalEl, e));
            document.body.appendChild(syncModalEl);
        }
        prevFocusBeforeSync = document.activeElement;
        renderSyncContent();
        syncModalEl.classList.remove("hidden");
        syncModalEl.querySelector("#sago-sync-close")?.focus?.();
        Sago.Visualizer?.nudgeBridgeReconnect?.();
    }

    function closeSyncModal() {
        if (!syncModalEl) return;
        syncModalEl.classList.add("hidden");
        if (prevFocusBeforeSync && typeof prevFocusBeforeSync.focus === "function" && prevFocusBeforeSync.isConnected) {
            try { prevFocusBeforeSync.focus(); } catch (e) {}
        }
        prevFocusBeforeSync = null;
    }

    function isSyncModalOpen() {
        return Boolean(syncModalEl && !syncModalEl.classList.contains("hidden"));
    }

    function closeAnyModal() {
        if (isSyncModalOpen()) {
            closeSyncModal();
            return true;
        }
        if (isModalOpen()) {
            closeModal();
            return true;
        }
        return false;
    }

    return {
        get,
        set,
        toggle,
        resetDefaults,
        onChange,
        t,
        openModal,
        closeModal,
        toggleModal,
        isModalOpen,
        openSyncModal,
        closeSyncModal,
        isSyncModalOpen,
        closeAnyModal
    };
})();
