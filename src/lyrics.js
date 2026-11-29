Sago.Lyrics = (() => {
    let lines = [];
    let isSynced = false;
    let status = "empty"; // "loading" | "ready" | "empty"
    let loadToken = 0;
    let trackVersion = 0;
    let lastIndex = -1;
    let unsyncedElapsedMs = 0;
    let lastTickTime = 0;
    let active = false;
    let tickTimer = 0;
    let loadedTrackUri = "";
    const listeners = [];

    function emitChange() {
        const snap = getSnapshot();
        listeners.forEach(fn => {
            try { fn(snap); } catch (e) {}
        });
    }

    function onChange(fn) {
        if (typeof fn === "function") listeners.push(fn);
    }

    function normalizeText(str) {
        return String(str || "")
            .toLowerCase()
            .replace(/\(.*?\)|\[.*?\]/g, "")
            .replace(/[^a-z0-9\u00c0-\u024f\u0400-\u04ff\u011e\u011f\u0130\u0131\u015e\u015f]+/g, " ")
            .trim();
    }

    function normalize(raw) {
        const sources = [
            raw?.lyrics?.lines,
            raw?.lines,
            raw?.data?.lyrics?.lines,
            raw?.data?.lines,
            raw?.body?.lyrics?.lines,
            raw?.body?.lines
        ];
        const source = sources.find(Array.isArray);
        if (!source) return [];

        let usesMsField = false;
        const parsed = source
            .map(line => {
                if (line?.startTimeMs !== undefined) usesMsField = true;
                return {
                    text: String(line?.words ?? line?.text ?? line?.line ?? "").trim(),
                    time: Number(line?.startTimeMs ?? line?.startTime ?? line?.time ?? 0)
                };
            })
            .filter(line => line.text && line.text !== "♪" && Number.isFinite(line.time))
            .sort((a, b) => a.time - b.time);

        if (!parsed.length) return [];

        const maxTime = parsed[parsed.length - 1].time;
        if (!usesMsField && maxTime > 0 && maxTime < 600) {
            parsed.forEach(line => { line.time *= 1000; });
        }
        return parsed;
    }

    function parseLrc(lrcText) {
        if (typeof lrcText !== "string" || !lrcText.trim()) return [];
        const result = [];
        const tagRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
        for (const rawLine of lrcText.split(/\r?\n/)) {
            const times = [];
            let match;
            tagRegex.lastIndex = 0;
            while ((match = tagRegex.exec(rawLine)) !== null) {
                const min = Number(match[1]);
                const sec = Number(match[2]);
                const msRaw = match[3] || "0";
                const ms = Number(msRaw.padEnd(3, "0").slice(0, 3));
                times.push((min * 60 + sec) * 1000 + ms);
            }
            const text = rawLine.replace(tagRegex, "").trim();
            if (!text) continue;
            for (const time of times) {
                result.push({ text, time });
            }
        }
        return result.sort((a, b) => a.time - b.time);
    }

    function parsePlain(plainText) {
        if (typeof plainText !== "string" || !plainText.trim()) return [];
        return plainText
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(Boolean)
            .map(text => ({ text, time: 0 }));
    }

    function pickBestLrcLibCandidate(list, title, artist, durationSec) {
        if (!Array.isArray(list) || !list.length) return null;
        const normTitle = normalizeText(title);
        const normArtist = normalizeText(artist);

        const scored = list
            .filter(entry => entry && (entry.syncedLyrics || entry.plainLyrics))
            .map(entry => {
                const dur = Number(entry.duration) || 0;
                const durDiff = durationSec > 0 && dur > 0 ? Math.abs(dur - durationSec) : 0;
                const eTitle = normalizeText(entry.trackName || entry.name);
                const eArtist = normalizeText(entry.artistName);
                const titleExact = Boolean(normTitle && eTitle === normTitle);
                const titleMatch = titleExact || Boolean(normTitle && (eTitle.includes(normTitle) || normTitle.includes(eTitle)));
                const artistMatch = Boolean(normArtist && (eArtist.includes(normArtist) || normArtist.includes(eArtist)));
                const durOk = durationSec <= 0 || dur <= 0 || durDiff <= 7;

                let score = 0;
                if (entry.syncedLyrics) score += 30;
                if (titleExact) score += 28;
                else if (titleMatch) score += 16;
                if (artistMatch) score += 24;
                if (durOk) score += Math.max(0, 20 - durDiff * 2.5);
                else score -= 45;

                return { entry, score, durOk, titleMatch, artistMatch };
            })
            .sort((a, b) => b.score - a.score);

        const best = scored[0];
        if (!best) return null;
        if (!best.durOk && !best.artistMatch) return null;
        if (best.score < 20) return null;
        return best.entry;
    }

    async function probeCosmosColorLyrics(trackId) {
        const cosmos = Spicetify.CosmosAsync || (typeof CosmosAsync !== "undefined" ? CosmosAsync : null);
        if (!cosmos || typeof cosmos.get !== "function") return [];
        const url = `https://spclient.wg.spotify.com/color-lyrics/v2/track/${trackId}?format=json&vocalRemoval=false&market=from_token`;
        try {
            const response = await cosmos.get(url);
            return normalize(response?.body ?? response);
        } catch (error) {
            return [];
        }
    }

    async function probePlatform(uri) {
        const api = Spicetify.Platform?.LyricsAPI;
        if (!api) return [];
        for (const name of ["getLyrics", "get", "fetchLyrics"]) {
            if (typeof api[name] !== "function") continue;
            for (const arg of [uri, { uri }]) {
                try {
                    const found = normalize(await api[name].call(api, arg));
                    if (found.length) return found;
                } catch (error) {}
            }
        }
        return [];
    }

    async function probeGraphQL(uri) {
        const graph = Spicetify.GraphQL;
        if (typeof graph?.Request !== "function" || !graph.Definitions) return [];
        const key = Object.keys(graph.Definitions).find(name => /lyric/i.test(name));
        if (!key) return [];
        const definition = graph.Definitions[key];
        for (const variables of [{ uri }, { trackUri: uri }]) {
            try {
                const found = normalize(await graph.Request(definition, variables));
                if (found.length) return found;
            } catch (error) {}
        }
        return [];
    }

    function getTrackMeta() {
        try {
            const item = Spicetify.Player?.data?.item;
            const meta = item?.metadata || {};
            const title = item?.name || meta.title || "";
            const artist = item?.artists?.[0]?.name || meta.artist_name || "";
            const album = item?.album?.name || meta.album_title || "";
            const durationMs = Spicetify.Player?.getDuration?.() || Number(meta.duration) || 0;
            return {
                title: title.trim(),
                artist: artist.trim(),
                album: album.trim(),
                durationSec: durationMs > 0 ? Math.round(durationMs / 1000) : 0
            };
        } catch (e) {
            return { title: "", artist: "", album: "", durationSec: 0 };
        }
    }

    async function probeLrcLib() {
        const { title, artist, album, durationSec } = getTrackMeta();
        if (!title || !artist) return [];
        try {
            const params = new URLSearchParams({
                track_name: title,
                artist_name: artist
            });
            if (album) params.set("album_name", album);
            if (durationSec > 0) params.set("duration", String(durationSec));

            let response = await fetch(`https://lrclib.net/api/get?${params.toString()}`);
            let data = response.ok ? await response.json() : null;

            if (!data || (!data.syncedLyrics && !data.plainLyrics)) {
                const searchParams = new URLSearchParams({ q: `${artist} ${title}` });
                response = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`);
                if (response.ok) {
                    const list = await response.json();
                    data = pickBestLrcLibCandidate(list, title, artist, durationSec);
                }
            }

            if (!data) return [];
            const synced = parseLrc(data.syncedLyrics);
            if (synced.length) return synced;
            return parsePlain(data.plainLyrics);
        } catch (error) {
            return [];
        }
    }

    async function resolve(uri, trackId) {
        const attempts = [
            ["CosmosAsync color-lyrics", () => probeCosmosColorLyrics(trackId)],
            ["Platform.LyricsAPI", () => probePlatform(uri)],
            ["GraphQL lyrics", () => probeGraphQL(uri)],
            ["LRCLIB", () => probeLrcLib()]
        ];
        for (const [name, run] of attempts) {
            const found = await run();
            if (found.length) {
                console.info(`[Sago UI] Lyrics source: ${name} (${found.length} lines)`);
                return found;
            }
        }
        return [];
    }

    function resetState(nextStatus) {
        status = nextStatus;
        lines = [];
        isSynced = false;
        lastIndex = -1;
        unsyncedElapsedMs = 0;
        trackVersion++;
        emitChange();
    }

    function getCurrentUri() {
        try {
            const item = Spicetify.Player?.data?.item;
            return item?.uri || item?.metadata?.uri || "";
        } catch (e) {
            return "";
        }
    }

    function tick() {
        const now = performance.now();
        const dt = lastTickTime ? Math.min(1000, Math.max(0, now - lastTickTime)) : 0;
        lastTickTime = now;

        if (!active || status !== "ready" || !lines.length) return;
        let playing = true;
        let posMs = 0;
        let durMs = 0;
        try {
            playing = typeof Spicetify.Player?.isPlaying === "function" ? Boolean(Spicetify.Player.isPlaying()) : true;
            posMs = Spicetify.Player?.getProgress?.() || 0;
            durMs = Spicetify.Player?.getDuration?.() || 0;
        } catch (e) {}

        let nextIdx = lastIndex;
        if (isSynced) {
            const positionMs = posMs + 90; // slight 90ms visual lead for crisp vocal lock
            let lo = 0;
            let hi = lines.length - 1;
            let idx = 0;
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (lines[mid].time <= positionMs) {
                    idx = mid;
                    lo = mid + 1;
                } else {
                    hi = mid - 1;
                }
            }
            nextIdx = idx;
        } else if (durMs > 1000 && posMs >= 0) {
            const ratio = Math.min(0.9999, Math.max(0, posMs / durMs));
            nextIdx = Math.floor(ratio * lines.length);
        } else {
            if (playing) unsyncedElapsedMs += dt;
            nextIdx = Math.floor(unsyncedElapsedMs / 6500) % lines.length;
        }

        if (nextIdx !== lastIndex) {
            lastIndex = nextIdx;
            emitChange();
        }
    }

    function seekToLine(index) {
        if (status !== "ready" || !isSynced) return false;
        const line = lines[index];
        if (!line || !Number.isFinite(line.time)) return false;
        try {
            const targetMs = Math.max(0, line.time);
            const durMs = Spicetify.Player.getDuration?.() || 0;
            if (durMs > 0) {
                const pct = Math.min(0.999, Math.max(0, targetMs / durMs));
                Spicetify.Player.seek?.(pct);
            } else {
                Spicetify.Player.seek?.(Math.max(2, Math.round(targetMs)));
            }
            lastIndex = index;
            emitChange();
            return true;
        } catch (e) {
            return false;
        }
    }

    function getSnapshot() {
        return {
            version: trackVersion,
            status,
            isSynced,
            lines,
            activeIndex: lastIndex
        };
    }

    function getActiveState() {
        if (status !== "ready" || lastIndex < 0 || !lines[lastIndex]) {
            return { current: "", next: "" };
        }
        return {
            current: lines[lastIndex].text,
            next: lines[lastIndex + 1]?.text || ""
        };
    }

    async function load(force = false) {
        if (!active && !force) return;
        const uri = getCurrentUri();
        const trackId = typeof uri === "string" ? uri.split(":").pop() : "";
        if (!trackId) {
            loadedTrackUri = "";
            resetState("empty");
            return;
        }
        if (!force && uri === loadedTrackUri && status === "ready") {
            tick();
            return;
        }

        const current = ++loadToken;
        loadedTrackUri = uri;
        resetState("loading");
        try {
            const found = await resolve(uri, trackId);
            if (current !== loadToken) return;
            if (!found.length) {
                resetState("empty");
                return;
            }
            lines = found;
            isSynced = lines.some(line => line.time > 0);
            lastIndex = -1;
            unsyncedElapsedMs = 0;
            lastTickTime = performance.now();
            status = "ready";
            trackVersion++;
            tick();
            if (lastIndex === -1 && lines.length) {
                lastIndex = 0;
                emitChange();
            }
        } catch (error) {
            if (current === loadToken) resetState("empty");
        }
    }

    function setActive(nextActive) {
        const next = Boolean(nextActive);
        if (active === next) {
            if (active && loadedTrackUri !== getCurrentUri()) load(false);
            return;
        }
        active = next;
        if (active) {
            lastTickTime = performance.now();
            clearInterval(tickTimer);
            tickTimer = setInterval(tick, 120);
            if (loadedTrackUri !== getCurrentUri() || status === "empty") {
                load(false);
            } else {
                tick();
            }
        } else {
            clearInterval(tickTimer);
            tickTimer = 0;
        }
    }

    function init() {
        Spicetify.Player.addEventListener("songchange", () => {
            loadedTrackUri = "";
            if (active) {
                load(true);
            } else {
                loadToken++;
                resetState("empty");
            }
        });
        Spicetify.Player.addEventListener("onplaypause", () => {
            if (active) tick();
        });
    }

    return {
        init,
        load,
        setActive,
        getActiveState,
        getSnapshot,
        seekToLine,
        onChange,
        parseLrc,
        normalize,
        pickBestLrcLibCandidate
    };
})();
