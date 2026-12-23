import { useRef, useState } from "react";
import type { Chapter } from "../../../shared/ipc/bindings";
import { cx } from "../../../shared/lib/cx";
import { formatDuration } from "../../../shared/lib/formatDuration";
import { Slider } from "../../../shared/ui";
import { chapterIndexAt, chapterTitle } from "../lib/chapters";
import { pointerFraction } from "../lib/seekPreview";

type SeekBarProps = {
    currentTime: number;
    duration: number;
    chapters: readonly Chapter[];
    onSeek: (seconds: number) => void;
};

/**
 * The seek bar, with a mark where each chapter starts. While hovering, the time under the pointer (and its chapter)
 * shows above it, so a jump can be aimed before the click. The keyboard already hears both through the slider's value
 * text, so the preview is for the pointer only.
 */
export function SeekBar({ currentTime, duration, chapters, onSeek }: SeekBarProps) {
    const barRef = useRef<HTMLDivElement>(null);
    const [hovered, setHovered] = useState<number | null>(null);

    const follow = (clientX: number) => {
        const rect = barRef.current?.getBoundingClientRect();
        setHovered(rect && duration > 0 ? pointerFraction(clientX, rect.left, rect.width) : null);
    };
    const chapterAt = (seconds: number) => {
        const index = chapterIndexAt(chapters, seconds);
        return index === -1 ? null : chapterTitle(chapters, index);
    };
    const hoveredChapter = hovered === null ? null : chapterAt(hovered * duration);
    const currentChapter = chapterAt(currentTime);
    // The start of the video needs no mark.
    const marks = chapters.map((chapter) => chapter.startSeconds).filter((start) => start > 0 && start < duration);

    return (
        <div
            ref={barRef}
            className="relative"
            onPointerMove={(event) => follow(event.clientX)}
            onPointerLeave={() => setHovered(null)}
        >
            {hovered !== null && (
                <span
                    aria-hidden
                    className={cx(
                        "pointer-events-none absolute bottom-full mb-1 flex -translate-x-1/2 flex-col items-center rounded-badge bg-scrim px-1.5 py-0.5 text-caption font-medium text-text",
                        hoveredChapter && "w-48"
                    )}
                    // A title is wide: near the ends it stops following the pointer, to stay inside the video.
                    style={{
                        left: hoveredChapter ? `clamp(6rem, ${hovered * 100}%, 100% - 6rem)` : `${hovered * 100}%`,
                    }}
                >
                    {hoveredChapter && <span className="max-w-full truncate">{hoveredChapter}</span>}
                    <span className="tabular-nums">{formatDuration(hovered * duration)}</span>
                </span>
            )}
            <Slider
                label="Seek"
                value={currentTime}
                max={duration || 1}
                step={1}
                marks={marks}
                onValueChange={onSeek}
                valueText={`${formatDuration(currentTime)} of ${formatDuration(duration)}${currentChapter ? `, ${currentChapter}` : ""}`}
                className="w-full"
            />
        </div>
    );
}
