Sago.Fullscreen = (() => {
    const BAR_COUNT = 36;
    const TOP_RAD = [2, 2, 0, 0];
    const BOT_RAD = [0, 0, 2, 2];
    const smoothBars = new Float32Array(BAR_COUNT).fill(0.04);
    const peakCaps = new Float32Array(BAR_COUNT).fill(0.05);

    let overlay, fsBg, fsCover, fsTitle, fsArtist, fsAlbum, canvas, ctx, progress, timeCur, timeTot, playIcon;
    let lyricsViewport, lyricsTrack, lyricsEmptyEl;
    let btnLike, btnShuffle, btnRepeat, repeatBadge, btnMute, volIcon, volSlider, volValEl;
    let btnBassToggle, btnRainToggle, btnIntroToggle, syncBadge, syncText, btnLoopback;
    let fsClockEl, fsShortcutsPill, fsToastEl;
    let lblBass, lblRain, lblIntro, btnClose, btnSettings, btnPrev, btnPlay, btnNext;

    let fsRafId = 0;
    let lastFsFrameTime = 0;
    let hideTimer = null;
    let toastTimer = null;
    let clockTimer = null;
    let statePollTimer = null;
    let coverClickTimer = null;
    let isSeeking = false;
    let isAdjustingVol = false;

    let lastTimeCur = "";
    let lastTimeTot = "";
    let lastPctStr = "";
    let lastLikedState = null;
    let lastShuffleState = null;
    let lastRepeatState = null;
    let lastVolPct = -1;
    let lastVolTier = "";
    let lastCoverTransform = "";
    let canvasW = 500;
    let canvasH = 70;
    let viewportH = 168;

    // Smooth inertia-damped 3D cover tilt
    let targetTiltX = 0;
    let targetTiltY = 0;
    let curTiltX = 0;
    let curTiltY = 0;

    // Lyrics DOM cache (rebuilt ONLY once per song, centered ONLY on discrete line changes!)
    let renderedLyricVersion = -1;
    let renderedActiveIdx = -2;
    let lyricNodes = [];
    let manualScrollOffset = 0;
    let manualScrollUntil = 0;
    let currentCenterOffset = 0;
    let lastNonZeroVolume = 0.7;

    const formatMs = ms => {
        const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
        return `${Math.floor(sec / 60)}:${sec % 60 < 10 ? "0" : ""}${sec % 60}`;
    };

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function escapeCssUrl(url) {
        return String(url || "").replace(/["\\\r\n]/g, "");
    }

    function showHudToast(text) {
        if (!fsToastEl) return;
        fsToastEl.textContent = text;
        fsToastEl.classList.add("visible");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            fsToastEl?.classList.remove("visible");
        }, 1350);
    }

    function updateClock() {
        if (!fsClockEl) return;
        const show = Sago.Settings.get("fsClock");
        fsClockEl.classList.toggle("hidden", !show);
        if (!show) return;
        const d = new Date();
        const hh = String(d.getHours()).padStart(2, "0");
        const mm = String(d.getMinutes()).padStart(2, "0");
        fsClockEl.textContent = `${hh}:${mm}`;
    }

    function resizeCanvas() {
        if (!canvas || !ctx) return;
        const perf = Sago.Settings.get("perfMode");
        const maxDpr = perf === "potato" ? 0.9 : (perf === "cinematic" ? 1.15 : 1.0);
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        canvasW = canvas.offsetWidth || 500;
        canvasH = canvas.offsetHeight || 70;
        canvas.width = Math.max(1, Math.floor(canvasW * dpr));
        canvas.height = Math.max(1, Math.floor(canvasH * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (lyricsViewport) {
            viewportH = lyricsViewport.clientHeight || 168;
            centerActiveLyric(true);
        }
    }

    function resetUiTimer() {
        if (!overlay) return;
        overlay.classList.remove("fs-hide-ui");
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
            let playing = false;
            try { playing = Boolean(Spicetify.Player?.isPlaying?.()); } catch (e) {}
            if (playing && !overlay.classList.contains("hidden") && !Sago.Settings.isModalOpen() && !Sago.Settings.isSyncModalOpen()) {
                overlay.classList.add("fs-hide-ui");
            }
        }, 3600);
    }

    function syncToggles() {
        if (btnBassToggle) btnBassToggle.setAttribute("aria-checked", String(Sago.Settings.get("bassTheme")));
        if (btnRainToggle) btnRainToggle.setAttribute("aria-checked", String(Sago.Settings.get("nightRain")));
        if (btnIntroToggle) btnIntroToggle.setAttribute("aria-checked", String(Sago.Settings.get("trackIntro")));
        updateClock();
    }

    function syncLocalizedLabels() {
        const t = Sago.Settings.t;
        if (btnClose) btnClose.title = t("fsClose");
        if (btnSettings) btnSettings.title = t("fsSettings");
        if (btnPrev) btnPrev.title = t("fsPrev");
        if (btnPlay) btnPlay.title = t("fsPlayPause");
        if (btnNext) btnNext.title = t("fsNext");
        if (btnShuffle) btnShuffle.title = t("fsShuffle");
        if (btnRepeat) btnRepeat.title = t("fsRepeat");
        if (btnLike) btnLike.title = t("fsLike");
        if (btnMute) btnMute.title = t("fsMute");
        if (fsShortcutsPill) fsShortcutsPill.title = t("fsShortcutsTitle");
        if (lblBass) lblBass.textContent = t("fsBassShort");
        if (lblRain) lblRain.textContent = t("fsRainShort");
        if (lblIntro) lblIntro.textContent = t("fsIntroShort");
        syncStatusUi();
        if (lyricsEmptyEl && lyricNodes.length === 0) {
            const snap = Sago.Lyrics?.getSnapshot?.();
            lyricsEmptyEl.textContent = snap?.status === "loading" ? t("lyricsLoading") : t("noLyrics");
        }
    }

    function syncStatusUi(status) {
        if (!syncBadge || !syncText) return;
        const info = status || Sago.Visualizer?.getSyncStatus?.() || { synced: false, mode: "standby", label: Sago.Settings.t("syncStandby") };
        syncBadge.classList.toggle("synced", Boolean(info.synced));
        syncText.textContent = info.label;
        if (btnLoopback) {
            btnLoopback.classList.toggle("active", info.mode === "loopback");
            btnLoopback.textContent = info.mode === "loopback" ? Sago.Settings.t("loopbackStop") : Sago.Settings.t("loopbackStart");
        }
    }

    // =========================================================================
    // MEDIA EXTRA STATES: HEART, SHUFFLE, REPEAT, VOLUME (Zero-Churn SVG Cache)
    // =========================================================================
    function isTrackLiked() {
        try {
            if (typeof Spicetify.Player.getHeart === "function") {
                return Boolean(Spicetify.Player.getHeart());
            }
            const meta = Spicetify.Player.data?.item?.metadata;
            return meta?.["collection.in_collection"] === "true";
        } catch (e) {
            return false;
        }
    }

    function syncMediaButtons() {
        if (!overlay || overlay.classList.contains("hidden")) return;
        try {
            const liked = isTrackLiked();
            if (btnLike && liked !== lastLikedState) {
                lastLikedState = liked;
                btnLike.classList.toggle("active", liked);
                btnLike.innerHTML = liked
                    ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`
                    : `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z"/></svg>`;
            }

            const shuf = Boolean(Spicetify.Player.getShuffle?.() ?? Spicetify.Player.data?.shuffle);
            if (btnShuffle && shuf !== lastShuffleState) {
                lastShuffleState = shuf;
                btnShuffle.classList.toggle("active", shuf);
            }

            const rep = Number(Spicetify.Player.getRepeat?.() ?? Spicetify.Player.data?.repeat ?? 0);
            if (rep !== lastRepeatState) {
                lastRepeatState = rep;
                if (btnRepeat) btnRepeat.classList.toggle("active", rep > 0);
                if (repeatBadge) repeatBadge.classList.toggle("visible", rep === 2);
            }

            if (!isAdjustingVol && volSlider && volValEl && volIcon) {
                const rawVol = typeof Spicetify.Player.getVolume === "function" ? Spicetify.Player.getVolume() : 1;
                const muted = Boolean(Spicetify.Player.getMute?.()) || rawVol <= 0.001;
                const pct = muted ? 0 : clamp(Math.round(rawVol * 100), 0, 100);
                if (rawVol > 0.02) lastNonZeroVolume = rawVol;
                if (pct !== lastVolPct) {
                    lastVolPct = pct;
                    volSlider.value = pct;
                    volSlider.style.setProperty("--vol", `${pct}%`);
                    volValEl.textContent = `${pct}%`;
                }

                const tier = (muted || pct === 0) ? "mute" : (pct < 50 ? "low" : "high");
                if (tier !== lastVolTier) {
                    lastVolTier = tier;
                    if (tier === "mute") {
                        volIcon.innerHTML = `<path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>`;
                    } else if (tier === "low") {
                        volIcon.innerHTML = `<path d="M7 9v6h4l5 5V4l-5 5H7zm11.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>`;
                    } else {
                        volIcon.innerHTML = `<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>`;
                    }
                }
            }
        } catch (e) {}
    }

    function toggleHeartAction() {
        try {
            if (typeof Spicetify.Player.toggleHeart === "function") {
                Spicetify.Player.toggleHeart();
                setTimeout(syncMediaButtons, 120);
                showHudToast("♥");
            }
        } catch (e) {}
    }

    function toggleShuffleAction() {
        try {
            if (typeof Spicetify.Player.toggleShuffle === "function") {
                Spicetify.Player.toggleShuffle();
            } else if (typeof Spicetify.Player.setShuffle === "function") {
                Spicetify.Player.setShuffle(!Spicetify.Player.getShuffle?.());
            }
            setTimeout(() => {
                syncMediaButtons();
                const on = Boolean(Spicetify.Player.getShuffle?.());
                const t = Sago.Settings.t;
                showHudToast(`${t("hudShuffle")}: ${on ? t("hudOn") : t("hudOff")}`);
            }, 90);
        } catch (e) {}
    }

    function cycleRepeatAction() {
        try {
            if (typeof Spicetify.Player.toggleRepeat === "function") {
                Spicetify.Player.toggleRepeat();
            } else if (typeof Spicetify.Player.setRepeat === "function") {
                const cur = Number(Spicetify.Player.getRepeat?.() || 0);
                Spicetify.Player.setRepeat((cur + 1) % 3);
            }
            setTimeout(() => {
                syncMediaButtons();
                const rep = Number(Spicetify.Player.getRepeat?.() || 0);
                const t = Sago.Settings.t;
                showHudToast(rep === 2 ? t("hudRepeatOne") : (rep === 1 ? t("hudRepeatAll") : t("hudRepeatOff")));
            }, 90);
        } catch (e) {}
    }

    function setVolumeSafe(nextVol, announce = false) {
        try {
            const v = clamp(nextVol, 0, 1);
            if (v > 0.02) lastNonZeroVolume = v;
            if (v > 0 && Spicetify.Player.getMute?.()) {
                Spicetify.Player.setMute?.(false);
            }
            Spicetify.Player.setVolume?.(v);
            syncMediaButtons();
            if (announce) showHudToast(`${Sago.Settings.t("hudVol")} ${Math.round(v * 100)}%`);
        } catch (e) {}
    }

    function toggleMuteAction() {
        try {
            if (typeof Spicetify.Player.toggleMute === "function") {
                Spicetify.Player.toggleMute();
            } else {
                const cur = Spicetify.Player.getVolume?.() ?? 1;
                if (cur > 0.01) {
                    lastNonZeroVolume = cur;
                    Spicetify.Player.setVolume?.(0);
                } else {
                    Spicetify.Player.setVolume?.(lastNonZeroVolume || 0.7);
                }
            }
            setTimeout(() => {
                syncMediaButtons();
                const muted = Boolean(Spicetify.Player.getMute?.()) || (Spicetify.Player.getVolume?.() ?? 1) <= 0.005;
                const t = Sago.Settings.t;
                showHudToast(muted ? t("hudMuted") : `${t("hudVol")} ${Math.round((Spicetify.Player.getVolume?.() || 0) * 100)}%`);
            }, 60);
        } catch (e) {}
    }

    function seekRelativeMs(deltaMs) {
        try {
            const dur = Spicetify.Player.getDuration?.() || 0;
            if (dur <= 0) return;
            const cur = Spicetify.Player.getProgress?.() || 0;
            const target = clamp(cur + deltaMs, 0, dur - 250);
            Spicetify.Player.seek?.(clamp(target / dur, 0, 0.999));
            showHudToast(`${deltaMs > 0 ? "+" : ""}${Math.round(deltaMs / 1000)}s  (${formatMs(target)})`);
        } catch (e) {}
    }

    // =========================================================================
    // 5-LINE SMOOTH-SCROLLING & CLICK-TO-SEEK LYRICS VIEWPORT
    // =========================================================================
    function buildLyricsDom(snap) {
        if (!lyricsTrack || !lyricsEmptyEl) return;
        renderedLyricVersion = snap.version;
        renderedActiveIdx = -2;
        lyricNodes = [];
        lyricsTrack.innerHTML = "";
        manualScrollOffset = 0;
        manualScrollUntil = 0;

        if (snap.status !== "ready" || !snap.lines.length) {
            lyricsEmptyEl.classList.remove("hidden");
            lyricsEmptyEl.textContent = snap.status === "loading" ? Sago.Settings.t("lyricsLoading") : Sago.Settings.t("noLyrics");
            lyricsTrack.style.transform = "translate3d(0, 0, 0)";
            return;
        }

        lyricsEmptyEl.classList.add("hidden");
        const frag = document.createDocumentFragment();
        const synced = snap.isSynced;
        const seekHint = Sago.Settings.t("clickToSeek");

        snap.lines.forEach((line, idx) => {
            const row = document.createElement("div");
            row.className = `sago-lyric-row${synced ? " is-synced" : ""}`;
            row.dataset.idx = String(idx);
            if (synced) {
                row.title = `${formatMs(line.time)} — ${seekHint}`;
                const badge = document.createElement("span");
                badge.className = "sago-lyric-time";
                badge.textContent = formatMs(line.time);
                row.appendChild(badge);
            }
            const txt = document.createElement("span");
            txt.className = "sago-lyric-text";
            txt.textContent = line.text;
            row.appendChild(txt);
            frag.appendChild(row);
            lyricNodes.push(row);
        });

        lyricsTrack.appendChild(frag);
        updateActiveLyricClasses(snap.activeIndex, true);
    }

    function centerActiveLyric(immediate = false) {
        if (!lyricsTrack || !lyricNodes.length) return;
        const idx = clamp(renderedActiveIdx, 0, lyricNodes.length - 1);
        const node = lyricNodes[idx];
        if (!node) return;

        const vh = viewportH || (lyricsViewport ? lyricsViewport.clientHeight : 168) || 168;
        const nodeCenter = node.offsetTop + node.offsetHeight * 0.5;
        currentCenterOffset = vh * 0.44 - nodeCenter;

        const isManual = performance.now() < manualScrollUntil;
        const finalY = isManual ? (currentCenterOffset + manualScrollOffset) : currentCenterOffset;

        if (immediate) {
            lyricsTrack.style.transition = "none";
            lyricsTrack.style.transform = `translate3d(0, ${Math.round(finalY)}px, 0)`;
            requestAnimationFrame(() => {
                if (lyricsTrack) lyricsTrack.style.transition = "";
            });
        } else {
            lyricsTrack.style.transform = `translate3d(0, ${Math.round(finalY)}px, 0)`;
        }
    }

    function updateActiveLyricClasses(activeIdx, immediate = false) {
        if (activeIdx === renderedActiveIdx && !immediate) return;
        renderedActiveIdx = activeIdx;

        for (let i = 0; i < lyricNodes.length; i++) {
            const d = i - activeIdx;
            const el = lyricNodes[i];
            el.classList.toggle("is-active", d === 0);
            el.classList.toggle("is-near", d === -1 || d === 1);
            el.classList.toggle("is-mid", d === -2 || d === 2);
            el.classList.toggle("is-past", d < 0);
        }

        if (!overlay?.classList.contains("hidden")) {
            centerActiveLyric(immediate);
        }
    }

    function onLyricsUpdated(snap) {
        if (!lyricsTrack) return;
        if (snap.version !== renderedLyricVersion) {
            buildLyricsDom(snap);
        } else {
            updateActiveLyricClasses(snap.activeIndex, false);
        }
    }

    function syncPlayIcon() {
        if (!playIcon) return;
        let playing = false;
        try { playing = Boolean(Spicetify.Player?.isPlaying?.()); } catch (e) {}
        playIcon.innerHTML = playing
            ? `<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>`
            : `<path d="M8 5v14l11-7z"/>`;
        if (playing) {
            resetUiTimer();
        } else if (overlay) {
            overlay.classList.remove("fs-hide-ui");
            clearTimeout(hideTimer);
        }
    }

    function syncTrack() {
        const item = Spicetify.Player?.data?.item;
        if (!item) return;
        const meta = item.metadata || {};
        fsTitle.textContent = item.name || meta.title || Sago.Settings.t("unknownTrack");
        fsArtist.textContent = item.artists?.map(a => a.name).join(", ") || meta.artist_name || Sago.Settings.t("unknownArtist");
        const albumName = item.album?.name || meta.album_title || "";
        const year = meta.year || (meta.release_date ? String(meta.release_date).slice(0, 4) : "");
        if (fsAlbum) {
            fsAlbum.textContent = [albumName, year].filter(Boolean).join("  ·  ");
            fsAlbum.classList.toggle("hidden", !fsAlbum.textContent);
        }

        const cover = Sago.Engine.getCoverUrl();
        if (cover) {
            fsCover.src = cover;
            fsBg.style.backgroundImage = `url("${escapeCssUrl(cover)}")`;
        }
        syncPlayIcon();
        syncMediaButtons();
        syncStatusUi();
    }

    function isOpen() {
        return Boolean(overlay && !overlay.classList.contains("hidden"));
    }

    function startRenderLoop() {
        if (fsRafId) return;
        lastFsFrameTime = 0;
        fsRafId = requestAnimationFrame(renderLoop);
    }

    function stopRenderLoop() {
        if (fsRafId) {
            cancelAnimationFrame(fsRafId);
            fsRafId = 0;
        }
        lastFsFrameTime = 0;
    }

    function open() {
        if (!overlay) return;
        Sago.Intro?.cancel?.();
        syncTrack();
        syncToggles();
        syncLocalizedLabels();
        overlay.classList.remove("hidden");
        resizeCanvas();

        Sago.Lyrics?.setActive?.(true);
        const snap = Sago.Lyrics?.getSnapshot?.();
        if (snap) {
            if (snap.version !== renderedLyricVersion) buildLyricsDom(snap);
            else centerActiveLyric(true);
        }

        Sago.Visualizer?.nudgeBridgeReconnect?.(false);
        clearInterval(clockTimer);
        clockTimer = setInterval(updateClock, 15000);
        clearInterval(statePollTimer);
        statePollTimer = setInterval(syncMediaButtons, 650);

        requestAnimationFrame(() => Sago.Visualizer?.refreshCoverCache?.());
        startRenderLoop();
        resetUiTimer();
    }

    function close() {
        if (!overlay) return;
        overlay.classList.add("hidden");
        stopRenderLoop();
        Sago.Lyrics?.setActive?.(false);
        clearTimeout(hideTimer);
        clearTimeout(coverClickTimer);
        clearInterval(clockTimer);
        clearInterval(statePollTimer);
        clockTimer = null;
        statePollTimer = null;
        targetTiltX = 0;
        targetTiltY = 0;
    }

    // =========================================================================
    // 60/144/240Hz FRAME-RATE-INDEPENDENT & 3-CALL BATCHED RENDER LOOP
    // (Runs ONLY while Focus Mode is open — 0% background cost when closed!)
    // =========================================================================
    function addRoundedRectPath(context, x, y, w, h, radii) {
        if (typeof context.roundRect === "function") {
            context.roundRect(x, y, w, h, radii);
        } else {
            context.rect(x, y, w, h);
        }
    }

    function renderLoop(now) {
        if (!overlay || overlay.classList.contains("hidden")) {
            fsRafId = 0;
            return;
        }
        fsRafId = requestAnimationFrame(renderLoop);

        const rawDt = lastFsFrameTime ? (now - lastFsFrameTime) : 16.67;
        lastFsFrameTime = now;
        const dtMs = clamp(rawDt, 4, 42);
        const dtScale = dtMs / 16.6667;

        if (manualScrollOffset !== 0 && now > manualScrollUntil) {
            manualScrollOffset = 0;
            centerActiveLyric(false);
        }

        let posMs = 0, durMs = 1, playing = false;
        try {
            posMs = Spicetify.Player?.getProgress?.() || 0;
            durMs = Spicetify.Player?.getDuration?.() || 1;
            playing = Boolean(Spicetify.Player?.isPlaying?.());
        } catch (e) {}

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

        const tel = Sago.Visualizer?.getTelemetry?.() || {
            synced: false,
            intensityMult: 1,
            beat: 0,
            drop: 0,
            piano: 0,
            energy: 0,
            bands: null
        };

        // Frame-rate-independent inertia-damped 3D tilt + beat punch
        const tiltAlpha = 1 - Math.pow(1 - 0.14, dtScale);
        curTiltX += (targetTiltX - curTiltX) * tiltAlpha;
        curTiltY += (targetTiltY - curTiltY) * tiltAlpha;
        if (fsCover) {
            const mult = tel.intensityMult || 1;
            const bassScale = Sago.Settings.get("bassTheme")
                ? 1 + (tel.beat * 0.032 + tel.drop * 0.044 + (tel.piano || 0) * 0.012) * mult
                : 1;
            const tf = `perspective(1000px) rotateY(${curTiltY.toFixed(2)}deg) rotateX(${curTiltX.toFixed(2)}deg) scale(${bassScale.toFixed(4)})`;
            if (tf !== lastCoverTransform) {
                lastCoverTransform = tf;
                fsCover.style.transform = tf;
            }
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

        const riseAlpha = 1 - Math.pow(1 - 0.58, dtScale);
        const fallAlpha = 1 - Math.pow(1 - 0.22, dtScale);
        const capDrop = 0.014 * dtScale;

        for (let i = 0; i < BAR_COUNT; i++) {
            let target = 0.035;
            if (tel.synced && bandLen > 0 && (playing || tel.energy > 0.01)) {
                const distFromCenter = Math.abs(i - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
                const bPos = distFromCenter * (bandLen - 1);
                const b0 = Math.floor(bPos);
                const b1 = Math.min(bandLen - 1, b0 + 1);
                const frac = bPos - b0;
                const val = liveBands[b0] * (1 - frac) + liveBands[b1] * frac;
                const kickLift = (1 - distFromCenter) * (tel.beat * 0.28 + tel.drop * 0.34) * (tel.intensityMult || 1);
                target = Math.min(1, val * 0.92 + kickLift);
            }

            smoothBars[i] += (target - smoothBars[i]) * (target > smoothBars[i] ? riseAlpha : fallAlpha);
            if (smoothBars[i] > peakCaps[i]) peakCaps[i] = smoothBars[i];
            else peakCaps[i] = Math.max(smoothBars[i], peakCaps[i] - capDrop);
        }

        // Batched Pass 1: All 36 main spectrum bars in ONE fill()
        ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, ${(0.55 + tel.beat * 0.28).toFixed(3)})`;
        ctx.beginPath();
        for (let i = 0; i < BAR_COUNT; i++) {
            const barH = Math.max(2.5, smoothBars[i] * (centerY - 4) * 0.94);
            const x = i * (barW + gap);
            addRoundedRectPath(ctx, x, centerY - barH, barW, barH, TOP_RAD);
        }
        ctx.fill();

        // Batched Pass 2: All 36 reflections in ONE fill()
        ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, 0.18)`;
        ctx.beginPath();
        for (let i = 0; i < BAR_COUNT; i++) {
            const barH = Math.max(2.5, smoothBars[i] * (centerY - 4) * 0.94);
            const x = i * (barW + gap);
            addRoundedRectPath(ctx, x, centerY + 1, barW, barH * 0.44, BOT_RAD);
        }
        ctx.fill();

        // Batched Pass 3: Peak-hold caps (single fillStyle)
        if (tel.synced) {
            ctx.fillStyle = `rgba(${hr}, ${hg}, ${hb}, ${(0.62 + tel.drop * 0.35).toFixed(3)})`;
            for (let i = 0; i < BAR_COUNT; i++) {
                if (peakCaps[i] > 0.09) {
                    const capY = centerY - Math.max(3, peakCaps[i] * (centerY - 4) * 0.94) - 3;
                    ctx.fillRect(i * (barW + gap), capY, barW, 2);
                }
            }
        }
    }

    function handleKeydown(e) {
        if (!isOpen()) return false;
        if (e.ctrlKey || e.metaKey || e.altKey) return false;

        switch (e.code) {
            case "Space":
                e.preventDefault();
                e.stopPropagation();
                Spicetify.Player.togglePlay?.();
                return true;
            case "ArrowLeft":
                e.preventDefault();
                e.stopPropagation();
                seekRelativeMs(e.shiftKey ? -15000 : -5000);
                return true;
            case "ArrowRight":
                e.preventDefault();
                e.stopPropagation();
                seekRelativeMs(e.shiftKey ? 15000 : 5000);
                return true;
            case "ArrowUp":
                e.preventDefault();
                e.stopPropagation();
                setVolumeSafe((Spicetify.Player.getVolume?.() ?? 0.8) + 0.05, true);
                return true;
            case "ArrowDown":
                e.preventDefault();
                e.stopPropagation();
                setVolumeSafe((Spicetify.Player.getVolume?.() ?? 0.8) - 0.05, true);
                return true;
            case "KeyM":
                e.preventDefault();
                e.stopPropagation();
                toggleMuteAction();
                return true;
            case "KeyL":
                e.preventDefault();
                e.stopPropagation();
                toggleHeartAction();
                return true;
            case "KeyS":
                e.preventDefault();
                e.stopPropagation();
                toggleShuffleAction();
                return true;
            case "KeyR":
                e.preventDefault();
                e.stopPropagation();
                cycleRepeatAction();
                return true;
            case "KeyI":
                e.preventDefault();
                e.stopPropagation();
                Sago.Intro?.play?.(true);
                return true;
            case "KeyG": {
                e.preventDefault();
                e.stopPropagation();
                const on = Sago.Settings.toggle("nightRain");
                const t = Sago.Settings.t;
                showHudToast(`${t("fsRainShort")}: ${on ? t("hudOn") : t("hudOff")}`);
                return true;
            }
        }
        return false;
    }

    function init() {
        overlay = document.createElement("div");
        overlay.id = "sago-fs-overlay";
        overlay.className = "hidden";
        overlay.innerHTML = `
            <div id="sago-fs-bg"></div>
            <canvas id="sago-fs-bass"></canvas>

            <div id="sago-fs-top-left">
                <span id="sago-fs-clock">00:00</span>
                <span id="sago-fs-shortcuts-pill">?</span>
            </div>

            <div id="sago-fs-top-right">
                <button type="button" id="sago-fs-settings" class="sago-fs-top-btn">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
                </button>
                <button type="button" id="sago-fs-close" class="sago-fs-top-btn">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
                </button>
            </div>

            <div id="sago-fs-hud-toast"></div>

            <div class="sago-fs-container">
                <div class="sago-fs-cover-wrap"><img id="sago-fs-cover" src="" alt="Cover"></div>
                <div class="sago-fs-info">
                    <h1 id="sago-fs-title"></h1>
                    <div class="sago-fs-meta-line">
                        <p id="sago-fs-artist"></p>
                        <span id="sago-fs-album"></span>
                    </div>

                    <div id="sago-fs-lyrics-viewport">
                        <div id="sago-fs-lyrics-empty"></div>
                        <div id="sago-fs-lyrics-track"></div>
                    </div>

                    <div id="sago-fs-vis-wrap"><canvas id="sago-fs-visualizer"></canvas></div>

                    <div class="sago-fs-progress-wrap">
                        <div class="sago-fs-time-row"><span id="sago-fs-time-cur">0:00</span><span id="sago-fs-time-tot">0:00</span></div>
                        <input type="range" id="sago-fs-progress" min="0" max="100" step="0.1" value="0">
                    </div>

                    <div class="sago-fs-bottom-bar">
                        <div class="sago-fs-controls">
                            <button type="button" class="sago-fs-aux-btn" id="sago-fs-like"></button>
                            <button type="button" class="sago-fs-aux-btn" id="sago-fs-shuffle">
                                <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/></svg>
                            </button>
                            <button type="button" class="sago-fs-ctrl-btn" id="sago-fs-prev">
                                <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
                            </button>
                            <button type="button" class="sago-fs-play-btn" id="sago-fs-play">
                                <svg id="sago-fs-play-icon" width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                            </button>
                            <button type="button" class="sago-fs-ctrl-btn" id="sago-fs-next">
                                <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
                            </button>
                            <button type="button" class="sago-fs-aux-btn" id="sago-fs-repeat">
                                <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/></svg>
                                <span id="sago-fs-repeat-badge">1</span>
                            </button>
                        </div>

                        <div class="sago-fs-volume-wrap" id="sago-fs-volume-box">
                            <button type="button" class="sago-fs-aux-btn" id="sago-fs-mute">
                                <svg id="sago-fs-vol-icon" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"></svg>
                            </button>
                            <input type="range" id="sago-fs-volume" min="0" max="100" step="1" value="80">
                            <span id="sago-fs-vol-val">80%</span>
                        </div>
                    </div>
                </div>
            </div>

            <div id="sago-fs-toggles">
                <label class="sago-fs-toggle-row" for="sago-toggle-bass">
                    <span id="sago-lbl-bass"></span>
                    <button type="button" id="sago-toggle-bass" class="sago-fs-toggle-btn" role="switch" aria-checked="true"></button>
                </label>
                <label class="sago-fs-toggle-row" for="sago-toggle-rain">
                    <span id="sago-lbl-rain"></span>
                    <button type="button" id="sago-toggle-rain" class="sago-fs-toggle-btn" role="switch" aria-checked="true"></button>
                </label>
                <label class="sago-fs-toggle-row" for="sago-toggle-intro">
                    <span id="sago-lbl-intro"></span>
                    <button type="button" id="sago-toggle-intro" class="sago-fs-toggle-btn" role="switch" aria-checked="true"></button>
                </label>
                <div class="sago-fs-sync-divider"></div>
                <div class="sago-fs-sync-row">
                    <button type="button" id="sago-sync-badge"><span id="sago-sync-dot"></span><span id="sago-sync-text"></span></button>
                    <button type="button" id="sago-btn-loopback">Loopback</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        fsBg = overlay.querySelector("#sago-fs-bg");
        Sago.Visualizer?.attachFullscreenCanvas?.(overlay.querySelector("#sago-fs-bass"));
        fsCover = overlay.querySelector("#sago-fs-cover");
        fsTitle = overlay.querySelector("#sago-fs-title");
        fsArtist = overlay.querySelector("#sago-fs-artist");
        fsAlbum = overlay.querySelector("#sago-fs-album");
        lyricsViewport = overlay.querySelector("#sago-fs-lyrics-viewport");
        lyricsTrack = overlay.querySelector("#sago-fs-lyrics-track");
        lyricsEmptyEl = overlay.querySelector("#sago-fs-lyrics-empty");
        canvas = overlay.querySelector("#sago-fs-visualizer");
        ctx = canvas.getContext("2d");
        progress = overlay.querySelector("#sago-fs-progress");
        timeCur = overlay.querySelector("#sago-fs-time-cur");
        timeTot = overlay.querySelector("#sago-fs-time-tot");
        playIcon = overlay.querySelector("#sago-fs-play-icon");

        btnClose = overlay.querySelector("#sago-fs-close");
        btnSettings = overlay.querySelector("#sago-fs-settings");
        btnPrev = overlay.querySelector("#sago-fs-prev");
        btnPlay = overlay.querySelector("#sago-fs-play");
        btnNext = overlay.querySelector("#sago-fs-next");
        btnLike = overlay.querySelector("#sago-fs-like");
        btnShuffle = overlay.querySelector("#sago-fs-shuffle");
        btnRepeat = overlay.querySelector("#sago-fs-repeat");
        repeatBadge = overlay.querySelector("#sago-fs-repeat-badge");
        btnMute = overlay.querySelector("#sago-fs-mute");
        volIcon = overlay.querySelector("#sago-fs-vol-icon");
        volSlider = overlay.querySelector("#sago-fs-volume");
        volValEl = overlay.querySelector("#sago-fs-vol-val");

        btnBassToggle = overlay.querySelector("#sago-toggle-bass");
        btnRainToggle = overlay.querySelector("#sago-toggle-rain");
        btnIntroToggle = overlay.querySelector("#sago-toggle-intro");
        lblBass = overlay.querySelector("#sago-lbl-bass");
        lblRain = overlay.querySelector("#sago-lbl-rain");
        lblIntro = overlay.querySelector("#sago-lbl-intro");
        syncBadge = overlay.querySelector("#sago-sync-badge");
        syncText = overlay.querySelector("#sago-sync-text");
        btnLoopback = overlay.querySelector("#sago-btn-loopback");
        fsClockEl = overlay.querySelector("#sago-fs-clock");
        fsShortcutsPill = overlay.querySelector("#sago-fs-shortcuts-pill");
        fsToastEl = overlay.querySelector("#sago-fs-hud-toast");

        syncToggles();
        syncLocalizedLabels();

        Sago.Settings.onChange(name => {
            syncToggles();
            if (name === "language") syncLocalizedLabels();
            if (name === "perfMode" && isOpen()) resizeCanvas();
        });
        Sago.Visualizer?.onStatusChange?.(syncStatusUi);
        Sago.Lyrics?.onChange?.(onLyricsUpdated);

        lyricsTrack.addEventListener("click", e => {
            const row = e.target.closest(".sago-lyric-row.is-synced");
            if (!row) return;
            e.stopPropagation();
            const idx = Number(row.dataset.idx);
            if (Number.isFinite(idx)) {
                manualScrollOffset = 0;
                manualScrollUntil = 0;
                if (Sago.Lyrics.seekToLine(idx)) {
                    centerActiveLyric(false);
                }
            }
            resetUiTimer();
        });

        lyricsViewport.addEventListener("wheel", e => {
            if (!lyricNodes.length) return;
            e.preventDefault();
            e.stopPropagation();
            const maxSpan = Math.max(120, lyricsTrack.scrollHeight * 0.45);
            manualScrollOffset = clamp(manualScrollOffset - e.deltaY * 0.55, -maxSpan, maxSpan);
            manualScrollUntil = performance.now() + 4000;
            centerActiveLyric(false);
            resetUiTimer();
        }, { passive: false });

        // Debounced click -> play/pause so dblclick -> replay Track Intro never stutters audio!
        fsCover.addEventListener("click", e => {
            e.stopPropagation();
            resetUiTimer();
            clearTimeout(coverClickTimer);
            coverClickTimer = setTimeout(() => {
                coverClickTimer = null;
                Spicetify.Player.togglePlay?.();
            }, 220);
        });
        fsCover.addEventListener("dblclick", e => {
            e.stopPropagation();
            clearTimeout(coverClickTimer);
            coverClickTimer = null;
            Sago.Intro?.play?.(true);
        });

        btnBassToggle.onclick = e => {
            e.stopPropagation();
            Sago.Settings.toggle("bassTheme");
            resetUiTimer();
        };
        btnRainToggle.onclick = e => {
            e.stopPropagation();
            Sago.Settings.toggle("nightRain");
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
            Sago.Settings.openSyncModal();
            resetUiTimer();
        };
        btnSettings.onclick = e => {
            e.stopPropagation();
            Sago.Settings.openModal();
        };
        fsShortcutsPill.onclick = e => {
            e.stopPropagation();
            showHudToast(Sago.Settings.t("fsShortcutsTitle"));
            resetUiTimer();
        };

        btnClose.onclick = close;
        btnPrev.onclick = () => Spicetify.Player.back?.();
        btnNext.onclick = () => Spicetify.Player.next?.();
        btnPlay.onclick = () => Spicetify.Player.togglePlay?.();
        btnLike.onclick = e => { e.stopPropagation(); toggleHeartAction(); resetUiTimer(); };
        btnShuffle.onclick = e => { e.stopPropagation(); toggleShuffleAction(); resetUiTimer(); };
        btnRepeat.onclick = e => { e.stopPropagation(); cycleRepeatAction(); resetUiTimer(); };
        btnMute.onclick = e => { e.stopPropagation(); toggleMuteAction(); resetUiTimer(); };

        volSlider.oninput = e => {
            isAdjustingVol = true;
            const pct = Number(e.target.value);
            volSlider.style.setProperty("--vol", `${pct}%`);
            volValEl.textContent = `${pct}%`;
            setVolumeSafe(pct / 100, false);
        };
        volSlider.onchange = () => {
            isAdjustingVol = false;
            syncMediaButtons();
        };
        overlay.querySelector("#sago-fs-volume-box").addEventListener("wheel", e => {
            e.preventDefault();
            e.stopPropagation();
            const cur = Spicetify.Player.getVolume?.() ?? 1;
            const step = e.deltaY < 0 ? 0.05 : -0.05;
            setVolumeSafe(cur + step, true);
            resetUiTimer();
        }, { passive: false });

        progress.oninput = e => {
            isSeeking = true;
            progress.style.setProperty("--progress", `${e.target.value}%`);
            timeCur.textContent = formatMs((Number(e.target.value) / 100) * (Spicetify.Player.getDuration?.() || 0));
        };
        progress.onchange = e => {
            Spicetify.Player.seek?.(Number(e.target.value) / 100);
            isSeeking = false;
        };

        window.addEventListener("resize", () => {
            if (isOpen()) resizeCanvas();
        });
        overlay.addEventListener("mousemove", e => {
            if (!isOpen()) return;
            const normX = (e.clientX / Math.max(1, window.innerWidth)) - 0.5;
            const normY = (e.clientY / Math.max(1, window.innerHeight)) - 0.5;
            targetTiltY = clamp(-normX * 28, -16, 16);
            targetTiltX = clamp(-normY * 24, -14, 14);
            resetUiTimer();
        });
        overlay.addEventListener("mouseleave", () => {
            targetTiltX = 0;
            targetTiltY = 0;
        });
        overlay.addEventListener("click", resetUiTimer);

        Spicetify.Player.addEventListener("songchange", () => {
            if (isOpen()) syncTrack();
        });
        Spicetify.Player.addEventListener("onplaypause", syncPlayIcon);
    }

    return { init, open, close, isOpen, handleKeydown };
})();
