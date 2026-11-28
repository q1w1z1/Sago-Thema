(async function Bootstrap() {
    while (!Spicetify?.Player) {
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    Sago.Engine.init();
    Sago.Visualizer.init();
    Sago.Lyrics.init();
    Sago.Fullscreen.init();
    Sago.Intro.init();

    try {
        if (Spicetify.Topbar?.Button) {
            const fsIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>`;
            new Spicetify.Topbar.Button("Sago Focus Mode (Alt+F)", fsIcon, Sago.Fullscreen.open, false, true);
        }
    } catch (error) {
        console.info("[Sago UI] Topbar button skipped (Alt+F active).");
    }

    console.info("[Sago UI] Engines ready.");
})();
