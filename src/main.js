(async function Bootstrap() {
    while (!Spicetify?.Player || typeof Spicetify.Player.addEventListener !== "function") {
        await new Promise(resolve => setTimeout(resolve, 100));
    }

    const safeInit = (label, fn) => {
        try {
            const res = fn();
            if (res && typeof res.catch === "function") {
                res.catch(err => console.warn(`[Sago UI] ${label} async init isolated:`, err));
            }
        } catch (err) {
            console.warn(`[Sago UI] ${label} init isolated:`, err);
        }
    };

    const isTypingTarget = el => {
        if (!el) return false;
        const tag = el.tagName;
        return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    };

    // Global capture-phase hotkey router (decoupled from Fullscreen so Alt+S & Esc always work!)
    document.addEventListener("keydown", e => {
        if (isTypingTarget(e.target) && e.key !== "Escape") return;

        if (e.key === "Escape") {
            if (Sago.Settings.closeAnyModal()) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            if (Sago.Fullscreen?.isOpen?.()) {
                e.preventDefault();
                e.stopPropagation();
                Sago.Fullscreen.close();
                return;
            }
        }

        if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyF") {
            e.preventDefault();
            e.stopPropagation();
            if (Sago.Fullscreen?.isOpen?.()) Sago.Fullscreen.close();
            else Sago.Fullscreen?.open?.();
            return;
        }

        if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyS") {
            e.preventDefault();
            e.stopPropagation();
            Sago.Settings.toggleModal();
            return;
        }

        if (Sago.Settings.isModalOpen() || Sago.Settings.isSyncModalOpen()) return;
        Sago.Fullscreen?.handleKeydown?.(e);
    }, true);

    safeInit("Engine", () => Sago.Engine.init());
    safeInit("Visualizer", () => Sago.Visualizer.init());
    safeInit("Lyrics", () => Sago.Lyrics.init());
    safeInit("Fullscreen", () => Sago.Fullscreen.init());
    safeInit("Intro", () => Sago.Intro.init());

    try {
        if (Spicetify.Topbar?.Button) {
            const settingsIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/></svg>`;
            const fsIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>`;

            const btnSettings = new Spicetify.Topbar.Button(Sago.Settings.t("topbarSettings"), settingsIcon, Sago.Settings.toggleModal, false, true);
            const btnFocus = new Spicetify.Topbar.Button(Sago.Settings.t("topbarFocus"), fsIcon, Sago.Fullscreen.open, false, true);

            const updateTopbarLabel = (btn, label) => {
                if (!btn) return;
                try { btn.label = label; } catch (e) {}
                if (btn.element) {
                    btn.element.setAttribute("title", label);
                    btn.element.setAttribute("aria-label", label);
                    btn.element._tippy?.setContent?.(label);
                }
            };

            Sago.Settings.onChange(name => {
                if (name === "language") {
                    updateTopbarLabel(btnSettings, Sago.Settings.t("topbarSettings"));
                    updateTopbarLabel(btnFocus, Sago.Settings.t("topbarFocus"));
                }
            });
        }
    } catch (error) {
        console.info("[Sago UI] Topbar buttons skipped (Alt+F / Alt+S active).");
    }

    console.info("[Sago UI] All engines ready (sago-theme-new v2).");
})();
