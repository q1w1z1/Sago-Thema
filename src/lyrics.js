Sago.Lyrics = (() => {
    let lines = [];
    let isSynced = false;
    let enabled = false;
    let loadToken = 0;
    let lastIndex = -1;
    let unsyncedElapsedMs = 0;
    let lastTickTime = 0;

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
        const parsed = source
            .map(line => ({
                text: String(line?.words ?? line?.text ?? line?.line ?? "").trim(),
                time: Number(line?.startTimeMs ?? line?.startTime ?? line?.time ?? 0)
            }))
            .filter(line => line.text && Number.isFinite(line.time))
            .sort((a, b) => a.time - b.time);

        if (!parsed.length) return [];

        const maxTime = parsed[parsed.length - 1].time;
        if (maxTime > 0 && maxTime < 600) {
            parsed.forEach(line => { line.time *= 1000; });
        }
        return parsed;
    }

    function parseLrc(lrcText) {
        if (typeof lrcText !== "string" || !lrcText.trim()) return [];
        const result = [];
        const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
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
        const item = Spicetify.Player.data?.item;
        const meta = item?.metadata || {};
        const title = item?.name || meta.title || "";
        const artist = item?.artists?.[0]?.name || meta.artist_name || "";
        const album = item?.album?.name || meta.album_title || "";
        const durationMs = Spicetify.Player.getDuration?.() || Number(meta.duration) || 0;
        return {
            title: title.trim(),
            artist: artist.trim(),
            album: album.trim(),
            durationSec: durationMs > 0 ? Math.round(durationMs / 1000) : 0
        };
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
                    if (Array.isArray(list) && list.length) {
                        data = list.find(entry => entry.syncedLyrics) || list.find(entry => entry.plainLyrics) || null;
                    }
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

    function clear() {
        enabled = false;
        lines = [];
        isSynced = false;
        lastIndex = -1;
        unsyncedElapsedMs = 0;
    }

    function tick() {
        const now = performance.now();
        const dt = lastTickTime ? now - lastTickTime : 0;
        lastTickTime = now;

        if (!enabled || !lines.length) return;
        const playing = typeof Spicetify.Player.isPlaying === "function" ? Spicetify.Player.isPlaying() : true;
        if (!playing && lastIndex !== -1) return;

        if (isSynced) {
            const positionMs = Spicetify.Player.getProgress?.() || 0;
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
            lastIndex = idx;
        } else {
            if (playing) unsyncedElapsedMs += dt;
            lastIndex = Math.floor(unsyncedElapsedMs / 6500) % lines.length;
        }
    }

    function getActiveState() {
        if (!enabled || lastIndex < 0 || !lines[lastIndex]) {
            return { current: "", next: "" };
        }
        return {
            current: lines[lastIndex].text,
            next: lines[lastIndex + 1]?.text || ""
        };
    }

    async function load() {
        const current = ++loadToken;
        clear();
        const item = Spicetify.Player.data?.item;
        const uri = item?.uri || item?.metadata?.uri;
        const trackId = typeof uri === "string" ? uri.split(":").pop() : "";
        if (!trackId) return;
        try {
            const found = await resolve(uri, trackId);
            if (current !== loadToken) return;
            if (!found.length) return;
            lines = found;
            isSynced = lines.some(line => line.time > 0);
            lastIndex = -1;
            unsyncedElapsedMs = 0;
            lastTickTime = performance.now();
            enabled = true;
            tick();
        } catch (error) {}
    }

    async function init() {
        setInterval(tick, 180);
        Spicetify.Player.addEventListener("songchange", load);
        Spicetify.Player.addEventListener("onplaypause", tick);
        for (let tries = 0; tries < 25 && !Spicetify.Player.data?.item; tries++) {
            await new Promise(resolve => setTimeout(resolve, 200));
        }
        load();
    }

    return { init, load, getActiveState };
})();
