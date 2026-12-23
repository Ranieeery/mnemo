import type { Chapter } from "../../../shared/ipc/bindings";

/** Going back this soon after a chapter starts means the one before it, as music players do with tracks. */
const RESTART_AFTER_SECONDS = 3;

/** The chapter playing at `time`, or -1 before the first one. `chapters` are in time order. */
export function chapterIndexAt(chapters: readonly Chapter[], time: number): number {
    return chapters.findLastIndex((chapter) => chapter.startSeconds <= time);
}

/** A chapter's title, or its number when the file gives none. */
export function chapterTitle(chapters: readonly Chapter[], index: number): string {
    return chapters[index]?.title ?? `Chapter ${index + 1}`;
}

/**
 * The chapter a jump leads to from `time`: the next one, or, going back, the start of the current one and then the
 * one before it. -1 when there is none that way.
 */
export function chapterJump(chapters: readonly Chapter[], time: number, direction: 1 | -1): number {
    const current = chapterIndexAt(chapters, time);
    if (direction === 1) {
        return current + 1 < chapters.length ? current + 1 : -1;
    }
    if (current <= 0) {
        // Nothing before the first chapter: its own start is as far back as it goes.
        return current;
    }
    const intoChapter = time - (chapters[current]?.startSeconds ?? time);
    return intoChapter > RESTART_AFTER_SECONDS ? current : current - 1;
}
