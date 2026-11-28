Sago.Settings = (() => {
    const KEYS = {
        bassTheme: "sago_bass_theme",
        trackIntro: "sago_track_intro"
    };

    const state = {
        bassTheme: readBool(KEYS.bassTheme, true),
        trackIntro: readBool(KEYS.trackIntro, true)
    };

    const listeners = [];

    function readBool(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (raw === null) return fallback;
            return raw === "1" || raw === "true";
        } catch (error) {
            return fallback;
        }
    }

    function writeBool(key, value) {
        try {
            localStorage.setItem(key, value ? "1" : "0");
        } catch (error) {}
    }

    function get(name) {
        return Boolean(state[name]);
    }

    function set(name, value) {
        if (!(name in state)) return;
        const next = Boolean(value);
        if (state[name] === next) return;
        state[name] = next;
        writeBool(KEYS[name], next);
        listeners.forEach(fn => {
            try { fn(name, next); } catch (error) {}
        });
    }

    function toggle(name) {
        set(name, !get(name));
        return get(name);
    }

    function onChange(fn) {
        if (typeof fn === "function") listeners.push(fn);
    }

    return { get, set, toggle, onChange };
})();
