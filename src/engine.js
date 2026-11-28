Sago.Engine = (() => {
    const DEFAULTS = {
        accent: [125, 125, 136],
        tint: [96, 96, 108],
        bg: [11, 11, 13],
        bgMid: [17, 17, 20],
        bgDeep: [7, 7, 8]
    };

    let current = clonePalette(DEFAULTS);
    let animFrame = 0;
    let syncToken = 0;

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

    function applyPalette(rgb) {
        const target = buildPalette(rgb);
        transitionTo(target);
        console.info("[Sago UI] Cover palette:", `rgb(${target.accent.join(", ")})`);
    }

    function resetPalette() {
        transitionTo(clonePalette(DEFAULTS));
        console.info("[Sago UI] Reset to default palette.");
    }

    function getCoverUrl() {
        const metadata = Spicetify.Player.data?.item?.metadata;
        const raw = metadata?.image_xlarge_url || metadata?.image_large_url || metadata?.image_url || "";
        return raw.startsWith("spotify:image:") ? raw.replace("spotify:image:", "https://i.scdn.co/image/") : raw;
    }

    function extractDominantColor(src, token, done) {
        if (!src) return;
        const img = new Image();
        img.crossOrigin = "Anonymous";
        img.onload = () => {
            if (token !== syncToken) return;
            try {
                const canvas = document.createElement("canvas");
                canvas.width = 16;
                canvas.height = 16;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(img, 0, 0, 16, 16);
                const data = ctx.getImageData(0, 0, 16, 16).data;
                let r = 0, g = 0, b = 0, weightSum = 0;
                for (let i = 0; i < data.length; i += 4) {
                    const pr = data[i], pg = data[i + 1], pb = data[i + 2];
                    const [, sat, light] = rgbToHsl(pr, pg, pb);
                    const w = 0.25 + sat * 1.4 + (1 - Math.abs(light - 0.5) * 2) * 0.5;
                    r += pr * w;
                    g += pg * w;
                    b += pb * w;
                    weightSum += w;
                }
                const avg = weightSum > 0
                    ? [Math.round(r / weightSum), Math.round(g / weightSum), Math.round(b / weightSum)]
                    : [125, 125, 136];
                done(avg);
            } catch (error) {
                console.warn("[Sago UI] Could not sample cover pixels:", error);
                resetPalette();
            }
        };
        img.onerror = () => {
            if (token === syncToken) resetPalette();
        };
        img.src = src;
    }

    function sync() {
        const token = ++syncToken;
        const cover = getCoverUrl();
        if (!cover) return resetPalette();
        extractDominantColor(cover, token, applyPalette);
    }

    function getPalette() {
        return current;
    }

    function init() {
        writeCss(current);
        sync();
        Spicetify.Player.addEventListener("songchange", sync);
    }

    return { init, sync, getCoverUrl, getPalette, applyPalette, resetPalette };
})();
