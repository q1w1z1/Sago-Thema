Sago.Fullscreen = (() => {
    const BAR_COUNT = 36;
    const smoothBars = new Float32Array(BAR_COUNT).fill(0.04);
    const peakCaps = new Float32Array(BAR_COUNT).fill(0.05);

    let overlay, fsBg, fsCover, fsTitle, fsArtist, fsLyric, fsLyricNext, canvas, ctx, progress, timeCur, timeTot, playIcon;
    let btnBassToggle, btnIntroToggle, syncBadge, syncText, btnLoopback;
    let hideTimer = null;
    let isSeeking = false;
    let lastLyricKey = "";
    let lastTimeCur = "";
    let lastTimeTot = "";
    let lastPctStr = "";
    let canvasW = 500;
    let canvasH = 76;
    let tiltX = 0;
    let tiltY = 0;

    const formatMs = ms => {
        const sec = Math.max(0, Math.floor(ms / 1000));
        return `${Math.floor(sec / 60)}:${sec % 60 < 10 ? "0" : ""}${sec % 60}`;
    };

    function resizeCanvas() {
        if (!canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
        canvasW = canvas.offsetWidth || 500;
        canvasH = canvas.offsetHeight || 76;
        canvas.width = Math.floor(canvasW * dpr);
        canvas.height = Math.floor(canvasH * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function resetUiTimer() {
        if (!overlay) return;
        overlay.classList.remove("fs-hide-ui");
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
            if (Spicetify.Player.isPlaying?.() && !overlay.classList.contains("hidden")) {
                overlay.classList.add("fs-hide-ui");
            }
        }, 3500);
    }

    function syncToggles() {
        if (btnBassToggle) btnBassToggle.setAttribute("aria-checked", String(Sago.Settings.get("bassTheme")));
        if (btnIntroToggle) btnIntroToggle.setAttribute("aria-checked", String(Sago.Settings.get("trackIntro")));
    }

    function syncStatusUi(status) {
        if (!syncBadge || !syncText) return;
        const info = status || Sago.Visualizer?.getSyncStatus?.() || { synced: false, mode: "standby", label: "SYNC SETUP" };
        syncBadge.classList.toggle("synced", Boolean(info.synced));
        syncText.textContent = info.label;
        if (btnLoopback) {
            btnLoopback.classList.toggle("active", info.mode === "loopback");
            btnLoopback.textContent = info.mode === "loopback" ? "Stop" : "Loopback";
        }
    }

    function openSyncSetupModal() {
        if (!Spicetify.PopupModal?.display) return;
        const cmd = "irm https://raw.githubusercontent.com/q1w1z1/Sago-Thema/main/install-audio-sync.ps1 | iex";
        const wrap = document.createElement("div");
        wrap.className = "sago-sync-modal";
        wrap.innerHTML = `
            <p class="sago-sync-modal-desc">
                Spotify deprecated its audio-analysis API on newer clients. For <strong>0ms real-time audio-synced explosions</strong> isolated exclusively to <code>Spotify.exe</code> (0.1% CPU, silent background, 100% local on <code>127.0.0.1</code>):
            </p>
            <div class="sago-sync-modal-step">1. Windows 10/11 (Recommended — 1-line silent installer)</div>
            <pre class="sago-sync-modal-code">${cmd}</pre>
            <div class="sago-sync-modal-actions">
                <button type="button" id="sago-copy-sync-cmd" class="sago-sync-modal-btn primary">Copy PowerShell Command</button>
                <button type="button" id="sago-modal-loopback" class="sago-sync-modal-btn">Use Browser Loopback (Linux / Stereo Mix)</button>
            </div>
            <p class="sago-sync-modal-note">
                Runs completely windowless in the background and sleeps at 0% CPU when Spotify is closed. Linux/PipeWire users can use the <strong>Loopback</strong> button directly with no extra setup.
            </p>
        `;

        wrap.querySelector("#sago-copy-sync-cmd").onclick = async () => {
            try {
                await navigator.clipboard.writeText(cmd);
                Spicetify.showNotification?.("PowerShell command copied! Paste it into PowerShell.");
            } catch (e) {
                Spicetify.showNotification?.("Copy manually from the box above.");
            }
        };
        wrap.querySelector("#sago-modal-loopback").onclick = async () => {
            Spicetify.PopupModal?.hide?.();
            await Sago.Visualizer?.toggleLoopback?.();
            syncStatusUi();
        };

        Spicetify.PopupModal.display({
            title: "Sago UI — Live Audio Sync Setup",
            content: wrap,
            isLarge: true
        });
    }

    function syncPlayIcon() {
        if (!playIcon) return;
        const playing = Spicetify.Player.isPlaying?.();
        playIcon.innerHTML = playing
            ? `<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>`
            : `<path d="M8 5v14l11-7z"/>`;
        if (playing) {
            resetUiTimer();
        } else {
            overlay.classList.remove("fs-hide-ui");
            clearTimeout(hideTimer);
        }
    }

    function syncTrack() {
        const item = Spicetify.Player.data?.item;
        if (!item) return;
        fsTitle.textContent = item.name || item.metadata?.title || "Unknown track";
        fsArtist.textContent = item.artists?.map(a => a.name).join(", ") || item.metadata?.artist_name || "Unknown artist";
        lastLyricKey = "";

        const cover = Sago.Engine.getCoverUrl();
        if (cover) {
            fsCover.src = cover;
            fsBg.style.backgroundImage = `url("${cover}")`;
        }
        syncPlayIcon();
        syncStatusUi();
    }

    function isOpen() {
        return Boolean(overlay && !overlay.classList.contains("hidden"));
    }

    function open() {
        if (!overlay) return;
        Sago.Intro?.cancel?.();
        syncTrack();
        syncToggles();
        syncStatusUi();
        overlay.classList.remove("hidden");
        resizeCanvas();
        requestAnimationFrame(() => Sago.Visualizer?.refreshCoverCache?.());
        resetUiTimer();
    }

    function close() {
        if (!overlay) return;
        overlay.classList.add("hidden");
        clearTimeout(hideTimer);
    }

    function renderLoop() {
        requestAnimationFrame(renderLoop);
        if (!overlay || overlay.classList.contains("hidden")) return;

        const posMs = Spicetify.Player.getProgress?.() || 0;
        const durMs = Spicetify.Player.getDuration?.() || 1;
        const playing = Spicetify.Player.isPlaying?.();

        if (!isSeeking) {
            const pct = Math.min(100, (posMs / durMs) * 100);
            const pctStr = pct.toFixed(1);
            if (pctStr !== lastPctStr) {
                lastPctStr = pctStr;
                progress.value = pct;
                progress.style.setProperty("--progress", `${pctStr}%`);
            }
            const curStr = formatMs(posMs);
            if (curStr !== lastTimeCur) {
                lastTimeCur = curStr;
                timeCur.textContent = curStr;
            }
            const totStr = formatMs(durMs);
            if (totStr !== lastTimeTot) {
                lastTimeTot = totStr;
                timeTot.textContent = totStr;
            }
        }

        const lyricState = Sago.Lyrics?.getActiveState?.() || { current: "", next: "" };
        const lyricKey = `${lyricState.current}||${lyricState.next}`;
        if (lyricKey !== lastLyricKey) {
            fsLyric.textContent = lyricState.current;
            fsLyricNext.textContent = lyricState.next;
            lastLyricKey = lyricKey;
        }

        const tel = Sago.Visualizer?.getTelemetry?.() || {
            synced: false,
            beat: 0,
            drop: 0,
            energy: 0,
            bands: null
        };

        // Beat-punched 3D album cover transform (100% GPU compositor, zero CSS repaint!)
        if (fsCover) {
            const bassScale = Sago.Settings.get("bassTheme")
                ? 1 + tel.beat * 0.032 + tel.drop * 0.044 + (tel.piano || 0) * 0.012
                : 1;
            fsCover.style.transform = `perspective(1000px) rotateY(${tiltY.toFixed(2)}deg) rotateX(${tiltX.toFixed(2)}deg) scale(${bassScale.toFixed(4)})`;
        }

        const w = canvasW;
        const h = canvasH;
        ctx.clearRect(0, 0, w, h);

        const palette = Sago.Engine.getPalette();
        const [ar, ag, ab] = palette.accent;
        const hr = Math.min(255, Math.round(ar + (248 - ar) * 0.65));
        const hg = Math.min(255, Math.round(ag + (248 - ag) * 0.65));
        const hb = Math.min(255, Math.round(ab + (252 - ab) * 0.65));

        const centerY = h * 0.56;
        const gap = 4;
        const barW = Math.max(2, (w - gap * (BAR_COUNT - 1)) / BAR_COUNT);
        const liveBands = tel.bands;
        const bandLen = liveBands ? liveBands.length : 0;

        for (let i = 0; i < BAR_COUNT; i++) {
            let target = 0.035;
            if (tel.synced && bandLen > 0 && (playing || tel.energy > 0.01)) {
                // Mirror spectrum symmetrically from center outward (low bass in center, highs at edges)
                const distFromCenter = Math.abs(i - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
                const bPos = distFromCenter * (bandLen - 1);
                const b0 = Math.floor(bPos);
                const b1 = Math.min(bandLen - 1, b0 + 1);
                const frac = bPos - b0;
                const val = liveBands[b0] * (1 - frac) + liveBands[b1] * frac;
                const kickLift = (1 - distFromCenter) * (tel.beat * 0.28 + tel.drop * 0.34);
                target = Math.min(1, val * 0.92 + kickLift);
            }

            smoothBars[i] = target > smoothBars[i]
                ? smoothBars[i] * 0.42 + target * 0.58
                : smoothBars[i] * 0.78 + target * 0.22;

            if (smoothBars[i] > peakCaps[i]) {
                peakCaps[i] = smoothBars[i];
            } else {
                peakCaps[i] = Math.max(smoothBars[i], peakCaps[i] - 0.014);
            }

            const barH = Math.max(2.5, smoothBars[i] * (centerY - 4) * 0.94);
            const capY = centerY - Math.max(3, peakCaps[i] * (centerY - 4) * 0.94) - 3;
            const x = i * (barW + gap);

            ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, ${(0.55 + tel.beat * 0.28).toFixed(3)})`;
            ctx.beginPath();
            ctx.roundRect(x, centerY - barH, barW, barH, [2, 2, 0, 0]);
            ctx.fill();

            if (tel.synced && peakCaps[i] > 0.09) {
                ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, ${(0.62 + tel.drop * 0.35).toFixed(3)})`;
                ctx.fillRect(x, capY, barW, 2);
            }

            ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, 0.18)`;
            ctx.beginPath();
            ctx.roundRect(x, centerY + 1, barW, barH * 0.44, [0, 0, 2, 2]);
            ctx.fill();
        }
    }

    function init() {
        overlay = document.createElement("div");
        overlay.id = "sago-fs-overlay";
        overlay.className = "hidden";
        overlay.innerHTML = `
            <div id="sago-fs-bg"></div>
            <canvas id="sago-fs-bass"></canvas>
            <button id="sago-fs-close" title="Close (Esc)">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
            </button>
            <div class="sago-fs-container">
                <div class="sago-fs-cover-wrap"><img id="sago-fs-cover" src="" alt="Cover"></div>
                <div class="sago-fs-info">
                    <h1 id="sago-fs-title">Track title</h1>
                    <p id="sago-fs-artist">Artist</p>
                    <div id="sago-fs-lyrics-box">
                        <p id="sago-fs-lyric"></p>
                        <p id="sago-fs-lyric-next"></p>
                    </div>
                    <div id="sago-fs-vis-wrap"><canvas id="sago-fs-visualizer"></canvas></div>
                    <div class="sago-fs-progress-wrap">
                        <div class="sago-fs-time-row"><span id="sago-fs-time-cur">0:00</span><span id="sago-fs-time-tot">0:00</span></div>
                        <input type="range" id="sago-fs-progress" min="0" max="100" step="0.1" value="0">
                    </div>
                    <div class="sago-fs-controls">
                        <button class="sago-fs-ctrl-btn" id="sago-fs-prev" title="Previous"><svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg></button>
                        <button class="sago-fs-play-btn" id="sago-fs-play" title="Play / Pause"><svg id="sago-fs-play-icon" width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></button>
                        <button class="sago-fs-ctrl-btn" id="sago-fs-next" title="Next"><svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg></button>
                    </div>
                </div>
            </div>
            <div id="sago-fs-toggles">
                <label class="sago-fs-toggle-row" for="sago-toggle-bass">
                    <span>Bass Theme</span>
                    <button type="button" id="sago-toggle-bass" class="sago-fs-toggle-btn" role="switch" aria-checked="true"></button>
                </label>
                <label class="sago-fs-toggle-row" for="sago-toggle-intro">
                    <span>Track Intro</span>
                    <button type="button" id="sago-toggle-intro" class="sago-fs-toggle-btn" role="switch" aria-checked="true"></button>
                </label>
                <div class="sago-fs-sync-divider"></div>
                <div class="sago-fs-sync-row">
                    <button type="button" id="sago-sync-badge" title="Click for Live Audio Sync setup"><span id="sago-sync-dot"></span><span id="sago-sync-text">SYNC SETUP</span></button>
                    <button type="button" id="sago-btn-loopback" title="Capture system loopback (Linux Monitor / Windows Stereo Mix)">Loopback</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        fsBg = overlay.querySelector("#sago-fs-bg");
        Sago.Visualizer?.attachFullscreenCanvas?.(overlay.querySelector("#sago-fs-bass"));
        fsCover = overlay.querySelector("#sago-fs-cover");
        fsTitle = overlay.querySelector("#sago-fs-title");
        fsArtist = overlay.querySelector("#sago-fs-artist");
        fsLyric = overlay.querySelector("#sago-fs-lyric");
        fsLyricNext = overlay.querySelector("#sago-fs-lyric-next");
        canvas = overlay.querySelector("#sago-fs-visualizer");
        ctx = canvas.getContext("2d");
        progress = overlay.querySelector("#sago-fs-progress");
        timeCur = overlay.querySelector("#sago-fs-time-cur");
        timeTot = overlay.querySelector("#sago-fs-time-tot");
        playIcon = overlay.querySelector("#sago-fs-play-icon");
        btnBassToggle = overlay.querySelector("#sago-toggle-bass");
        btnIntroToggle = overlay.querySelector("#sago-toggle-intro");
        syncBadge = overlay.querySelector("#sago-sync-badge");
        syncText = overlay.querySelector("#sago-sync-text");
        btnLoopback = overlay.querySelector("#sago-btn-loopback");

        syncToggles();
        syncStatusUi();
        Sago.Settings.onChange(syncToggles);
        Sago.Visualizer?.onStatusChange?.(syncStatusUi);

        btnBassToggle.onclick = e => {
            e.stopPropagation();
            Sago.Settings.toggle("bassTheme");
            resetUiTimer();
        };
        btnIntroToggle.onclick = e => {
            e.stopPropagation();
            Sago.Settings.toggle("trackIntro");
            resetUiTimer();
        };
        btnLoopback.onclick = async e => {
            e.stopPropagation();
            await Sago.Visualizer?.toggleLoopback?.();
            syncStatusUi();
            resetUiTimer();
        };
        syncBadge.onclick = e => {
            e.stopPropagation();
            close();
            openSyncSetupModal();
        };

        window.addEventListener("resize", resizeCanvas);
        overlay.addEventListener("mousemove", e => {
            if (overlay.classList.contains("hidden")) return;
            tiltY = (window.innerWidth / 2 - e.pageX) / 36;
            tiltX = (window.innerHeight / 2 - e.pageY) / 36;
            resetUiTimer();
        });
        overlay.addEventListener("mouseleave", () => {
            tiltX = 0;
            tiltY = 0;
        });
        overlay.addEventListener("click", resetUiTimer);

        overlay.querySelector("#sago-fs-close").onclick = close;
        overlay.querySelector("#sago-fs-prev").onclick = () => Spicetify.Player.back();
        overlay.querySelector("#sago-fs-next").onclick = () => Spicetify.Player.next();
        overlay.querySelector("#sago-fs-play").onclick = () => Spicetify.Player.togglePlay();

        progress.oninput = e => {
            isSeeking = true;
            progress.style.setProperty("--progress", `${e.target.value}%`);
            timeCur.textContent = formatMs((Number(e.target.value) / 100) * (Spicetify.Player.getDuration?.() || 0));
        };
        progress.onchange = e => {
            Spicetify.Player.seek(Number(e.target.value) / 100);
            isSeeking = false;
        };

        document.addEventListener("keydown", e => {
            if (e.key === "Escape" && !overlay.classList.contains("hidden")) close();
            if (e.altKey && e.code === "KeyF") {
                e.preventDefault();
                overlay.classList.contains("hidden") ? open() : close();
            }
        });

        Spicetify.Player.addEventListener("songchange", () => {
            if (!overlay.classList.contains("hidden")) syncTrack();
        });
        Spicetify.Player.addEventListener("onplaypause", syncPlayIcon);
        renderLoop();
    }

    return { init, open, close, isOpen };
})();
