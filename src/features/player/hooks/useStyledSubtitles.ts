import { type RefObject, useEffect, useRef, useState } from "react";
import { errorMessage } from "../../../shared/ipc/client";
import { toast } from "../../../shared/ui";
import { type StyledRenderer, startStyledRenderer } from "../lib/styledRenderer";
import { useSubtitleFonts } from "../queries";

type StyledSubtitlesOptions = {
    videoRef: RefObject<HTMLVideoElement | null>;
    path: string;
    /** The ASS file to draw, or `null` for none. */
    content: string | null;
    delayMs: number;
};

/**
 * Draws styled subtitles over the video while there is `content`. Returns whether they could not be drawn, so the
 * caller shows their text instead; the user is told once.
 */
export function useStyledSubtitles({ videoRef, path, content, delayMs }: StyledSubtitlesOptions): boolean {
    const [failedContent, setFailedContent] = useState<string | null>(null);
    const failed = content !== null && content === failedContent;
    const drawn = failed ? null : content;
    const fonts = useSubtitleFonts(path, drawn !== null);
    const renderer = useRef<StyledRenderer | null>(null);
    const latestDelay = useRef(delayMs);
    latestDelay.current = delayMs;

    // Without its fonts a sign may not look right, but it still says what it says.
    useEffect(() => {
        if (fonts.isError) {
            toast({
                title: "Could not load the subtitle fonts",
                description: `The subtitles use another font. ${errorMessage(fonts.error)}`,
                tone: "danger",
            });
        }
    }, [fonts.isError, fonts.error]);

    const fontData = fonts.data ?? (fonts.isError ? NO_FONTS : null);
    useEffect(() => {
        const video = videoRef.current;
        if (drawn === null || fontData === null || !video) {
            return;
        }
        const stop = new AbortController();
        startStyledRenderer({
            video,
            content: drawn,
            fonts: fontData,
            delayMs: latestDelay.current,
            signal: stop.signal,
        }).then(
            (started) => {
                renderer.current = started;
                started?.setDelay(latestDelay.current);
            },
            (error: unknown) => {
                if (!stop.signal.aborted) {
                    setFailedContent(drawn);
                    toast({
                        title: "Could not draw the styled subtitles",
                        description: `Showing their text instead. ${errorMessage(error)}`,
                        tone: "danger",
                    });
                }
            }
        );
        return () => {
            stop.abort();
            renderer.current?.destroy();
            renderer.current = null;
        };
    }, [videoRef, drawn, fontData]);

    useEffect(() => renderer.current?.setDelay(delayMs), [delayMs]);

    return failed;
}

const NO_FONTS: Uint8Array[] = [];
