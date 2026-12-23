import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { MAX_SUBTITLE_DELAY_MS, type Video } from "../../../shared/ipc/bindings";
import { debounce } from "../../../shared/lib/debounce";
import { saveSubtitleDelay } from "../queries";

/** Changes are saved this long after the last one, so holding the key saves once. */
const SAVE_DELAY_MS = 400;

export type SubtitleDelay = {
    /** How much later than written the subtitles show; negative is earlier. */
    delayMs: number;
    /** Moves the subtitles, within the allowed range, and returns the new delay. */
    change: (byMs: number) => number;
    reset: () => void;
};

/**
 * The subtitle delay of the video playing, kept with its record. A video not read yet has no record: its delay lasts
 * while it plays.
 */
export function useSubtitleDelay(video: Video | null): SubtitleDelay {
    const queryClient = useQueryClient();
    const [delayMs, setDelayMs] = useState(video?.subtitleDelayMs ?? 0);
    // Several key presses can come before the next render.
    const latest = useRef(delayMs);
    const videoId = useRef(video?.id);
    videoId.current = video?.id;
    const [saver] = useState(() =>
        debounce((next: number) => {
            if (videoId.current !== undefined) {
                void saveSubtitleDelay(queryClient, videoId.current, next);
            }
        }, SAVE_DELAY_MS)
    );
    // Closing the player saves what is still waiting.
    useEffect(() => saver.flush, [saver]);

    const move = (to: number) => {
        const next = Math.min(MAX_SUBTITLE_DELAY_MS, Math.max(-MAX_SUBTITLE_DELAY_MS, to));
        latest.current = next;
        setDelayMs(next);
        saver.schedule(next);
        return next;
    };

    return { delayMs, change: (byMs) => move(latest.current + byMs), reset: () => move(0) };
}
