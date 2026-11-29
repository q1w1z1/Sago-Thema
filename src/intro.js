Sago.Intro = (() => {
    const KINETIC_LINE_COUNT = 6;
    const SCRAMBLE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const LEAVE_MS = 850;

    const MICRO_SLOTS = [
        { top: "6%", left: "6%" },
        { top: "6%", right: "6%" },
        { top: "14%", left: "16%" },
        { top: "14%", right: "14%" },
        { top: "50%", left: "4%" },
        { top: "50%", right: "4%" },
        { top: "84%", left: "8%" },
        { top: "84%", right: "8%" },
        { top: "91%", left: "26%" },
        { top: "91%", right: "26%" }
    ];

    let overlay = null;
    let bgEl = null;
    let kineticEl = null;
    let kineticLines = [];
    let microEl = null;
    let microItems = [];
    let coverEl = null;
    let kickerEl = null;
    let titleEl = null;
    let artistEl = null;
    let metaEl = null;

    let lastTrackUri = "";
    let playToken = 0;
    let isPlayingIntro = false;
    let timers = [];
    let scrambleTasks = [];
    let scrambleRaf = 0;
    let lastScrambleFrame = 0;

    function clearTimers() {
        timers.forEach(id => clearTimeout(id));
        timers = [];
        scrambleTasks = [];
        if (scrambleRaf) {
            cancelAnimationFrame(scrambleRaf);
            scrambleRaf = 0;
        }
    }

    function schedule(fn, ms) {
        const id = setTimeout(fn, ms);
        timers.push(id);
        return id;
    }

    function escapeCssUrl(url) {
        return String(url || "").replace(/["\\\r\n]/g, "");
    }

    function formatMs(ms) {
        if (!ms || !Number.isFinite(ms)) return "";
        const sec = Math.max(0, Math.floor(ms / 1000));
        return `${Math.floor(sec / 60)}:${sec % 60 < 10 ? "0" : ""}${sec % 60}`;
    }

    function trimText(text, max) {
        const clean = String(text || "").trim();
        return clean.length > max ? clean.slice(0, max - 1).trimEnd() + "…" : clean;
    }

    function buildSlicedRow(container, text, baseDelaySec, stepSec) {
        container.innerHTML = "";
        const words = trimText(text, 48).split(/\s+/).filter(Boolean);
        let charIndex = 0;
        words.forEach(word => {
            const wordSpan = document.createElement("span");
            wordSpan.className = "sago-word";
            Array.from(word).forEach(ch => {
                const span = document.createElement("span");
                span.className = "sago-char";
                span.textContent = ch;
                span.style.setProperty("--char-delay", `${(baseDelaySec + charIndex * stepSec).toFixed(3)}s`);
                wordSpan.appendChild(span);
                charIndex++;
            });
            container.appendChild(wordSpan);
        });
    }

    function tickScrambles(now) {
        if (!scrambleTasks.length) {
            scrambleRaf = 0;
            return;
        }
        scrambleRaf = requestAnimationFrame(tickScrambles);
        if (now - lastScrambleFrame < 55) return;
        lastScrambleFrame = now;

        let activeCount = 0;
        for (let t = 0; t < scrambleTasks.length; t++) {
            const task = scrambleTasks[t];
            if (task.done) continue;
            if (now < task.start) {
                activeCount++;
                continue;
            }
            const progress = Math.min(1, (now - task.start) / task.duration);
            const revealed = Math.floor(progress * task.text.length);
            let out = "";
            for (let i = 0; i < task.text.length; i++) {
                const c = task.text[i];
                if (c === " " || c === "/" || c === ":" || i < revealed) {
                    out += c;
                } else {
                    out += SCRAMBLE_CHARS[(Math.floor(now / 55) + i * 7 + t * 3) % SCRAMBLE_CHARS.length];
                }
            }
            task.el.textContent = out;
            if (progress >= 1) {
                task.el.textContent = task.text;
                task.done = true;
            } else {
                activeCount++;
            }
        }
        if (activeCount === 0) {
            scrambleTasks = [];
            cancelAnimationFrame(scrambleRaf);
            scrambleRaf = 0;
        }
    }

    function queueScrambles(labels, token) {
        const isPotato = Sago.Settings.get("perfMode") === "potato";
        const baseNow = performance.now();
        scrambleTasks = [];
        microItems.forEach((el, idx) => {
            const text = String(labels[idx] || "");
            const delayMs = 120 + idx * 65;
            el.classList.remove("sweep-in", "sweep-out");
            el.textContent = text;
            if (!isPotato) {
                scrambleTasks.push({
                    el,
                    text,
                    start: baseNow + delayMs,
                    duration: 600,
                    done: false
                });
            }
            schedule(() => {
                if (token !== playToken) return;
                el.classList.add("sweep-in");
                schedule(() => {
                    if (token !== playToken) return;
                    el.classList.remove("sweep-in");
                    el.classList.add("sweep-out");
                    schedule(() => el.classList.remove("sweep-out"), 620);
                }, 650);
            }, delayMs);
        });
        if (!isPotato) {
            lastScrambleFrame = 0;
            scrambleRaf = requestAnimationFrame(tickScrambles);
        }
    }

    function getTrackInfo() {
        try {
            const item = Spicetify.Player?.data?.item;
            if (!item) return null;
            const meta = item.metadata || {};
            const uri = item.uri || meta.uri || "";
            const title = item.name || meta.title || "";
            const artist = item.artists?.map(a => a.name).join(", ") || meta.artist_name || "";
            const album = item.album?.name || meta.album_title || "";
            const duration = formatMs(Spicetify.Player?.getDuration?.() || Number(meta.duration) || 0);
            const cover = Sago.Engine.getCoverUrl();
            if (!title) return null;
            return { uri, title, artist, album, duration, cover };
        } catch (e) {
            return null;
        }
    }

    function preloadImage(src) {
        return new Promise(resolve => {
            if (!src) return resolve();
            const img = new Image();
            let settled = false;
            const finish = () => {
                if (settled) return;
                settled = true;
                resolve();
            };
            img.onload = () => {
                if (typeof img.decode === "function") {
                    img.decode().then(finish, finish);
                } else {
                    finish();
                }
            };
            img.onerror = finish;
            img.src = src;
            setTimeout(finish, 320);
        });
    }

    function isActive() {
        return isPlayingIntro;
    }

    function setSurfaceState(active) {
        const root = document.querySelector(".Root__top-container");
        if (root) root.classList.toggle("sago-intro-active", active);
        const fsOverlay = document.getElementById("sago-fs-overlay");
        if (fsOverlay) fsOverlay.classList.toggle("sago-intro-active", active);
    }

    function cancel() {
        playToken++;
        isPlayingIntro = false;
        clearTimers();
        setSurfaceState(false);
        if (overlay) {
            overlay.classList.remove("active", "play", "leaving");
        }
    }

    async function play(force = false) {
        if (!overlay) return;
        if (!force && !Sago.Settings.get("trackIntro")) return;

        const info = getTrackInfo();
        if (!info) return;
        if (!force && info.uri && info.uri === lastTrackUri) return;
        if (info.uri) lastTrackUri = info.uri;

        const durSec = Number(Sago.Settings.get("introDuration")) || 4.4;
        const totalMs = Math.max(2400, Math.min(7500, Math.round(durSec * 1000)));
        const holdMs = Math.max(1550, totalMs - LEAVE_MS);
        const animDurSec = Math.max(2.1, (totalMs - 150) / 1000);

        const token = ++playToken;
        clearTimers();

        await preloadImage(info.cover);
        if (token !== playToken) return;

        isPlayingIntro = true;
        overlay.classList.remove("active", "play", "leaving");
        overlay.style.setProperty("--sago-intro-dur", `${animDurSec.toFixed(2)}s`);

        if (info.cover) {
            bgEl.style.backgroundImage = `url("${escapeCssUrl(info.cover)}")`;
            coverEl.src = info.cover;
            coverEl.style.visibility = "visible";
        } else {
            bgEl.style.backgroundImage = "none";
            coverEl.style.visibility = "hidden";
        }

        const t = Sago.Settings.t;
        const locale = Sago.Settings.get("language") === "tr" ? "tr-TR" : "en-US";
        const kineticWord = trimText(info.title, 18).toLocaleUpperCase(locale);
        const artistWord = trimText(info.artist || info.title, 18).toLocaleUpperCase(locale);
        kineticLines.forEach((line, idx) => {
            const word = idx % 2 === 0 ? kineticWord : artistWord;
            line.textContent = `${word}  ${word}  ${word}`;
            line.style.setProperty("--line-delay", `${(idx * 0.055).toFixed(3)}s`);
        });

        if (kickerEl) kickerEl.textContent = t("introKicker");
        buildSlicedRow(titleEl, info.title, 0.12, 0.024);
        buildSlicedRow(artistEl, info.artist || "—", 0.28, 0.020);
        metaEl.textContent = [trimText(info.album, 36), info.duration].filter(Boolean).join("  ·  ");

        const microLabels = [
            t("introMicro1"),
            info.duration ? `${t("introDurPrefix")} ${info.duration}` : t("introLiveStream"),
            t("introMicro3"),
            trimText(info.artist, 22) || t("introMicro4Fallback"),
            t("introMicro5"),
            t("introMicro6"),
            trimText(info.album, 24) || t("introMicro7Fallback"),
            t("introMicro8"),
            t("introMicro9"),
            t("introMicro10")
        ];

        queueScrambles(microLabels, token);

        void overlay.offsetWidth;

        setSurfaceState(true);
        overlay.classList.add("active");

        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if (token !== playToken) return;
                overlay.classList.add("play");
            });
        });

        schedule(() => {
            if (token !== playToken) return;
            overlay.classList.add("leaving");
            setSurfaceState(false);
        }, holdMs);

        schedule(() => {
            if (token !== playToken) return;
            isPlayingIntro = false;
            overlay.classList.remove("active", "play", "leaving");
        }, holdMs + LEAVE_MS);
    }

    function onSongChange() {
        schedule(() => play(false), 120);
    }

    function buildDom() {
        overlay = document.createElement("div");
        overlay.id = "sago-intro";
        overlay.setAttribute("aria-hidden", "true");

        bgEl = document.createElement("div");
        bgEl.id = "sago-intro-bg";

        const flare = document.createElement("div");
        flare.id = "sago-intro-flare";

        const vignette = document.createElement("div");
        vignette.id = "sago-intro-vignette";

        kineticEl = document.createElement("div");
        kineticEl.id = "sago-intro-kinetic";
        for (let i = 0; i < KINETIC_LINE_COUNT; i++) {
            const line = document.createElement("div");
            line.className = `sago-kinetic-line ${i % 2 === 0 ? "odd" : "even"}`;
            kineticEl.appendChild(line);
            kineticLines.push(line);
        }

        microEl = document.createElement("div");
        microEl.id = "sago-intro-micro";
        MICRO_SLOTS.forEach(pos => {
            const item = document.createElement("div");
            item.className = "sago-micro-item";
            Object.entries(pos).forEach(([k, v]) => { item.style[k] = v; });
            microEl.appendChild(item);
            microItems.push(item);
        });

        const stage = document.createElement("div");
        stage.id = "sago-intro-stage";
        stage.innerHTML = `
            <div id="sago-intro-cover-wrap"><img id="sago-intro-cover" src="" alt=""></div>
            <div id="sago-intro-text">
                <div id="sago-intro-kicker"></div>
                <div id="sago-intro-title" class="sago-sliced-row"></div>
                <div id="sago-intro-artist" class="sago-sliced-row"></div>
                <div id="sago-intro-rule"></div>
                <div id="sago-intro-meta"></div>
            </div>
        `;

        overlay.appendChild(bgEl);
        overlay.appendChild(flare);
        overlay.appendChild(vignette);
        overlay.appendChild(kineticEl);
        overlay.appendChild(microEl);
        overlay.appendChild(stage);
        document.body.appendChild(overlay);

        coverEl = overlay.querySelector("#sago-intro-cover");
        kickerEl = overlay.querySelector("#sago-intro-kicker");
        titleEl = overlay.querySelector("#sago-intro-title");
        artistEl = overlay.querySelector("#sago-intro-artist");
        metaEl = overlay.querySelector("#sago-intro-meta");
    }

    function init() {
        buildDom();
        const initialUri = Spicetify.Player?.data?.item?.uri || Spicetify.Player?.data?.item?.metadata?.uri || "";
        lastTrackUri = initialUri;
        Spicetify.Player.addEventListener("songchange", onSongChange);
        Sago.Settings.onChange((name, val) => {
            if (name === "trackIntro" && !val) cancel();
        });
    }

    return { init, play, cancel, isActive };
})();
