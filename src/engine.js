Sago.Engine = (() => {
    const PRESETS = {
        pesimist: {
            accent: [125, 125, 136],
            tint: [96, 96, 108],
            bg: [11, 11, 13],
            bgMid: [17, 17, 20],
            bgDeep: [7, 7, 8]
        },
        fogslate: {
            accent: [112, 128, 146],
            tint: [84, 98, 116],
            bg: [9, 11, 15],
            bgMid: [14, 18, 23],
            bgDeep: [6, 7, 10]
        },
        amberash: {
            accent: [142, 125, 108],
            tint: [110, 95, 80],
            bg: [13, 11, 10],
            bgMid: [20, 17, 15],
            bgDeep: [8, 7, 6]
        },
        crimsonmist: {
            accent: [138, 104, 110],
            tint: [106, 76, 82],
            bg: [13, 9, 11],
            bgMid: [20, 14, 17],
            bgDeep: [8, 6, 7]
        }
    };

    const DEFAULTS = PRESETS.pesimist;

    let current = clonePalette(DEFAULTS);
    let animFrame = 0;
    let syncToken = 0;
    let bootRetryTimer = 0;
    let sampleCanvas = null;
    let sampleCtx = null;

    function clonePalette(p) {
        return {
            accent: [...p.accent],
            tint: [...p.tint],
            bg: [...p.bg],
            bgMid: [...p.bgMid],
            bgDeep: [...p.bgDeep]
        };
    }

    function rgbToHsl(r, g, b) {
        r /= 255;
        g /= 255;
        b /= 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const delta = max - min;
        const l = (max + min) / 2;
        let h = 0;
        let s = 0;
        if (delta > 0) {
            s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
            if (max === r) h = (g - b) / delta + (g < b ? 6 : 0);
            else if (max === g) h = (b - r) / delta + 2;
            else h = (r - g) / delta + 4;
            h /= 6;
        }
        return [h, s, l];
    }

    function hslToRgb(h, s, l) {
        if (s === 0) {
            const v = Math.round(l * 255);
            return [v, v, v];
        }
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        const channel = t => {
            t = ((t % 1) + 1) % 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        };
        return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)].map(v => Math.round(v * 255));
    }

    function muted(rgb, saturationCap, lightness) {
        const [h, s] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
        return hslToRgb(h, Math.min(s, saturationCap), lightness);
    }

    function buildPalette(rgb) {
        return {
            accent: muted(rgb, 0.24, 0.50),
            tint: muted(rgb, 0.20, 0.36),
            bg: muted(rgb, 0.12, 0.055),
            bgMid: muted(rgb, 0.14, 0.085),
            bgDeep: muted(rgb, 0.10, 0.032)
        };
    }

    function writeCss(palette) {
        const root = document.documentElement;
        root.style.setProperty("--sago-accent", `rgb(${palette.accent.join(", ")})`);
        root.style.setProperty("--sago-accent-rgb", palette.accent.join(", "));
        root.style.setProperty("--sago-tint-rgb", palette.tint.join(", "));
        root.style.setProperty("--sago-bg", `rgb(${palette.bg.join(", ")})`);
        root.style.setProperty("--sago-bg-mid", `rgb(${palette.bgMid.join(", ")})`);
        root.style.setProperty("--sago-bg-deep", `rgb(${palette.bgDeep.join(", ")})`);
    }

    function applySurfaceSettings() {
        const root = document.documentElement;
        const blurPx = Sago.Settings.get("blurPx");
        const perf = Sago.Settings.get("perfMode");
        root.style.setProperty("--sago-blur", `${blurPx}px`);
        root.classList.toggle("sago-zero-blur", blurPx <= 0);
        root.classList.toggle("sago-perf-potato", perf === "potato");
        root.classList.toggle("sago-perf-cinematic", perf === "cinematic");
    }

    function lerpTriple(from, to, t) {
        return [
            Math.round(from[0] + (to[0] - from[0]) * t),
            Math.round(from[1] + (to[1] - from[1]) * t),
            Math.round(from[2] + (to[2] - from[2]) * t)
        ];
    }

    function transitionTo(target, durationMs = 1800) {
        if (animFrame) cancelAnimationFrame(animFrame);
        const startPalette = clonePalette(current);
        const startTime = performance.now();
        let lastWrite = 0;

        function step(now) {
            const raw = Math.min(1, (now - startTime) / durationMs);
            if (raw < 1 && now - lastWrite < 66) {
                animFrame = requestAnimationFrame(step);
                return;
            }
            lastWrite = now;
            const eased = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
            current = {
                accent: lerpTriple(startPalette.accent, target.accent, eased),
                tint: lerpTriple(startPalette.tint, target.tint, eased),
                bg: lerpTriple(startPalette.bg, target.bg, eased),
                bgMid: lerpTriple(startPalette.bgMid, target.bgMid, eased),
                bgDeep: lerpTriple(startPalette.bgDeep, target.bgDeep, eased)
            };
            writeCss(current);
            if (raw < 1) {
                animFrame = requestAnimationFrame(step);
            } else {
                animFrame = 0;
            }
        }

        animFrame = requestAnimationFrame(step);
    }

    function applyPalette(rgb, durationMs = 1800) {
        const target = buildPalette(rgb);
        transitionTo(target, durationMs);
    }

    function applyClassicPreset(durationMs = 1200) {
        const key = Sago.Settings.get("classicPreset");
        const preset = PRESETS[key] || DEFAULTS;
        transitionTo(clonePalette(preset), durationMs);
    }

    function resetPalette() {
        transitionTo(clonePalette(DEFAULTS));
    }

    function getCoverUrl() {
        try {
            const metadata = Spicetify.Player?.data?.item?.metadata;
            const raw = metadata?.image_xlarge_url || metadata?.image_large_url || metadata?.image_url || "";
            return raw.startsWith("spotify:image:") ? raw.replace("spotify:image:", "https://i.scdn.co/image/") : raw;
        } catch (e) {
            return "";
        }
    }

    // Hue-histogram weighted extraction prevents complementary cover art from canceling into grey
    function computeDominantRgb(pixelData) {
        const BUCKETS = 18;
        const bWeight = new Float32Array(BUCKETS);
        const bR = new Float32Array(BUCKETS);
        const bG = new Float32Array(BUCKETS);
        const bB = new Float32Array(BUCKETS);

        let fallbackR = 0, fallbackG = 0, fallbackB = 0, fallbackW = 0;

        for (let i = 0; i < pixelData.length; i += 4) {
            const pr = pixelData[i];
            const pg = pixelData[i + 1];
            const pb = pixelData[i + 2];
            const pa = pixelData[i + 3];
            if (pa < 64) continue;

            const [h, sat, light] = rgbToHsl(pr, pg, pb);
            const midTone = 1 - Math.abs(light - 0.5) * 2;
            const fw = 0.25 + sat * 1.1 + midTone * 0.45;
            fallbackR += pr * fw;
            fallbackG += pg * fw;
            fallbackB += pb * fw;
            fallbackW += fw;

            if (sat >= 0.14 && light > 0.08 && light < 0.92) {
                const idx = Math.min(BUCKETS - 1, Math.floor(h * BUCKETS));
                const cw = (0.35 + sat * 1.8) * (0.4 + midTone * 0.6);
                bWeight[idx] += cw;
                bR[idx] += pr * cw;
                bG[idx] += pg * cw;
                bB[idx] += pb * cw;
            }
        }

        let bestIdx = -1;
        let bestScore = 0;
        for (let i = 0; i < BUCKETS; i++) {
            const prev = (i - 1 + BUCKETS) % BUCKETS;
            const next = (i + 1) % BUCKETS;
            const score = bWeight[i] + (bWeight[prev] + bWeight[next]) * 0.35;
            if (score > bestScore) {
                bestScore = score;
                bestIdx = i;
            }
        }

        if (bestIdx >= 0 && bWeight[bestIdx] > 4.5) {
            const w = bWeight[bestIdx];
            return [Math.round(bR[bestIdx] / w), Math.round(bG[bestIdx] / w), Math.round(bB[bestIdx] / w)];
        }

        return fallbackW > 0
            ? [Math.round(fallbackR / fallbackW), Math.round(fallbackG / fallbackW), Math.round(fallbackB / fallbackW)]
            : [125, 125, 136];
    }

    function extractDominantColor(src, token, done) {
        if (!src) return;
        const img = new Image();
        img.crossOrigin = "Anonymous";
        img.onload = () => {
            if (token !== syncToken) return;
            try {
                if (!sampleCanvas) {
                    sampleCanvas = document.createElement("canvas");
                    sampleCanvas.width = 16;
                    sampleCanvas.height = 16;
                    sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
                }
                if (!sampleCtx) {
                    resetPalette();
                    return;
                }
                sampleCtx.clearRect(0, 0, 16, 16);
                sampleCtx.drawImage(img, 0, 0, 16, 16);
                const data = sampleCtx.getImageData(0, 0, 16, 16).data;
                done(computeDominantRgb(data));
            } catch (error) {
                console.warn("[Sago UI] Cover pixel sample skipped:", error);
                resetPalette();
            }
        };
        img.onerror = () => {
            if (token === syncToken) resetPalette();
        };
        img.src = src;
    }

    function sync(durationMs = 1800, bootRetry = 0) {
        clearTimeout(bootRetryTimer);
        bootRetryTimer = 0;
        const token = ++syncToken;
        if (Sago.Settings.get("colorMode") === "classic") {
            applyClassicPreset(durationMs);
            return;
        }
        const cover = getCoverUrl();
        if (!cover) {
            if (bootRetry < 15) {
                bootRetryTimer = setTimeout(() => {
                    if (token === syncToken) sync(durationMs, bootRetry + 1);
                }, 250);
                return;
            }
            resetPalette();
            return;
        }
        extractDominantColor(cover, token, avg => applyPalette(avg, durationMs));
    }

    function getPalette() {
        return current;
    }

    function init() {
        applySurfaceSettings();
        writeCss(current);
        sync(900, 0);
        Spicetify.Player.addEventListener("songchange", () => sync(1800, 0));
        Sago.Settings.onChange(name => {
            if (name === "blurPx" || name === "perfMode") {
                applySurfaceSettings();
            } else if (name === "colorMode" || name === "classicPreset") {
                sync(1000, 0);
            }
        });
    }

    return { init, sync, getCoverUrl, getPalette, applyPalette, resetPalette, buildPalette, rgbToHsl, hslToRgb, computeDominantRgb };
})();
