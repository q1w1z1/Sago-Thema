Sago.Visualizer = (() => {
    const BRIDGE_PORT = 29771;
    const BAND_COUNT = 16;
    const ANALYSIS_CACHE_LIMIT = 40;
    const SYNC_LOOKAHEAD_SEC = 0.030;
    const WS_FRESH_TIMEOUT_MS = 1800;
    const WS_STALE_RECONNECT_MS = 3800;
    const TRANSPORTS = ["ws-ip", "ws-host", "sse-ip", "fetch", "cosmos"];

    const PERF_PROFILES = {
        potato: {
            mainDpr: 0.65,
            fsDpr: 0.9,
            maxShockwaves: 4,
            maxSparks: 32,
            maxRays: 8,
            maxFractures: 6,
            ambientCount: 10,
            rainMax: 44,
            maxSplashes: 0,
            coronaSegments: 32,
            edgeGlow: false
        },
        balanced: {
            mainDpr: 0.80,
            fsDpr: 1.0,
            maxShockwaves: 6,
            maxSparks: 96,
            maxRays: 20,
            maxFractures: 12,
            ambientCount: 24,
            rainMax: 84,
            maxSplashes: 10,
            coronaSegments: 44,
            edgeGlow: true
        },
        cinematic: {
            mainDpr: 0.95,
            fsDpr: 1.15,
            maxShockwaves: 8,
            maxSparks: 150,
            maxRays: 28,
            maxFractures: 18,
            ambientCount: 36,
            rainMax: 128,
            maxSplashes: 16,
            coronaSegments: 56,
            edgeGlow: true
        }
    };

    let profile = PERF_PROFILES.balanced;

    const analysisCache = new Map();
    const bands = new Float32Array(BAND_COUNT);
    const smoothBands = new Float32Array(BAND_COUNT);
    const shockwaves = [];
    const sparks = [];
    const rays = [];
    const fractures = [];
    const ambient = [];
    const rainDrops = [];
    const rainSplashes = [];

    let mainCanvas = null;
    let mainCtx = null;
    let observedContainer = null;
    let resizeObserver = null;
    let fsCanvas = null;
    let fsCtx = null;
    let lastTarget = null;
    let mainW = 0, mainH = 0;
    let fsW = 0, fsH = 0;
    let lastAttachCheckAt = 0;

    // Cached fullscreen cover epicenter (ZERO per-frame getBoundingClientRect reflow!)
    let fsCoverCache = null;

    // Pre-rendered offscreen glow sprite (128x128 bilinear GPU-friendly, zero per-frame gradient allocs!)
    let glowSprite = null;
    let glowSpriteKey = "";

    // Cached derived palette colors + reusable frame/epicenter structs (zero per-frame GC churn!)
    let derivedColorKey = "";
    let cachedAccent = [125, 125, 136];
    let cachedBright = [176, 176, 184];
    let cachedHot = [224, 224, 232];
    const mainEpicenter = { x: 0, y: 0, baseR: 28 };
    const fsFallbackEpicenter = { x: 0, y: 0, baseR: 120 };
    const liveFrameObj = { sub: 0, bass: 0, mid: 0, high: 0, energy: 0, kick: 0, snare: 0, piano: 0, drop: 0, anticipation: 0, bands: null };
    let adaptiveThrottle = false;

    let bassEnabled = true;
    let rainEnabled = true;
    let bassIntensityMult = 1.0;
    let rainIntensityMult = 0.65;

    let rafId = 0;
    let lastFrameTime = 0;
    let isPageHidden = Boolean(document.hidden);
    let consecutiveErrors = 0;

    // --- Night Rain Physics State ---
    let rainShiver = 0;
    let rainGust = 0;

    // --- Live WASAPI / PipeWire Bridge State (WS -> SSE -> Fetch -> CosmosAsync) ---
    let ws = null;
    let sse = null;
    let httpPollTimer = 0;
    let httpPollInFlight = false;
    let bridgeMode = "";
    let bridgeRetryTimer = 0;
    let bridgeAttemptIdx = 0;
    let bridgeCycleFailures = 0;
    let wsConnected = false;
    let wsLastPacketAt = 0;
    let wsConnectedAt = 0;
    let wsLive = { sub: 0, bass: 0, mid: 0, high: 0, energy: 0, db: -60, kick: 0, snare: 0, piano: 0, drop: 0, bands: null };

    // --- Browser Loopback (Web Audio API) State ---
    let loopbackCtx = null;
    let loopbackAnalyser = null;
    let loopbackStream = null;
    let loopbackFreqData = null;
    let loopbackPrevSpec = null;
    let loopbackActive = false;
    let lbFluxMean = 0.04;
    let lbMidFluxMean = 0.04;
    let lbShortEnergy = 0;
    let lbLongEnergy = 0.06;
    let lbMinEnergy = 0.06;
    let lbLastKickAt = 0;
    let lbLastSnareAt = 0;
    let lbLastDropAt = 0;

    // --- Spotify Pre-Analyzed Timeline State ---
    let compiledTrack = null;
    let analysisToken = 0;
    let lastPosSec = -1;
    let nextImpactIdx = 0;

    // --- Unified Real-Time Reactive Telemetry ---
    let syncSource = "standby";
    const statusListeners = [];

    let subLevel = 0;
    let bassLevel = 0;
    let midLevel = 0;
    let highLevel = 0;
    let energyLevel = 0;
    let beatPulse = 0;
    let dropPulse = 0;
    let snarePulse = 0;
    let pianoPulse = 0;
    let chargeLevel = 0;
    let coreFlash = 0;
    let shakeX = 0;
    let shakeY = 0;
    let shakePower = 0;
    let introAttenuation = 1;
    let lastDropAt = 0;
    let lastKickVisualAt = 0;

    // Lightweight perf / debug telemetry
    let smoothFps = 60;
    let avgFrameMs = 16.6;
    let kickCount = 0;
    let pianoCount = 0;
    let dropCount = 0;

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function swapRemove(arr, idx) {
        const last = arr.length - 1;
        if (idx !== last) arr[idx] = arr[last];
        arr.pop();
    }

    function pushCapped(arr, item, maxLen) {
        if (maxLen <= 0) return;
        if (arr.length >= maxLen) {
            arr[Math.floor(Math.random() * arr.length)] = item;
        } else {
            arr.push(item);
        }
    }

    function safeIsPlaying() {
        try {
            return typeof Spicetify?.Player?.isPlaying === "function" ? Boolean(Spicetify.Player.isPlaying()) : false;
        } catch (e) {
            return false;
        }
    }

    function safeGetProgressSec() {
        try {
            const ms = typeof Spicetify?.Player?.getProgress === "function" ? Spicetify.Player.getProgress() : 0;
            return Number.isFinite(ms) ? Math.max(0, ms) / 1000 : 0;
        } catch (e) {
            return 0;
        }
    }

    function isAnyLayerEnabled() {
        return bassEnabled || rainEnabled;
    }

    function notifyStatusListeners() {
        const info = getSyncStatus();
        statusListeners.forEach(fn => {
            try { fn(info); } catch (e) {}
        });
    }

    function setSyncSource(next) {
        if (syncSource === next) return;
        syncSource = next;
        notifyStatusListeners();
    }

    function getSyncStatus() {
        if (syncSource === "wasapi") {
            const tag = bridgeMode ? `LIVE ${bridgeMode.toUpperCase()}` : "LIVE SYNC";
            return { mode: "wasapi", synced: true, label: tag };
        }
        if (syncSource === "loopback") return { mode: "loopback", synced: true, label: "LOOPBACK" };
        if (syncSource === "spotify") return { mode: "spotify", synced: true, label: "SPOTIFY SYNC" };
        return { mode: "standby", synced: false, label: Sago.Settings.t("syncStandby") };
    }

    function onStatusChange(fn) {
        if (typeof fn === "function") statusListeners.push(fn);
    }

    function initAmbient() {
        ambient.length = 0;
        for (let i = 0; i < profile.ambientCount; i++) {
            ambient.push({
                x: Math.random(),
                y: Math.random(),
                vx: (Math.random() - 0.5) * 0.00012,
                vy: -0.00008 - Math.random() * 0.00020,
                size: 0.9 + Math.random() * 1.5,
                alpha: 0.14 + Math.random() * 0.26,
                phase: Math.random() * Math.PI * 2
            });
        }
    }

    function initRainPool() {
        rainDrops.length = 0;
        for (let i = 0; i < profile.rainMax; i++) {
            const near = i % 3 === 0;
            rainDrops.push({
                x: Math.random() * 1.16 - 0.08,
                y: Math.random() * 1.15 - 0.15,
                speed: near ? (0.014 + Math.random() * 0.008) : (0.008 + Math.random() * 0.005),
                len: near ? (18 + Math.random() * 18) : (10 + Math.random() * 11),
                groundY: 0.84 + Math.random() * 0.15,
                phase: Math.random() * Math.PI * 2,
                near
            });
        }
        if (rainSplashes.length > profile.maxSplashes) {
            rainSplashes.length = profile.maxSplashes;
        }
    }

    function ensureMainCanvasAttached() {
        if (!mainCanvas) return false;
        if (mainCanvas.isConnected) return true;
        const container = document.querySelector(".Root__top-container");
        if (!container) return false;
        container.prepend(mainCanvas);
        if (resizeObserver && observedContainer !== container) {
            try { resizeObserver.disconnect(); } catch (e) {}
            try { resizeObserver.observe(container); } catch (e) {}
            observedContainer = container;
        }
        sizeCanvas(mainCanvas, mainCtx, true);
        return true;
    }

    function applyPerfProfile() {
        const key = Sago.Settings.get("perfMode");
        profile = PERF_PROFILES[key] || PERF_PROFILES.balanced;
        if (shockwaves.length > profile.maxShockwaves) shockwaves.length = profile.maxShockwaves;
        if (sparks.length > profile.maxSparks) sparks.length = profile.maxSparks;
        if (rays.length > profile.maxRays) rays.length = profile.maxRays;
        if (fractures.length > profile.maxFractures) fractures.length = profile.maxFractures;
        initAmbient();
        initRainPool();
        resizeAll();
    }

    function sizeCanvas(cvs, context, isMain) {
        if (!cvs || !context) return { w: 0, h: 0 };
        const rawDpr = window.devicePixelRatio || 1;
        const dpr = isMain
            ? Math.min(rawDpr, profile.mainDpr)
            : Math.min(rawDpr, profile.fsDpr);
        const w = cvs.clientWidth || window.innerWidth || 0;
        const h = cvs.clientHeight || window.innerHeight || 0;
        if (w < 2 || h < 2) return { w: 0, h: 0 };
        const tw = Math.max(1, Math.floor(w * dpr));
        const th = Math.max(1, Math.floor(h * dpr));
        if (cvs.width !== tw || cvs.height !== th) {
            cvs.width = tw;
            cvs.height = th;
            context.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        if (isMain) { mainW = w; mainH = h; }
        else { fsW = w; fsH = h; }
        return { w, h };
    }

    function refreshCoverCache() {
        const cover = document.getElementById("sago-fs-cover");
        if (!cover) {
            fsCoverCache = null;
            return;
        }
        const rect = cover.getBoundingClientRect();
        if (rect.width > 40 && rect.height > 40) {
            fsCoverCache = {
                x: rect.left + rect.width * 0.5,
                y: rect.top + rect.height * 0.5,
                baseR: Math.max(rect.width, rect.height) * 0.52
            };
        } else {
            fsCoverCache = null;
        }
    }

    function resizeAll() {
        ensureMainCanvasAttached();
        sizeCanvas(mainCanvas, mainCtx, true);
        sizeCanvas(fsCanvas, fsCtx, false);
        refreshCoverCache();
    }

    function ensureGlowSprite(accent, bright, hot) {
        const key = `${accent[0]},${accent[1]},${accent[2]}`;
        if (glowSprite && glowSpriteKey === key) return glowSprite;
        glowSpriteKey = key;
        if (!glowSprite) {
            glowSprite = document.createElement("canvas");
            glowSprite.width = 128;
            glowSprite.height = 128;
        }
        const gctx = glowSprite.getContext("2d");
        gctx.clearRect(0, 0, 128, 128);
        const g = gctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, `rgba(${hot[0]}, ${hot[1]}, ${hot[2]}, 0.92)`);
        g.addColorStop(0.24, `rgba(${bright[0]}, ${bright[1]}, ${bright[2]}, 0.56)`);
        g.addColorStop(0.58, `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, 0.20)`);
        g.addColorStop(1, `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, 0)`);
        gctx.fillStyle = g;
        gctx.fillRect(0, 0, 128, 128);
        return glowSprite;
    }

    function updateDerivedColors(baseAccent) {
        const key = `${baseAccent[0]},${baseAccent[1]},${baseAccent[2]}`;
        if (key === derivedColorKey) return;
        derivedColorKey = key;
        cachedAccent = boostSaturation(baseAccent, 1.38);
        cachedBright = liftColor(cachedAccent, 0.42);
        cachedHot = liftColor(cachedAccent, 0.80);
    }

    // =========================================================================
    // LAYER 1A: LIVE BRIDGE (Windows WASAPI / Linux PipeWire-Pulse on :29771)
    // =========================================================================
    function ingestBridgePayload(raw) {
        try {
            const d = typeof raw === "string" ? JSON.parse(raw) : raw;
            if (!d || typeof d !== "object") return false;
            wsLastPacketAt = performance.now();
            wsConnected = true;
            bridgeCycleFailures = 0;
            wsLive.sub = Number(d.s) || 0;
            wsLive.bass = Number(d.b) || 0;
            wsLive.mid = Number(d.m) || 0;
            wsLive.high = Number(d.h) || 0;
            wsLive.energy = Number(d.e) || 0;
            wsLive.db = Number.isFinite(Number(d.db)) ? Number(d.db) : -60;
            if (!isPageHidden) {
                if (d.k > wsLive.kick) wsLive.kick = Number(d.k) || 0;
                if (d.n > wsLive.snare) wsLive.snare = Number(d.n) || 0;
                if (d.p > wsLive.piano) wsLive.piano = Number(d.p) || 0;
                if (d.d > wsLive.drop) wsLive.drop = Number(d.d) || 0;
            }
            if (Array.isArray(d.v)) wsLive.bands = d.v;
            return true;
        } catch (e) {
            return false;
        }
    }

    function teardownBridge() {
        if (bridgeRetryTimer) {
            clearTimeout(bridgeRetryTimer);
            bridgeRetryTimer = 0;
        }
        if (httpPollTimer) {
            clearInterval(httpPollTimer);
            httpPollTimer = 0;
        }
        httpPollInFlight = false;
        if (ws) {
            const old = ws;
            ws = null;
            try { old.onopen = old.onmessage = old.onerror = old.onclose = null; old.close(); } catch (e) {}
        }
        if (sse) {
            const oldSse = sse;
            sse = null;
            try { oldSse.onopen = oldSse.onmessage = oldSse.onerror = null; oldSse.close(); } catch (e) {}
        }
        wsConnected = false;
        wsConnectedAt = 0;
        bridgeMode = "";
    }

    function advanceTransportAndRetry(baseDelayMs = 450) {
        bridgeAttemptIdx++;
        if (bridgeAttemptIdx % TRANSPORTS.length === 0) {
            bridgeCycleFailures = Math.min(bridgeCycleFailures + 1, 6);
        }
        // Fast probe through the first full cycle; exponential backoff thereafter if bridge isn't running
        const backoffMs = bridgeCycleFailures === 0
            ? baseDelayMs
            : Math.min(18000, 1500 * Math.pow(2, bridgeCycleFailures - 1));
        scheduleBridgeRetry(backoffMs);
    }

    function scheduleBridgeRetry(delayMs = 1500) {
        if (bridgeRetryTimer || !bassEnabled || loopbackActive || isPageHidden) return;
        bridgeRetryTimer = setTimeout(() => {
            bridgeRetryTimer = 0;
            connectWsBridge();
        }, delayMs);
    }

    function nudgeBridgeReconnect(forceReset = false) {
        if (!bassEnabled || loopbackActive) return;
        const now = performance.now();
        const fresh = wsConnected && (now - wsLastPacketAt < WS_FRESH_TIMEOUT_MS);
        if (fresh && !forceReset) return;
        teardownBridge();
        bridgeAttemptIdx = 0;
        bridgeCycleFailures = 0;
        if (!isPageHidden) connectWsBridge();
    }

    function startHttpPolling(useCosmos) {
        teardownBridge();
        if (!bassEnabled || loopbackActive || isPageHidden) return;
        const url = `http://127.0.0.1:${BRIDGE_PORT}/state`;
        const cosmos = Spicetify.CosmosAsync || (typeof CosmosAsync !== "undefined" ? CosmosAsync : null);
        if (useCosmos && (!cosmos || typeof cosmos.get !== "function")) {
            advanceTransportAndRetry(250);
            return;
        }

        bridgeMode = useCosmos ? "cosmos" : "http";
        let failCount = 0;
        let announced = false;

        const pollOnce = async () => {
            if (!bassEnabled || loopbackActive || isPageHidden || httpPollInFlight) return;
            httpPollInFlight = true;
            try {
                let data = null;
                if (useCosmos) {
                    const res = await cosmos.get(url);
                    data = res?.body ?? res;
                } else {
                    const res = await fetch(url, { cache: "no-store" });
                    if (res.ok) data = await res.json();
                }
                if (ingestBridgePayload(data)) {
                    failCount = 0;
                    if (!announced) {
                        announced = true;
                        console.info(`[Sago UI] Live audio bridge connected (${bridgeMode.toUpperCase()}).`);
                    }
                } else {
                    failCount++;
                }
            } catch (e) {
                failCount++;
            } finally {
                httpPollInFlight = false;
            }

            if (failCount >= 2) {
                teardownBridge();
                advanceTransportAndRetry(800);
            }
        };

        pollOnce();
        httpPollTimer = setInterval(pollOnce, 22);
    }

    function connectWsBridge() {
        if (!bassEnabled || wsConnected || loopbackActive || isPageHidden) return;
        if (ws || sse || httpPollTimer) return;

        const choice = TRANSPORTS[bridgeAttemptIdx % TRANSPORTS.length];

        if (choice === "ws-ip" || choice === "ws-host") {
            const url = choice === "ws-ip" ? `ws://127.0.0.1:${BRIDGE_PORT}` : `ws://localhost:${BRIDGE_PORT}`;
            try {
                const socket = new WebSocket(url);
                ws = socket;
                const failGuard = setTimeout(() => {
                    if (ws === socket && socket.readyState !== WebSocket.OPEN) {
                        teardownBridge();
                        advanceTransportAndRetry(400);
                    }
                }, 1500);

                socket.onopen = () => {
                    clearTimeout(failGuard);
                    if (ws !== socket) return;
                    bridgeMode = "ws";
                    wsConnected = true;
                    wsConnectedAt = performance.now();
                    wsLastPacketAt = wsConnectedAt;
                    bridgeCycleFailures = 0;
                    console.info(`[Sago UI] Live audio bridge connected (${url}).`);
                };
                socket.onmessage = ev => {
                    if (ws !== socket) return;
                    ingestBridgePayload(ev.data);
                };
                socket.onerror = () => {};
                socket.onclose = () => {
                    clearTimeout(failGuard);
                    if (ws === socket) {
                        const wasEstablished = wsConnected;
                        teardownBridge();
                        if (wasEstablished) {
                            // Bridge restarted or Spotify reconnected: retry WS immediately first
                            bridgeAttemptIdx = 0;
                            bridgeCycleFailures = 0;
                            scheduleBridgeRetry(600);
                        } else {
                            advanceTransportAndRetry(450);
                        }
                    }
                };
            } catch (e) {
                teardownBridge();
                advanceTransportAndRetry(350);
            }
            return;
        }

        if (choice === "sse-ip") {
            if (typeof EventSource !== "function") {
                advanceTransportAndRetry(200);
                return;
            }
            const url = `http://127.0.0.1:${BRIDGE_PORT}/events`;
            try {
                const es = new EventSource(url);
                sse = es;
                const failGuard = setTimeout(() => {
                    if (sse === es && !wsConnected) {
                        teardownBridge();
                        advanceTransportAndRetry(450);
                    }
                }, 1600);

                es.onopen = () => {
                    clearTimeout(failGuard);
                    if (sse !== es) return;
                    bridgeMode = "sse";
                    wsConnected = true;
                    wsConnectedAt = performance.now();
                    wsLastPacketAt = wsConnectedAt;
                    bridgeCycleFailures = 0;
                    console.info(`[Sago UI] Live audio bridge connected (SSE: ${url}).`);
                };
                es.onmessage = ev => {
                    if (sse !== es) return;
                    ingestBridgePayload(ev.data);
                };
                es.onerror = () => {
                    clearTimeout(failGuard);
                    if (sse === es) {
                        teardownBridge();
                        advanceTransportAndRetry(500);
                    }
                };
            } catch (e) {
                teardownBridge();
                advanceTransportAndRetry(350);
            }
            return;
        }

        if (choice === "fetch") {
            startHttpPolling(false);
            return;
        }
        startHttpPolling(true);
    }

    // =========================================================================
    // LAYER 1B: OPTIONAL IN-BROWSER LOOPBACK (Stereo Mix / PipeWire Monitor)
    // =========================================================================
    function stopLoopback() {
        loopbackActive = false;
        if (loopbackStream) {
            loopbackStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
            loopbackStream = null;
        }
        if (loopbackCtx) {
            try { loopbackCtx.close(); } catch (e) {}
            loopbackCtx = null;
        }
        loopbackAnalyser = null;
        loopbackFreqData = null;
        loopbackPrevSpec = null;
    }

    async function toggleLoopback() {
        if (loopbackActive) {
            stopLoopback();
            Spicetify.showNotification?.(Sago.Settings.t("loopbackStopped"));
            notifyStatusListeners();
            if (bassEnabled) nudgeBridgeReconnect(true);
            return false;
        }
        if (!navigator.mediaDevices?.getUserMedia) {
            Spicetify.showNotification?.(Sago.Settings.t("loopbackUnsupported"), true);
            return false;
        }
        try {
            let preferredId = undefined;
            let preferredLabel = "";
            if (navigator.mediaDevices.enumerateDevices) {
                const devices = await navigator.mediaDevices.enumerateDevices();
                const inputs = devices.filter(d => d.kind === "audioinput");
                const match = inputs.find(d => /stereo mix|karışım|karisim|what u hear|loopback|blackhole|cable output|voicemeeter|wave out|monitor|virtual/i.test(d.label || ""));
                if (match) {
                    preferredId = match.deviceId;
                    preferredLabel = match.label || "Loopback";
                }
            }
            const audioConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
            if (preferredId) audioConstraints.deviceId = { exact: preferredId };

            const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            const ctx = new AudioCtx();
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 1024;
            analyser.smoothingTimeConstant = 0.36;
            source.connect(analyser);

            teardownBridge();
            loopbackStream = stream;
            loopbackCtx = ctx;
            loopbackAnalyser = analyser;
            loopbackFreqData = new Uint8Array(analyser.frequencyBinCount);
            loopbackPrevSpec = new Float32Array(analyser.frequencyBinCount);
            loopbackActive = true;
            const label = preferredLabel || (stream.getAudioTracks()[0]?.label || "Audio In");
            if (!bassEnabled) Sago.Settings.set("bassTheme", true);
            Spicetify.showNotification?.(`${Sago.Settings.t("loopbackConnected")}${label}`);
            notifyStatusListeners();
            return true;
        } catch (err) {
            stopLoopback();
            Spicetify.showNotification?.(Sago.Settings.t("loopbackFailed"), true);
            return false;
        }
    }

    const lbOutBands = new Float32Array(BAND_COUNT);
    function sampleLoopback(now) {
        if (!loopbackActive || !loopbackAnalyser || !loopbackFreqData) return null;
        if (loopbackCtx?.state === "suspended") loopbackCtx.resume().catch(() => {});
        loopbackAnalyser.getByteFrequencyData(loopbackFreqData);
        const binCount = loopbackFreqData.length;
        const sr = loopbackCtx.sampleRate || 48000;
        const hzPerBin = sr / (binCount * 2);
        const binOf = hz => clamp(Math.round(hz / hzPerBin), 1, binCount - 1);

        const bSubEnd = binOf(95);
        const bBassEnd = binOf(210);
        const bMidStart = binOf(240);
        const bMidEnd = binOf(2400);
        const bHighStart = binOf(3400);
        const bHighEnd = binOf(14000);

        let sub = 0, bass = 0, mid = 0, high = 0;
        let bassFlux = 0, midFlux = 0;

        for (let i = 1; i < binCount; i++) {
            const v = loopbackFreqData[i] / 255;
            const diff = v - loopbackPrevSpec[i];
            loopbackPrevSpec[i] = v;
            if (i <= bSubEnd) { sub += v; if (diff > 0) bassFlux += diff * 1.4; }
            else if (i <= bBassEnd) { bass += v; if (diff > 0) bassFlux += diff; }
            else if (i >= bMidStart && i <= bMidEnd) { mid += v; if (diff > 0) midFlux += diff; }
            else if (i >= bHighStart && i <= bHighEnd) { high += v; }
        }

        sub = clamp(sub / Math.max(1, bSubEnd), 0, 1);
        bass = clamp(bass / Math.max(1, bBassEnd - bSubEnd), 0, 1);
        mid = clamp(mid / Math.max(1, bMidEnd - bMidStart + 1), 0, 1);
        high = clamp(high / Math.max(1, bHighEnd - bHighStart + 1), 0, 1);

        const normBassFlux = bassFlux / Math.max(1, bBassEnd);
        const normMidFlux = midFlux / Math.max(1, bMidEnd - bMidStart + 1);
        lbFluxMean = Math.max(0.02, lbFluxMean * 0.90 + normBassFlux * 0.10);
        lbMidFluxMean = Math.max(0.02, lbMidFluxMean * 0.90 + normMidFlux * 0.10);

        const energy = clamp(sub * 0.34 + bass * 0.32 + mid * 0.22 + high * 0.12, 0, 1);
        lbShortEnergy = lbShortEnergy * 0.72 + energy * 0.28;
        lbLongEnergy = Math.max(0.05, lbLongEnergy * 0.985 + energy * 0.015);
        lbMinEnergy = Math.min(lbMinEnergy * 1.003 + 0.0005, lbShortEnergy);

        let kick = 0, snare = 0, piano = 0, drop = 0;
        const bassDom = sub / Math.max(0.05, sub + mid * 0.8);

        if (normBassFlux > lbFluxMean * 1.54 + 0.030 && (sub + bass) > 0.36 && bassDom > 0.35 && now - lbLastKickAt > 100) {
            lbLastKickAt = now;
            kick = clamp((normBassFlux / Math.max(0.04, lbFluxMean * 2.2)) * 0.70 + sub * 0.45, 0.35, 1);
        } else if (normMidFlux > lbMidFluxMean * 1.62 + 0.024 && mid > 0.22 && now - lbLastSnareAt > 125) {
            lbLastSnareAt = now;
            if (high > 0.16) snare = clamp((normMidFlux / Math.max(0.04, lbMidFluxMean * 2.2)) * 0.72, 0.30, 0.9);
            else piano = clamp((normMidFlux / Math.max(0.04, lbMidFluxMean * 2.3)) * 0.65 + mid * 0.25, 0.24, 0.85);
        }
        if (kick > 0.58 && sub > 0.52 && now - lbLastDropAt > 1600 &&
            (normBassFlux > lbFluxMean * 2.4 || (lbShortEnergy > lbLongEnergy * 1.48 && lbShortEnergy > lbMinEnergy * 2.15))) {
            lbLastDropAt = now;
            drop = clamp(0.75 + kick * 0.25, 0.75, 1);
        }

        const minLog = Math.log(38), maxLog = Math.log(13500);
        for (let b = 0; b < BAND_COUNT; b++) {
            const i0 = binOf(Math.exp(lerp(minLog, maxLog, b / BAND_COUNT)));
            const i1 = Math.max(i0, binOf(Math.exp(lerp(minLog, maxLog, (b + 1) / BAND_COUNT))));
            let acc = 0;
            for (let k = i0; k <= i1; k++) acc += loopbackFreqData[k] / 255;
            lbOutBands[b] = clamp(acc / (i1 - i0 + 1), 0, 1);
        }

        return { sub, bass, mid, high, energy, kick, snare, piano, drop, anticipation: 0, bands: lbOutBands };
    }

    // =========================================================================
    // LAYER 2: SPOTIFY AUDIO-ANALYSIS PRE-COMPILER (Exact Track Timeline)
    // =========================================================================
    function findIndexByStart(list, sec) {
        if (!list?.length) return -1;
        let lo = 0, hi = list.length - 1, idx = -1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (list[mid].start <= sec) { idx = mid; lo = mid + 1; }
            else hi = mid - 1;
        }
        return idx;
    }

    function nearestWithin(times, target, toleranceSec) {
        if (!times?.length) return false;
        let lo = 0, hi = times.length - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const d = times[mid] - target;
            if (Math.abs(d) <= toleranceSec) return true;
            if (d < 0) lo = mid + 1;
            else hi = mid - 1;
        }
        return false;
    }

    function compileTrackTimeline(data) {
        const segs = Array.isArray(data?.segments) ? data.segments : [];
        if (!segs.length) return null;
        const louds = segs.map(s => (Number.isFinite(s.loudness_max) ? s.loudness_max : -24)).sort((a, b) => a - b);
        const pct = p => louds[clamp(Math.floor(p * (louds.length - 1)), 0, louds.length - 1)];
        const p15 = pct(0.15), p50 = pct(0.50), p82 = pct(0.82), p96 = pct(0.96);
        const span = Math.max(6, p96 - p15);
        const normDb = db => clamp(((Number.isFinite(db) ? db : p15) - p15) / span, 0, 1.15);

        const barStarts = (data.bars || []).map(b => b.start);
        const beatStarts = (data.beats || []).map(b => b.start);
        const sections = Array.isArray(data.sections) ? data.sections : [];
        const dropSectionStarts = [];
        for (let i = 1; i < sections.length; i++) {
            const prevL = Number.isFinite(sections[i - 1].loudness) ? sections[i - 1].loudness : p50;
            const curL = Number.isFinite(sections[i].loudness) ? sections[i].loudness : p50;
            if (curL - prevL >= 2.0 && curL >= p50 - 1.5) dropSectionStarts.push(sections[i].start);
        }

        const impacts = [];
        let localAvg = p50;
        let lastKickTime = -1, lastSnareTime = -1, lastDropTime = -5;

        for (let i = 0; i < segs.length; i++) {
            const s = segs[i];
            const prev = i > 0 ? segs[i - 1] : null;
            const dur = Math.max(0.04, s.duration || 0.18);
            const tPeak = s.start + clamp(s.loudness_max_time || 0.025, 0.008, dur * 0.85);
            const lStart = Number.isFinite(s.loudness_start) ? s.loudness_start : p15;
            const lMax = Number.isFinite(s.loudness_max) ? s.loudness_max : lStart;
            const prevEnd = prev && Number.isFinite(prev.loudness_end) ? prev.loudness_end : lStart;
            const jumpDb = lMax - Math.min(lStart, prevEnd);
            const relLoud = normDb(lMax);
            const timbre = Array.isArray(s.timbre) ? s.timbre : null;
            const brightness = timbre ? timbre[1] || 0 : 0;
            const flatness = timbre ? timbre[2] || 0 : 0;
            const attack = timbre ? timbre[3] || 0 : 0;

            const bassFactor = clamp((52 - brightness) / 130, 0, 1);
            const attackFactor = clamp((attack + 15) / 115, 0, 1);
            const onBar = nearestWithin(barStarts, s.start, 0.075) || nearestWithin(barStarts, tPeak, 0.075);
            const onBeat = onBar || nearestWithin(beatStarts, s.start, 0.065) || nearestWithin(beatStarts, tPeak, 0.065);
            const onSectionDrop = nearestWithin(dropSectionStarts, s.start, 0.16);

            if ((onSectionDrop && tPeak - lastDropTime > 2.2) ||
                (tPeak - lastDropTime > 2.6 && localAvg < p50 + 0.8 && lMax >= p82 && jumpDb >= 5.2 && (lMax - localAvg) >= 3.6 && (onBeat || bassFactor > 0.48))) {
                lastDropTime = tPeak;
                lastKickTime = tPeak;
                impacts.push({ time: tPeak, kind: "drop", strength: clamp(0.78 + relLoud * 0.22, 0.78, 1) });
            } else {
                const kickScore = clamp(jumpDb / 10, 0, 1) * 0.44 + bassFactor * 0.30 + attackFactor * 0.16 + relLoud * 0.20 + (onBar ? 0.22 : onBeat ? 0.12 : 0);
                if (tPeak - lastKickTime > 0.115 && relLoud > 0.25 && ((onBeat && kickScore > 0.56) || (kickScore > 0.70 && jumpDb > 3.8))) {
                    lastKickTime = tPeak;
                    impacts.push({ time: tPeak, kind: "kick", strength: clamp((kickScore - 0.32) * 1.25, 0.34, 0.96) });
                } else if (tPeak - lastSnareTime > 0.14 && jumpDb > 4.0 && relLoud > 0.22) {
                    lastSnareTime = tPeak;
                    const kind = flatness > 0 ? "snare" : "piano";
                    impacts.push({ time: tPeak, kind, strength: clamp((jumpDb / 11) * 0.65 + relLoud * 0.3, 0.26, 0.88) });
                }
            }
            localAvg = localAvg * 0.86 + lMax * 0.14;
        }
        return { segments: segs, impacts, drops: impacts.filter(ev => ev.kind === "drop"), p15, span };
    }

    function getCurrentTrackUri() {
        try {
            const item = Spicetify.Player?.data?.item;
            return item?.uri || item?.metadata?.uri || "";
        } catch (e) {
            return "";
        }
    }

    async function fetchSpotifyAnalysis(uri) {
        const trackId = typeof uri === "string" && uri.includes("spotify:track:") ? uri.split(":").pop() : "";
        if (!trackId) return null;
        if (analysisCache.has(trackId)) return analysisCache.get(trackId);
        let raw = null;
        try {
            if (typeof Spicetify.getAudioData === "function") {
                const res = await Spicetify.getAudioData(uri);
                if (res?.segments?.length) raw = res;
            }
        } catch (e) {}
        if (!raw) {
            const cosmos = Spicetify.CosmosAsync || (typeof CosmosAsync !== "undefined" ? CosmosAsync : null);
            if (cosmos && typeof cosmos.get === "function") {
                for (const url of [
                    `wg://audio-attributes/v1/audio-analysis/${trackId}?format=json`,
                    `https://spclient.wg.spotify.com/audio-attributes/v1/audio-analysis/${trackId}?format=json`
                ]) {
                    try {
                        const res = await cosmos.get(url);
                        const body = res?.body ?? res;
                        if (body?.segments?.length) { raw = body; break; }
                    } catch (e) {}
                }
            }
        }
        if (!raw) return null;
        const compiled = compileTrackTimeline(raw);
        if (compiled) {
            if (analysisCache.size >= ANALYSIS_CACHE_LIMIT) analysisCache.delete(analysisCache.keys().next().value);
            analysisCache.set(trackId, compiled);
        }
        return compiled;
    }

    async function loadTrackAnalysis(retry = 0) {
        const token = ++analysisToken;
        compiledTrack = null;
        lastPosSec = -1;
        nextImpactIdx = 0;
        const uri = getCurrentTrackUri();
        if (!uri && retry < 6) {
            setTimeout(() => { if (token === analysisToken) loadTrackAnalysis(retry + 1); }, 260);
            return;
        }
        if (!uri || !uri.includes("spotify:track:")) return;
        const compiled = await fetchSpotifyAnalysis(uri);
        if (token !== analysisToken) return;
        if (compiled) compiledTrack = compiled;
    }

    const spOutBands = new Float32Array(BAND_COUNT);
    function sampleSpotifyTimeline(posSec) {
        if (!compiledTrack) return null;
        const t = posSec + SYNC_LOOKAHEAD_SEC;
        const { segments, impacts, drops, p15, span } = compiledTrack;
        const segIdx = findIndexByStart(segments, t);
        if (segIdx < 0) return null;
        const seg = segments[segIdx];
        const elapsed = Math.max(0, t - seg.start);
        const dur = Math.max(0.04, seg.duration || 0.18);
        const maxTime = clamp(seg.loudness_max_time || 0.025, 0.008, dur * 0.85);
        const normDb = db => clamp(((Number.isFinite(db) ? db : p15) - p15) / span, 0, 1.1);
        const sVal = normDb(seg.loudness_start), mVal = normDb(seg.loudness_max), eVal = normDb(seg.loudness_end ?? seg.loudness_start);
        const env = elapsed <= maxTime ? lerp(sVal, mVal, elapsed / maxTime) : lerp(mVal, eVal, Math.pow(clamp((elapsed - maxTime) / Math.max(0.03, dur - maxTime), 0, 1), 0.65));

        const brightness = Array.isArray(seg.timbre) ? seg.timbre[1] || 0 : 0;
        const bassWeight = clamp((55 - brightness) / 125, 0.18, 1);
        const highWeight = clamp((brightness + 25) / 130, 0.12, 1);

        if (lastPosSec < 0 || Math.abs(t - lastPosSec) > 0.45) {
            let lo = 0, hi = impacts.length;
            while (lo < hi) {
                const m = (lo + hi) >> 1;
                if (impacts[m].time <= t) lo = m + 1;
                else hi = m;
            }
            nextImpactIdx = lo;
        }
        lastPosSec = t;

        let kick = 0, snare = 0, piano = 0, drop = 0;
        while (nextImpactIdx < impacts.length && impacts[nextImpactIdx].time <= t) {
            const ev = impacts[nextImpactIdx++];
            if (ev.kind === "drop") { drop = Math.max(drop, ev.strength); kick = Math.max(kick, ev.strength); }
            else if (ev.kind === "kick") kick = Math.max(kick, ev.strength);
            else if (ev.kind === "snare") snare = Math.max(snare, ev.strength);
            else if (ev.kind === "piano") piano = Math.max(piano, ev.strength);
        }

        let anticipation = 0;
        for (let i = 0; i < drops.length; i++) {
            const dtDrop = drops[i].time - t;
            if (dtDrop > 0 && dtDrop < 0.45) { anticipation = clamp(1 - dtDrop / 0.45, 0, 1); break; }
            if (dtDrop >= 0.45) break;
        }

        const pitches = Array.isArray(seg.pitches) ? seg.pitches : null;
        for (let b = 0; b < BAND_COUNT; b++) {
            const norm = b / (BAND_COUNT - 1);
            let pVal = 0.55;
            if (pitches) {
                const pos = norm * 11, p0 = Math.floor(pos), frac = pos - p0;
                pVal = pitches[p0] * (1 - frac) + pitches[(p0 + 1) % 12] * frac;
            }
            spOutBands[b] = clamp(env * (0.28 + pVal * 0.78) * (norm < 0.35 ? bassWeight * 1.15 : norm > 0.7 ? highWeight : 0.9), 0, 1);
        }

        return {
            sub: clamp(env * bassWeight * 1.15, 0, 1),
            bass: clamp(env * (0.45 + bassWeight * 0.65), 0, 1),
            mid: clamp(env * 0.85, 0, 1),
            high: clamp(env * highWeight, 0, 1),
            energy: clamp(env, 0, 1),
            kick, snare, piano, drop, anticipation,
            bands: spOutBands
        };
    }

    // =========================================================================
    // VISUAL ENGINE: NIGHT RAIN + GPU-CLEAN BATCHED EXPLOSIONS + MELODIC PULSES
    // =========================================================================
    function liftColor(rgb, amount) {
        return [
            Math.min(255, Math.round(rgb[0] + (248 - rgb[0]) * amount)),
            Math.min(255, Math.round(rgb[1] + (248 - rgb[1]) * amount)),
            Math.min(255, Math.round(rgb[2] + (252 - rgb[2]) * amount))
        ];
    }

    function boostSaturation(rgb, boost) {
        const avg = (rgb[0] + rgb[1] + rgb[2]) / 3;
        return [
            clamp(Math.round(avg + (rgb[0] - avg) * boost), 0, 255),
            clamp(Math.round(avg + (rgb[1] - avg) * boost), 0, 255),
            clamp(Math.round(avg + (rgb[2] - avg) * boost), 0, 255)
        ];
    }

    function getEpicenter(w, h, inFullscreen) {
        if (inFullscreen) {
            if (!fsCoverCache) refreshCoverCache();
            if (fsCoverCache) return fsCoverCache;
            fsFallbackEpicenter.x = w * 0.34;
            fsFallbackEpicenter.y = h * 0.5;
            fsFallbackEpicenter.baseR = Math.min(w, h) * 0.22;
            return fsFallbackEpicenter;
        }
        mainEpicenter.x = w * 0.5;
        mainEpicenter.y = h * 0.54;
        mainEpicenter.baseR = 28;
        return mainEpicenter;
    }

    function spawnRainSplash(xNorm, yNorm, w, h, strength = 1) {
        if (profile.maxSplashes <= 0) return;
        pushCapped(rainSplashes, {
            x: xNorm * w,
            y: yNorm * h,
            r: 1.5,
            maxR: (7 + Math.random() * 11) * (0.8 + strength * 0.45),
            speed: 0.55 + Math.random() * 0.38,
            alpha: clamp(0.16 + strength * 0.14, 0.12, 0.36)
        }, profile.maxSplashes);
    }

    function triggerKickExplosion(rawStrength, w, h, inFullscreen, isDrop, now) {
        const strength = clamp(rawStrength * bassIntensityMult, 0.24, 1.25);
        const ep = getEpicenter(w, h, inFullscreen);
        const maxR = Math.hypot(w, h) * (isDrop ? 0.74 : 0.52);

        if (rainEnabled) {
            rainShiver = Math.min(1, Math.max(rainShiver, isDrop ? 0.95 : strength * 0.52));
            rainGust = Math.min(1, Math.max(rainGust, isDrop ? 0.85 : strength * 0.36));
            if (profile.maxSplashes > 0 && (isDrop || strength > 0.55)) {
                spawnRainSplash(0.15 + Math.random() * 0.70, 0.86 + Math.random() * 0.11, w, h, strength);
            }
        }

        const rapid = !isDrop && (now - lastKickVisualAt < 230);
        lastKickVisualAt = now;

        pushCapped(shockwaves, {
            x: ep.x,
            y: ep.y,
            r: ep.baseR * (rapid ? 0.96 : 0.88),
            maxR: rapid ? maxR * 0.86 : maxR,
            speed: (isDrop ? 17.5 : (rapid ? 14.5 : 11.5)) + strength * (isDrop ? 9.0 : 6.0),
            drag: isDrop ? 0.968 : 0.960,
            alpha: clamp((isDrop ? 0.88 : (rapid ? 0.56 : 0.64)) + strength * 0.22, 0.35, 0.95),
            lineWidth: isDrop ? (inFullscreen ? 3.8 : 5.2) : (inFullscreen ? 2.0 : 3.2),
            isDrop,
            soft: false,
            chromatic: isDrop ? 4.5 : (strength > 0.72 && !rapid ? 2.0 : 0)
        }, profile.maxShockwaves);

        if (isDrop && profile.maxShockwaves >= 6) {
            pushCapped(shockwaves, {
                x: ep.x,
                y: ep.y,
                r: ep.baseR * 0.56,
                maxR: maxR * 0.84,
                speed: 9.8 + strength * 5.0,
                drag: 0.972,
                alpha: 0.62,
                lineWidth: inFullscreen ? 2.2 : 3.4,
                isDrop: false,
                soft: false,
                chromatic: 2.2
            }, profile.maxShockwaves);
        }

        const budgetScale = (profile === PERF_PROFILES.potato ? 0.45 : (profile === PERF_PROFILES.cinematic ? 1.15 : 0.9)) * (adaptiveThrottle ? 0.6 : 1.0);
        const rayCount = Math.max(1, Math.round((isDrop ? 12 : (rapid ? 2 : (strength > 0.60 ? 5 : 3))) * budgetScale));
        for (let i = 0; i < rayCount; i++) {
            const angle = (Math.PI * 2 * i) / Math.max(1, rayCount) + Math.random() * 0.45;
            pushCapped(rays, {
                x: ep.x,
                y: ep.y,
                angle,
                innerR: ep.baseR * (0.78 + Math.random() * 0.28),
                length: (isDrop ? 150 : 75) + Math.random() * (isDrop ? 210 : 95) * strength,
                speed: (isDrop ? 21 : 13) + Math.random() * (isDrop ? 12 : 7),
                width: isDrop ? (1.5 + Math.random() * 2.0) : (1.0 + Math.random() * 1.1),
                life: 1,
                decay: isDrop ? (0.028 + Math.random() * 0.015) : (0.044 + Math.random() * 0.022),
                hot: isDrop || Math.random() > 0.5
            }, profile.maxRays);
        }

        const poolRatio = sparks.length / Math.max(1, profile.maxSparks);
        let sparkCount = Math.round((isDrop ? 28 : ((rapid ? 5 : 9) + strength * (rapid ? 7 : 13))) * budgetScale);
        if (!isDrop && poolRatio > 0.65) sparkCount = Math.max(3, Math.round(sparkCount * 0.45));

        for (let i = 0; i < sparkCount; i++) {
            const angle = Math.random() * Math.PI * 2;
            const spd = (isDrop ? 8.0 : 4.2) + Math.random() * (isDrop ? 16.5 : 9.5) * (0.55 + strength * 0.6);
            const sx = ep.x + Math.cos(angle) * ep.baseR * (0.82 + Math.random() * 0.25);
            const sy = ep.y + Math.sin(angle) * ep.baseR * (0.82 + Math.random() * 0.25);
            pushCapped(sparks, {
                x: sx, y: sy, px: sx, py: sy,
                vx: Math.cos(angle) * spd,
                vy: Math.sin(angle) * spd,
                drag: isDrop ? 0.942 : 0.930,
                gravity: 0.035 + Math.random() * 0.05,
                size: isDrop ? (1.5 + Math.random() * 2.0) : (1.1 + Math.random() * 1.3),
                life: 1,
                decay: isDrop ? (0.015 + Math.random() * 0.014) : (0.024 + Math.random() * 0.020),
                tier: isDrop && Math.random() > 0.35 ? 2 : (Math.random() > 0.55 ? 1 : 0)
            }, profile.maxSparks);
        }

        coreFlash = Math.min(isDrop ? 1.0 : 0.72, Math.max(coreFlash, isDrop ? 0.96 : (rapid ? strength * 0.42 : strength * 0.56)));
        if (inFullscreen && profile !== PERF_PROFILES.potato && (isDrop || (!rapid && strength > 0.72))) {
            shakePower = Math.min(1, Math.max(shakePower, isDrop ? 0.92 : strength * 0.34));
        }
    }

    function triggerPianoRipple(rawStrength, w, h, inFullscreen) {
        const strength = clamp(rawStrength * bassIntensityMult, 0.18, 1.1);
        const ep = getEpicenter(w, h, inFullscreen);
        pushCapped(shockwaves, {
            x: ep.x,
            y: ep.y,
            r: ep.baseR * 0.95,
            maxR: Math.min(w, h) * (0.34 + strength * 0.16),
            speed: 5.5 + strength * 4.0,
            drag: 0.968,
            alpha: clamp(0.22 + strength * 0.30, 0.18, 0.54),
            lineWidth: inFullscreen ? 1.25 : 2.0,
            isDrop: false,
            soft: true,
            chromatic: 0
        }, profile.maxShockwaves);

        const count = Math.max(2, Math.round((4 + strength * 6) * (profile === PERF_PROFILES.potato ? 0.5 : 1)));
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const spd = 2.0 + Math.random() * 4.5 * strength;
            const sx = ep.x + Math.cos(angle) * ep.baseR * (0.9 + Math.random() * 0.25);
            const sy = ep.y + Math.sin(angle) * ep.baseR * (0.9 + Math.random() * 0.25);
            pushCapped(sparks, {
                x: sx, y: sy, px: sx, py: sy,
                vx: Math.cos(angle) * spd,
                vy: Math.sin(angle) * spd - 0.6,
                drag: 0.945,
                gravity: -0.015,
                size: 1.0 + Math.random() * 1.1,
                life: 0.9,
                decay: 0.018 + Math.random() * 0.015,
                tier: 1
            }, profile.maxSparks);
        }
        coreFlash = Math.min(0.45, Math.max(coreFlash, strength * 0.28));
    }

    function triggerSnareCrack(rawStrength, w, h, inFullscreen) {
        const strength = clamp(rawStrength * bassIntensityMult, 0.2, 1.15);
        const ep = getEpicenter(w, h, inFullscreen);
        const count = Math.max(1, Math.round((2 + strength * 4) * (profile === PERF_PROFILES.potato ? 0.5 : 1)));
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const dist = ep.baseR * (0.98 + Math.random() * 0.75) + Math.random() * Math.min(w, h) * 0.12;
            pushCapped(fractures, {
                x: ep.x + Math.cos(angle) * dist,
                y: ep.y + Math.sin(angle) * dist,
                angle: angle + (Math.random() - 0.5) * 0.8,
                len: 20 + Math.random() * 54 * strength,
                life: 1,
                decay: 0.062 + Math.random() * 0.032,
                width: 1.0 + strength * 1.2
            }, profile.maxFractures);
        }
    }

    // =========================================================================
    // "GECE YAĞMURU" (NIGHT RAIN & STREET MIST) — 2-Call Batched Zero-Alloc
    // =========================================================================
    function drawNightRainAndMist(ctx, dtScale, w, h, t, accent, bright, hot, inFullscreen) {
        if (!rainEnabled) return;
        if (!rainDrops.length) initRainPool();
        if (!rainDrops.length) return;

        const activeCount = Math.max(8, Math.round(rainDrops.length * rainIntensityMult));
        const audioReactive = bassEnabled && syncSource !== "standby";
        const speedBoost = audioReactive ? (1 + subLevel * 0.26 + energyLevel * 0.18 + rainGust * 0.35) : 1.0;
        const slantRatio = 0.13 + Math.sin(t * 0.22) * 0.025 + (audioReactive ? rainGust * 0.09 : 0);
        const shiverAmp = audioReactive ? (rainShiver * (inFullscreen ? 2.6 : 2.0)) : 0;

        if (profile !== PERF_PROFILES.potato && !adaptiveThrottle) {
            const sprite = ensureGlowSprite(accent, bright, hot);
            const fogAlpha = clamp((0.055 + rainIntensityMult * 0.045 + (audioReactive ? bassLevel * 0.045 : 0)) * (inFullscreen ? 0.85 : 1.1), 0, 0.16);
            const driftA = Math.sin(t * 0.14) * w * 0.14;
            ctx.save();
            ctx.globalAlpha *= fogAlpha;
            ctx.drawImage(sprite, -w * 0.12 + driftA, h * 0.68, w * 1.24, h * 0.42);
            ctx.restore();
        }

        const visMult = (0.55 + rainIntensityMult * 0.65) * (inFullscreen ? 0.92 : 1.24);
        const lightLift = audioReactive ? (pianoPulse * 0.12 + beatPulse * 0.08) : 0;
        const farAlpha = clamp((0.12 + lightLift) * visMult, 0.06, 0.34);
        const nearAlpha = clamp((0.22 + lightLift * 1.3) * visMult, 0.10, 0.48);

        ctx.lineCap = "round";
        ctx.strokeStyle = `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, ${farAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.05;
        ctx.beginPath();

        for (let i = 0; i < activeCount; i++) {
            const d = rainDrops[i];
            if (d.near) continue;
            d.y += d.speed * speedBoost * dtScale;
            d.x += d.speed * slantRatio * speedBoost * dtScale;
            if (d.y > 1.06 || d.x > 1.10) {
                d.y = -0.06 - Math.random() * 0.08;
                d.x = Math.random() * 1.16 - 0.14;
            }
            const jx = shiverAmp > 0.05 ? Math.sin(t * 42 + d.phase) * shiverAmp * 0.6 : 0;
            const px = d.x * w + jx;
            const py = d.y * h;
            const len = d.len * (1 + (audioReactive ? beatPulse * 0.22 : 0));
            ctx.moveTo(px, py);
            ctx.lineTo(px + len * slantRatio, py + len);
        }
        ctx.stroke();

        ctx.strokeStyle = `rgba(${bright[0]}, ${bright[1]}, ${bright[2]}, ${nearAlpha.toFixed(3)})`;
        ctx.lineWidth = inFullscreen ? 1.3 : 1.45;
        ctx.beginPath();

        for (let i = 0; i < activeCount; i++) {
            const d = rainDrops[i];
            if (!d.near) continue;
            d.y += d.speed * speedBoost * dtScale;
            d.x += d.speed * slantRatio * speedBoost * dtScale;
            if (d.y >= d.groundY || d.x > 1.10) {
                if (d.y >= d.groundY && d.x > 0.02 && d.x < 0.98 && Math.random() < 0.28) {
                    spawnRainSplash(d.x, d.groundY, w, h, 0.6 + (audioReactive ? beatPulse * 0.6 : 0));
                }
                d.y = -0.08 - Math.random() * 0.10;
                d.x = Math.random() * 1.16 - 0.14;
            }
            const jx = shiverAmp > 0.05 ? Math.sin(t * 48 + d.phase) * shiverAmp : 0;
            const px = d.x * w + jx;
            const py = d.y * h;
            const len = d.len * (1 + (audioReactive ? beatPulse * 0.28 + rainGust * 0.18 : 0));
            ctx.moveTo(px, py);
            ctx.lineTo(px + len * slantRatio, py + len);
        }
        ctx.stroke();

        if (rainSplashes.length > 0) {
            ctx.lineWidth = 1.0;
            ctx.strokeStyle = `rgba(${bright[0]}, ${bright[1]}, ${bright[2]}, ${clamp(0.22 * visMult, 0.08, 0.38).toFixed(3)})`;
            ctx.beginPath();
            for (let i = rainSplashes.length - 1; i >= 0; i--) {
                const sp = rainSplashes[i];
                sp.r += sp.speed * dtScale;
                if (sp.r >= sp.maxR) {
                    swapRemove(rainSplashes, i);
                    continue;
                }
                ctx.moveTo(sp.x + sp.r, sp.y);
                ctx.ellipse(sp.x, sp.y, sp.r, sp.r * 0.23, 0, 0, Math.PI * 2);
            }
            ctx.stroke();
        }
    }

    function drawReactiveBackdrop(ctx, w, h, ep, accent, bright, hot, inFullscreen) {
        const sprite = ensureGlowSprite(accent, bright, hot);
        const pulse = (beatPulse * 0.65 + dropPulse * 0.85 + pianoPulse * 0.35 + subLevel * 0.40) * bassIntensityMult;
        const boost = (inFullscreen ? 0.92 : 1.28) * clamp(0.65 + bassIntensityMult * 0.35, 0.7, 1.35);

        const coreR = (ep.baseR * 1.55 + Math.max(w, h) * (0.22 + pulse * 0.22)) * (1 - chargeLevel * 0.16);
        const coreAlpha = clamp((0.05 + energyLevel * 0.14 + beatPulse * 0.22 + pianoPulse * 0.12 + coreFlash * 0.38) * boost, 0, 0.78);
        if (coreAlpha > 0.015) {
            ctx.save();
            ctx.globalAlpha *= coreAlpha;
            ctx.drawImage(sprite, ep.x - coreR, ep.y - coreR, coreR * 2, coreR * 2);
            ctx.restore();
        }

        if (chargeLevel > 0.06) {
            const r = ep.baseR * (2.1 - chargeLevel * 1.05);
            ctx.strokeStyle = `rgba(${hot[0]}, ${hot[1]}, ${hot[2]}, ${(chargeLevel * 0.42).toFixed(3)})`;
            ctx.lineWidth = 1.5 + chargeLevel * 1.8;
            ctx.beginPath();
            ctx.arc(ep.x, ep.y, Math.max(10, r), 0, Math.PI * 2);
            ctx.stroke();
        }

        if (profile.edgeGlow && !adaptiveThrottle) {
            const edgePower = clamp((beatPulse * 0.58 + dropPulse * 0.92 + pianoPulse * 0.24 + bassLevel * 0.18) * bassIntensityMult, 0, 1);
            if (edgePower > 0.06) {
                const alpha = clamp(edgePower * (inFullscreen ? 0.18 : 0.34), 0, 0.44);
                const band = Math.round(Math.min(w, h) * (inFullscreen ? 0.045 : 0.068) * (0.7 + edgePower * 0.5));
                ctx.save();
                ctx.globalAlpha *= alpha;
                ctx.drawImage(sprite, -w * 0.12, h - band * 1.9, w * 1.24, band * 3.8);
                ctx.drawImage(sprite, -w * 0.12, -band * 1.9, w * 1.24, band * 3.8);
                ctx.restore();
            }
        }
    }

    function drawFullscreenCoverCorona(ctx, ep, accent, bright, hot, t) {
        if (energyLevel < 0.015 && beatPulse < 0.015 && pianoPulse < 0.015) return;
        const segments = profile.coronaSegments;
        const baseR = ep.baseR * (1.03 + (beatPulse * 0.075 + dropPulse * 0.11 + pianoPulse * 0.03) * bassIntensityMult);

        ctx.beginPath();
        for (let i = 0; i <= segments; i++) {
            const idx = i % segments;
            const angle = (idx / segments) * Math.PI * 2 + t * 0.16;
            const bandIdx = Math.floor((idx / segments) * BAND_COUNT) % BAND_COUNT;
            const mirrorIdx = bandIdx < BAND_COUNT / 2 ? bandIdx : BAND_COUNT - 1 - bandIdx;
            const bVal = smoothBands[mirrorIdx] || 0;
            const spike = bVal * (24 + beatPulse * 30 + dropPulse * 42 + pianoPulse * 16) * bassIntensityMult;
            const r = baseR + spike;
            const px = ep.x + Math.cos(angle) * r;
            const py = ep.y + Math.sin(angle) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();

        const auraAlpha = clamp(0.14 + energyLevel * 0.22 + beatPulse * 0.34 + dropPulse * 0.32 + pianoPulse * 0.22, 0, 0.82);
        ctx.strokeStyle = `rgba(${hot[0]}, ${hot[1]}, ${hot[2]}, ${auraAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.5 + beatPulse * 2.0 + dropPulse * 2.2;
        ctx.stroke();
    }

    function drawShockwaves(ctx, dtScale, accent, bright, hot) {
        for (let i = shockwaves.length - 1; i >= 0; i--) {
            const sw = shockwaves[i];
            sw.r += sw.speed * dtScale;
            sw.speed *= Math.pow(sw.drag, dtScale);
            const progress = sw.r / sw.maxR;
            if (progress >= 1 || sw.speed < 0.35) {
                swapRemove(shockwaves, i);
                continue;
            }

            const fade = Math.pow(1 - progress, sw.soft ? 1.35 : 1.6);
            const a = sw.alpha * fade;

            if (sw.chromatic > 0 && fade > 0.24 && profile !== PERF_PROFILES.potato && !adaptiveThrottle) {
                const offset = sw.chromatic * (1 - progress * 0.5);
                ctx.beginPath();
                ctx.arc(sw.x - offset, sw.y, sw.r + offset * 0.5, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, ${(a * 0.40).toFixed(3)})`;
                ctx.lineWidth = Math.max(1, sw.lineWidth * 0.65);
                ctx.stroke();
            }

            if (!sw.soft && fade > 0.22 && profile !== PERF_PROFILES.potato && !adaptiveThrottle) {
                ctx.beginPath();
                ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(${bright[0]}, ${bright[1]}, ${bright[2]}, ${(a * 0.20).toFixed(3)})`;
                ctx.lineWidth = (sw.isDrop ? 10 : 6) * (1 - progress * 0.5);
                ctx.stroke();
            }

            ctx.beginPath();
            ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
            const col = sw.soft ? bright : hot;
            ctx.strokeStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${a.toFixed(3)})`;
            ctx.lineWidth = Math.max(1, sw.lineWidth * (1 - progress * 0.45));
            ctx.stroke();
        }
    }

    // Batched shatter rays (4 stroke calls max instead of up to 36)
    function drawShatterRays(ctx, dtScale, bright, hot) {
        if (!rays.length) return;
        for (let i = rays.length - 1; i >= 0; i--) {
            const r = rays[i];
            r.innerR += r.speed * dtScale;
            r.speed *= Math.pow(0.952, dtScale);
            r.life -= r.decay * dtScale;
            if (r.life <= 0) swapRemove(rays, i);
        }
        if (!rays.length) return;

        ctx.lineCap = "round";
        const passes = [
            { col: bright, hotFlag: false, hi: false, alpha: 0.24, width: 1.1 },
            { col: bright, hotFlag: false, hi: true, alpha: 0.56, width: 1.6 },
            { col: hot, hotFlag: true, hi: false, alpha: 0.30, width: 1.3 },
            { col: hot, hotFlag: true, hi: true, alpha: 0.68, width: 2.1 }
        ];
        for (let p = 0; p < passes.length; p++) {
            const pass = passes[p];
            let hasAny = false;
            ctx.beginPath();
            for (let i = 0; i < rays.length; i++) {
                const r = rays[i];
                if (r.hot !== pass.hotFlag || (r.life >= 0.48) !== pass.hi) continue;
                const cos = Math.cos(r.angle);
                const sin = Math.sin(r.angle);
                const x0 = r.x + cos * r.innerR;
                const y0 = r.y + sin * r.innerR;
                const len = r.length * (0.35 + r.life * 0.85);
                ctx.moveTo(x0, y0);
                ctx.lineTo(x0 + cos * len, y0 + sin * len);
                hasAny = true;
            }
            if (hasAny) {
                ctx.strokeStyle = `rgba(${pass.col[0]}, ${pass.col[1]}, ${pass.col[2]}, ${pass.alpha})`;
                ctx.lineWidth = pass.width;
                ctx.stroke();
            }
        }
    }

    // Batched snare fractures (2 stroke calls max instead of up to 24)
    function drawSnareFractures(ctx, dtScale, hot) {
        if (!fractures.length) return;
        for (let i = fractures.length - 1; i >= 0; i--) {
            const f = fractures[i];
            f.life -= f.decay * dtScale;
            if (f.life <= 0) swapRemove(fractures, i);
        }
        if (!fractures.length) return;

        ctx.lineCap = "round";
        for (let hi = 0; hi <= 1; hi++) {
            let hasAny = false;
            ctx.beginPath();
            for (let i = 0; i < fractures.length; i++) {
                const f = fractures[i];
                if ((f.life >= 0.45 ? 1 : 0) !== hi) continue;
                const half = f.len * 0.5 * (1.2 - f.life * 0.35);
                const dx = Math.cos(f.angle) * half;
                const dy = Math.sin(f.angle) * half;
                ctx.moveTo(f.x - dx, f.y - dy);
                ctx.lineTo(f.x + dx, f.y + dy);
                hasAny = true;
            }
            if (hasAny) {
                ctx.strokeStyle = `rgba(${hot[0]}, ${hot[1]}, ${hot[2]}, ${hi ? 0.68 : 0.28})`;
                ctx.lineWidth = hi ? 1.6 : 1.0;
                ctx.stroke();
            }
        }
    }

    // Batched ambient + sparks (max 6 stroke calls instead of up to 220!)
    function drawSparksAndAmbient(ctx, dtScale, w, h, t, playing, accent, bright, hot, inFullscreen) {
        const sizeBoost = inFullscreen ? 1 : 1.35;
        const driftMult = playing ? 0.65 + energyLevel * 2.0 + beatPulse * 2.4 + highLevel * 1.3 : 0.30;

        if (ambient.length > 0) {
            ctx.fillStyle = `rgba(${bright[0]}, ${bright[1]}, ${bright[2]}, ${(0.22 + highLevel * 0.28 + beatPulse * 0.16).toFixed(3)})`;
            ctx.beginPath();
            for (let i = 0; i < ambient.length; i++) {
                const p = ambient[i];
                p.x += (p.vx + Math.sin(t * 0.6 + p.phase) * 0.00007) * driftMult * dtScale;
                p.y += p.vy * driftMult * dtScale;
                if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
                if (p.x < -0.02) p.x = 1.02;
                if (p.x > 1.02) p.x = -0.02;
                const rad = p.size * sizeBoost * (0.85 + beatPulse * 0.32);
                const px = p.x * w;
                const py = p.y * h;
                ctx.moveTo(px + rad, py);
                ctx.arc(px, py, rad, 0, Math.PI * 2);
            }
            ctx.fill();
        }

        if (!sparks.length) return;
        for (let i = sparks.length - 1; i >= 0; i--) {
            const s = sparks[i];
            s.px = s.x;
            s.py = s.y;
            s.x += s.vx * dtScale;
            s.y += s.vy * dtScale;
            const d = Math.pow(s.drag, dtScale);
            s.vx *= d;
            s.vy = s.vy * d + s.gravity * dtScale;
            s.life -= s.decay * dtScale;
            if (s.life <= 0) swapRemove(sparks, i);
        }
        if (!sparks.length) return;

        ctx.lineCap = "round";
        // 5 visual buckets covering hot/bright/accent × high/mid/low life
        const buckets = [
            { col: accent, alpha: 0.26, lw: 1.25 * sizeBoost },
            { col: accent, alpha: 0.58, lw: 1.65 * sizeBoost },
            { col: bright, alpha: 0.44, lw: 1.50 * sizeBoost },
            { col: bright, alpha: 0.76, lw: 1.95 * sizeBoost },
            { col: hot, alpha: 0.88, lw: 2.35 * sizeBoost }
        ];

        for (let b = 0; b < buckets.length; b++) {
            const bk = buckets[b];
            let hasAny = false;
            ctx.beginPath();
            for (let i = 0; i < sparks.length; i++) {
                const s = sparks[i];
                let idx;
                if (s.tier === 2 && s.life > 0.50) idx = 4;
                else if (s.tier >= 1 && s.life > 0.55) idx = 3;
                else if (s.tier >= 1 && s.life > 0.30) idx = 2;
                else if (s.life > 0.42) idx = 1;
                else idx = 0;
                if (idx !== b) continue;
                ctx.moveTo(s.px, s.py);
                ctx.lineTo(s.x, s.y);
                hasAny = true;
            }
            if (hasAny) {
                ctx.strokeStyle = `rgba(${bk.col[0]}, ${bk.col[1]}, ${bk.col[2]}, ${bk.alpha})`;
                ctx.lineWidth = bk.lw;
                ctx.stroke();
            }
        }
    }

    // =========================================================================
    // MAIN 60FPS RENDER & SYNC LOOP
    // =========================================================================
    function drawFrame(now) {
        if (!isAnyLayerEnabled()) {
            rafId = 0;
            return;
        }
        rafId = requestAnimationFrame(drawFrame);

        if (isPageHidden) {
            lastFrameTime = 0;
            wsLive.kick = 0;
            wsLive.snare = 0;
            wsLive.piano = 0;
            wsLive.drop = 0;
            return;
        }

        const rawDt = lastFrameTime ? (now - lastFrameTime) : 16.67;
        lastFrameTime = now;

        // Periodically self-heal mainCanvas if Spotify React remounts .Root__top-container
        if (now - lastAttachCheckAt > 1500) {
            lastAttachCheckAt = now;
            ensureMainCanvasAttached();
        }

        // Watchdog: if WS/SSE stays silently dead > 3.8s, cleanly tear down & reconnect!
        if (bassEnabled && !loopbackActive && wsConnected && (now - wsLastPacketAt > WS_STALE_RECONNECT_MS)) {
            teardownBridge();
            bridgeAttemptIdx = 0;
            bridgeCycleFailures = 0;
            scheduleBridgeRetry(400);
        }

        if (rawDt > 260) {
            wsLive.kick = 0;
            wsLive.snare = 0;
            wsLive.piano = 0;
            wsLive.drop = 0;
            return;
        }

        const dtMs = clamp(rawDt, 4, 34);
        avgFrameMs = avgFrameMs * 0.92 + dtMs * 0.08;
        smoothFps = Math.round(1000 / Math.max(1, avgFrameMs));
        if (!adaptiveThrottle && avgFrameMs > 23.0) adaptiveThrottle = true;
        else if (adaptiveThrottle && avgFrameMs < 18.5) adaptiveThrottle = false;
        const dtScale = dtMs / 16.6667;
        const t = now / 1000;

        const introActive = Boolean(Sago.Intro?.isActive?.());
        introAttenuation = lerp(introAttenuation, introActive ? 0.05 : 1, clamp(0.14 * dtScale, 0, 1));

        const inFullscreen = Boolean(Sago.Fullscreen?.isOpen?.() && fsCanvas && fsCtx);
        const activeCanvas = inFullscreen ? fsCanvas : mainCanvas;
        const ctx = inFullscreen ? fsCtx : mainCtx;
        if (!activeCanvas || !ctx) return;

        if (lastTarget !== activeCanvas) {
            if (mainCtx && mainCanvas) mainCtx.clearRect(0, 0, mainW || mainCanvas.width, mainH || mainCanvas.height);
            if (fsCtx && fsCanvas) fsCtx.clearRect(0, 0, fsW || fsCanvas.width, fsH || fsCanvas.height);
            shockwaves.length = 0;
            sparks.length = 0;
            rays.length = 0;
            fractures.length = 0;
            rainSplashes.length = 0;
            lastTarget = activeCanvas;
            if (inFullscreen) refreshCoverCache();
        }

        let w = inFullscreen ? fsW : mainW;
        let h = inFullscreen ? fsH : mainH;
        if (w < 10 || h < 10) {
            const sized = sizeCanvas(activeCanvas, ctx, !inFullscreen);
            w = sized.w;
            h = sized.h;
            if (w < 10 || h < 10) return;
        }

        try {
            const playing = safeIsPlaying();
            const posSec = safeGetProgressSec();

            let frame = null;
            if (bassEnabled) {
                const wsFresh = wsConnected && (now - wsLastPacketAt < WS_FRESH_TIMEOUT_MS);
                if (wsFresh) {
                    setSyncSource("wasapi");
                    liveFrameObj.sub = wsLive.sub;
                    liveFrameObj.bass = wsLive.bass;
                    liveFrameObj.mid = wsLive.mid;
                    liveFrameObj.high = wsLive.high;
                    liveFrameObj.energy = wsLive.energy;
                    liveFrameObj.kick = wsLive.kick;
                    liveFrameObj.snare = wsLive.snare;
                    liveFrameObj.piano = wsLive.piano;
                    liveFrameObj.drop = wsLive.drop;
                    liveFrameObj.anticipation = 0;
                    liveFrameObj.bands = wsLive.bands;
                    frame = liveFrameObj;
                    wsLive.kick = 0;
                    wsLive.snare = 0;
                    wsLive.piano = 0;
                    wsLive.drop = 0;
                } else if (loopbackActive) {
                    setSyncSource("loopback");
                    frame = sampleLoopback(now);
                } else if (compiledTrack) {
                    setSyncSource("spotify");
                    frame = playing ? sampleSpotifyTimeline(posSec) : null;
                } else {
                    setSyncSource("standby");
                }
            } else {
                setSyncSource("standby");
            }

            // Accept live bridge/loopback audio even if Spicetify.Player.isPlaying() briefly lags during startup
            const hasLiveAudio = Boolean(frame && (playing || ((syncSource === "wasapi" || syncSource === "loopback") && (frame.energy > 0.015 || frame.kick > 0 || frame.piano > 0))));

            if (bassEnabled && hasLiveAudio) {
                const attackA = clamp(0.68 * dtScale, 0, 1);
                const decayA = clamp(0.18 * dtScale, 0, 1);
                subLevel = frame.sub > subLevel ? lerp(subLevel, frame.sub, attackA) : lerp(subLevel, frame.sub, decayA);
                bassLevel = frame.bass > bassLevel ? lerp(bassLevel, frame.bass, attackA) : lerp(bassLevel, frame.bass, decayA);
                midLevel = frame.mid > midLevel ? lerp(midLevel, frame.mid, attackA) : lerp(midLevel, frame.mid, decayA);
                highLevel = frame.high > highLevel ? lerp(highLevel, frame.high, attackA) : lerp(highLevel, frame.high, decayA);
                energyLevel = frame.energy > energyLevel ? lerp(energyLevel, frame.energy, 0.55) : lerp(energyLevel, frame.energy, 0.14);
                chargeLevel = lerp(chargeLevel, frame.anticipation || 0, 0.25);

                if (frame.bands && frame.bands.length) {
                    for (let i = 0; i < BAND_COUNT; i++) {
                        const target = clamp(Number(frame.bands[i]) || 0, 0, 1);
                        bands[i] = target;
                        smoothBands[i] = target > smoothBands[i]
                            ? lerp(smoothBands[i], target, clamp(0.62 * dtScale, 0, 1))
                            : lerp(smoothBands[i], target, clamp(0.20 * dtScale, 0, 1));
                    }
                }

                if (!introActive) {
                    if (frame.drop > 0.45 && now - lastDropAt > 1200) {
                        lastDropAt = now;
                        dropCount++;
                        dropPulse = 1;
                        beatPulse = 1;
                        triggerKickExplosion(frame.drop, w, h, inFullscreen, true, now);
                    } else if (frame.kick > 0.30) {
                        kickCount++;
                        beatPulse = Math.max(beatPulse, clamp(frame.kick * 1.02, 0.34, 1));
                        triggerKickExplosion(frame.kick, w, h, inFullscreen, false, now);
                    } else if (frame.piano > 0.20) {
                        pianoCount++;
                        pianoPulse = Math.max(pianoPulse, clamp(frame.piano, 0.22, 0.85));
                        triggerPianoRipple(frame.piano, w, h, inFullscreen);
                    }

                    if (frame.snare > 0.28) {
                        snarePulse = Math.max(snarePulse, frame.snare);
                        triggerSnareCrack(frame.snare, w, h, inFullscreen);
                    }
                }
            } else {
                const idleDecay = Math.pow(0.88, dtScale);
                subLevel *= idleDecay;
                bassLevel *= idleDecay;
                midLevel *= idleDecay;
                highLevel *= idleDecay;
                energyLevel *= idleDecay;
                chargeLevel *= idleDecay;
                for (let i = 0; i < BAND_COUNT; i++) {
                    bands[i] *= idleDecay;
                    smoothBands[i] *= idleDecay;
                }
            }

            beatPulse *= Math.pow(0.83, dtScale);
            dropPulse *= Math.pow(0.88, dtScale);
            snarePulse *= Math.pow(0.76, dtScale);
            pianoPulse *= Math.pow(0.86, dtScale);
            coreFlash *= Math.pow(0.81, dtScale);
            rainShiver *= Math.pow(0.80, dtScale);
            rainGust *= Math.pow(0.92, dtScale);
            if (beatPulse < 0.004) beatPulse = 0;
            if (dropPulse < 0.004) dropPulse = 0;
            if (pianoPulse < 0.004) pianoPulse = 0;
            if (coreFlash < 0.004) coreFlash = 0;
            if (rainShiver < 0.005) rainShiver = 0;
            if (rainGust < 0.005) rainGust = 0;

            if (shakePower > 0.01) {
                const amp = shakePower * 5.5;
                shakeX = (Math.random() - 0.5) * 2 * amp;
                shakeY = (Math.random() - 0.5) * 2 * amp;
                shakePower *= Math.pow(0.78, dtScale);
            } else {
                shakeX = 0;
                shakeY = 0;
                shakePower = 0;
            }

            const palette = Sago.Engine.getPalette();
            updateDerivedColors(palette.accent);
            const accent = cachedAccent;
            const bright = cachedBright;
            const hot = cachedHot;
            const ep = getEpicenter(w, h, inFullscreen);

            ctx.clearRect(0, 0, w, h);
            if (introAttenuation < 0.03) {
                consecutiveErrors = 0;
                return;
            }

            ctx.save();
            ctx.globalAlpha = introAttenuation;
            if (inFullscreen && (shakeX || shakeY)) {
                ctx.translate(shakeX, shakeY);
            }

            if (rainEnabled) {
                drawNightRainAndMist(ctx, dtScale, w, h, t, accent, bright, hot, inFullscreen);
            }

            if (bassEnabled) {
                drawReactiveBackdrop(ctx, w, h, ep, accent, bright, hot, inFullscreen);
                ctx.globalCompositeOperation = "lighter";
                if (inFullscreen) {
                    drawFullscreenCoverCorona(ctx, ep, accent, bright, hot, t);
                }
                drawShockwaves(ctx, dtScale, accent, bright, hot);
                drawShatterRays(ctx, dtScale, bright, hot);
                drawSnareFractures(ctx, dtScale, hot);
                drawSparksAndAmbient(ctx, dtScale, w, h, t, hasLiveAudio || playing, accent, bright, hot, inFullscreen);
            }

            ctx.restore();
            consecutiveErrors = 0;
        } catch (error) {
            consecutiveErrors++;
            if (consecutiveErrors === 1) {
                console.warn("[Sago UI] Visualizer frame error (retrying):", error);
            }
            if (consecutiveErrors >= 25) {
                console.warn("[Sago UI] Visualizer paused after repeated errors:", error);
                if (rafId) {
                    cancelAnimationFrame(rafId);
                    rafId = 0;
                }
            }
        }
    }

    function getTelemetry() {
        return {
            synced: bassEnabled && syncSource !== "standby",
            source: syncSource,
            transport: bridgeMode,
            intensityMult: bassIntensityMult,
            sub: subLevel,
            bass: bassLevel,
            mid: midLevel,
            high: highLevel,
            energy: energyLevel,
            beat: beatPulse,
            drop: dropPulse,
            piano: pianoPulse,
            snare: snarePulse,
            bands: smoothBands
        };
    }

    function getDebugStats() {
        return {
            fps: smoothFps,
            frameMs: Number(avgFrameMs.toFixed(2)),
            perfMode: Sago.Settings.get("perfMode"),
            source: syncSource,
            transport: bridgeMode || "none",
            db: wsLive.db,
            shockwaves: shockwaves.length,
            sparks: sparks.length,
            rays: rays.length,
            rain: rainEnabled ? Math.round(rainDrops.length * rainIntensityMult) : 0,
            counts: { kicks: kickCount, piano: pianoCount, drops: dropCount }
        };
    }

    function syncLayerStates() {
        const active = isAnyLayerEnabled();
        ensureMainCanvasAttached();
        if (mainCanvas) mainCanvas.classList.toggle("hidden", !active);
        if (fsCanvas) fsCanvas.classList.toggle("hidden", !active);

        if (bassEnabled) {
            bridgeCycleFailures = 0;
            if (!loopbackActive && !wsConnected) {
                bridgeAttemptIdx = 0;
                connectWsBridge();
            }
        } else {
            teardownBridge();
            if (loopbackActive) stopLoopback();
            shockwaves.length = 0;
            sparks.length = 0;
            rays.length = 0;
            fractures.length = 0;
            beatPulse = 0;
            dropPulse = 0;
            pianoPulse = 0;
            energyLevel = 0;
            setSyncSource("standby");
        }

        if (rainEnabled) {
            if (!rainDrops.length) initRainPool();
        } else {
            rainSplashes.length = 0;
            rainShiver = 0;
            rainGust = 0;
        }

        if (active) {
            consecutiveErrors = 0;
            resizeAll();
            lastFrameTime = 0;
            if (!rafId) rafId = requestAnimationFrame(drawFrame);
        } else {
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = 0;
            }
            if (mainCtx && mainCanvas) mainCtx.clearRect(0, 0, mainW || mainCanvas.width, mainH || mainCanvas.height);
            if (fsCtx && fsCanvas) fsCtx.clearRect(0, 0, fsW || fsCanvas.width, fsH || fsCanvas.height);
        }
    }

    function setEnabled(next) {
        bassEnabled = Boolean(next);
        syncLayerStates();
    }

    function attachFullscreenCanvas(cvs) {
        fsCanvas = cvs;
        fsCtx = cvs ? cvs.getContext("2d") : null;
        if (fsCanvas) {
            if (!rainDrops.length) initRainPool();
            if (!ambient.length) initAmbient();
            fsCanvas.classList.toggle("hidden", !isAnyLayerEnabled());
            sizeCanvas(fsCanvas, fsCtx, false);
        }
    }

    async function init() {
        bassEnabled = Boolean(Sago.Settings.get("bassTheme"));
        rainEnabled = Boolean(Sago.Settings.get("nightRain"));
        bassIntensityMult = (Number(Sago.Settings.get("bassIntensity")) || 100) / 100;
        rainIntensityMult = (Number(Sago.Settings.get("rainIntensity")) || 65) / 100;
        profile = PERF_PROFILES[Sago.Settings.get("perfMode")] || PERF_PROFILES.balanced;
        initAmbient();
        initRainPool();

        let container = document.querySelector(".Root__top-container");
        while (!container) {
            await new Promise(resolve => setTimeout(resolve, 100));
            container = document.querySelector(".Root__top-container");
        }

        mainCanvas = document.createElement("canvas");
        mainCanvas.id = "sago-visualizer";
        mainCtx = mainCanvas.getContext("2d");
        if (!mainCtx) return;

        container.prepend(mainCanvas);
        observedContainer = container;
        applyPerfProfile();

        window.addEventListener("resize", resizeAll);
        if (typeof ResizeObserver === "function") {
            resizeObserver = new ResizeObserver(resizeAll);
            resizeObserver.observe(container);
        }

        document.addEventListener("visibilitychange", () => {
            isPageHidden = Boolean(document.hidden);
            if (!isPageHidden) {
                lastFrameTime = 0;
                consecutiveErrors = 0;
                wsLive.kick = 0;
                wsLive.snare = 0;
                wsLive.piano = 0;
                wsLive.drop = 0;
                ensureMainCanvasAttached();
                resizeAll();
                if (isAnyLayerEnabled() && !rafId) {
                    rafId = requestAnimationFrame(drawFrame);
                }
                if (bassEnabled && !loopbackActive) {
                    nudgeBridgeReconnect(false);
                }
            }
        });

        window.addEventListener("focus", () => {
            if (isPageHidden) isPageHidden = Boolean(document.hidden);
            ensureMainCanvasAttached();
            if (isAnyLayerEnabled() && !rafId) {
                consecutiveErrors = 0;
                lastFrameTime = 0;
                rafId = requestAnimationFrame(drawFrame);
            }
            if (bassEnabled && !loopbackActive) {
                nudgeBridgeReconnect(false);
            }
        });

        Spicetify.Player.addEventListener("songchange", () => {
            setTimeout(() => loadTrackAnalysis(0), 80);
            if (bassEnabled && !loopbackActive) nudgeBridgeReconnect(false);
            if (isAnyLayerEnabled() && !rafId) {
                consecutiveErrors = 0;
                lastFrameTime = 0;
                rafId = requestAnimationFrame(drawFrame);
            }
        });

        Spicetify.Player.addEventListener("onplaypause", () => {
            if (safeIsPlaying() && bassEnabled && !loopbackActive) {
                nudgeBridgeReconnect(false);
            }
        });

        Sago.Settings.onChange((name, val) => {
            if (name === "bassTheme") {
                bassEnabled = Boolean(val);
                syncLayerStates();
            } else if (name === "nightRain") {
                rainEnabled = Boolean(val);
                syncLayerStates();
            } else if (name === "bassIntensity") {
                bassIntensityMult = (Number(val) || 100) / 100;
            } else if (name === "rainIntensity") {
                rainIntensityMult = (Number(val) || 65) / 100;
            } else if (name === "perfMode") {
                applyPerfProfile();
            } else if (name === "language") {
                notifyStatusListeners();
            }
        });

        loadTrackAnalysis(0);
        syncLayerStates();
        // Post-hydration safety pass after Spotify finishes initial layout
        setTimeout(() => {
            ensureMainCanvasAttached();
            resizeAll();
            if (isAnyLayerEnabled() && !rafId) {
                lastFrameTime = 0;
                rafId = requestAnimationFrame(drawFrame);
            }
            if (bassEnabled && !loopbackActive) nudgeBridgeReconnect(false);
        }, 700);
    }

    return {
        init,
        setEnabled,
        attachFullscreenCanvas,
        refreshCoverCache,
        nudgeBridgeReconnect,
        getTelemetry,
        getSyncStatus,
        getDebugStats,
        onStatusChange,
        toggleLoopback,
        compileTrackTimeline
    };
})();
