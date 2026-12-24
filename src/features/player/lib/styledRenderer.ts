import type JASSUB from "jassub";

/** The renderer answers in well under a second. If its worker never starts, nothing else says so. */
const START_TIMEOUT_MS = 20_000;
/** Enough for any screen this app is likely on: libass draws at the size shown, up to this height. */
const MAX_RENDER_HEIGHT = 1080;

/** The family of the font JASSUB brings, as wide as Arial, which many subtitles use without attaching it. */
const FALLBACK_FONT = "Liberation Sans";

export type StyledRenderer = {
    /** Shows the subtitles this much later than written (earlier when negative). */
    setDelay: (delayMs: number) => void;
    destroy: () => void;
};

type StartOptions = {
    video: HTMLVideoElement;
    /** The ASS file. */
    content: string;
    fonts: Uint8Array[];
    delayMs: number;
    /** Stops a start that is no longer wanted. */
    signal: AbortSignal;
};

const secondsLater = (delayMs: number) => -delayMs / 1000;

/**
 * Draws ASS subtitles over the video with libass (JASSUB, loaded only here), on a canvas it keeps right after the
 * `<video>`. Resolves once it can draw; `null` when `signal` stopped it first. Rejects when this webview cannot run it.
 */
export async function startStyledRenderer({
    video,
    content,
    fonts,
    delayMs,
    signal,
}: StartOptions): Promise<StyledRenderer | null> {
    if (!("requestVideoFrameCallback" in video)) {
        throw new Error("This system's webview can't draw styled subtitles.");
    }
    const [{ default: Renderer }, { default: fallbackFontUrl }] = await Promise.all([
        import("jassub"),
        import("jassub/dist/default.woff2?url"),
    ]);
    if (signal.aborted) {
        return null;
    }
    const instance = new Renderer({
        video,
        subContent: content,
        // On its own it would load the fallback only once a font is missed, and not redraw with it: over a paused video
        // the subtitle would stay out of sight.
        fonts: [...fonts, fallbackFontUrl],
        defaultFont: FALLBACK_FONT,
        timeOffset: secondsLater(delayMs),
        maxRenderHeight: MAX_RENDER_HEIGHT,
        // Only the video's own fonts and the built-in fallback: no permission prompt for the system's, no network.
        queryFonts: false,
    });
    try {
        await withTimeout(instance.ready);
    } catch (error) {
        discard(instance);
        throw error;
    }
    if (signal.aborted) {
        discard(instance);
        return null;
    }
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        // It draws with each new video frame, and a paused video has none to come.
        const { currentTime: mediaTime, videoWidth: width, videoHeight: height } = video;
        void instance.manualRender({ mediaTime, width, height, expectedDisplayTime: performance.now() });
    }
    return {
        setDelay(next) {
            instance.timeOffset = secondsLater(next);
            // While paused no frame comes to redraw it.
            void instance.resize(true);
        },
        destroy: () => discard(instance),
    };
}

/** Removes the canvas and ends the worker, even one that never answered (which `destroy` alone would wait for). */
function discard(instance: JASSUB) {
    void instance.destroy().catch(() => undefined);
    instance._worker.terminate();
}

async function withTimeout(ready: Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("The subtitle renderer did not start.")), START_TIMEOUT_MS);
    });
    try {
        await Promise.race([ready, timeout]);
    } finally {
        clearTimeout(timer);
    }
}
