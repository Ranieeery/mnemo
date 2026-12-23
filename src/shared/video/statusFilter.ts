import type { VideoEntry } from "../ipc/bindings";

/** Filters for a list of videos by how far they were watched. */
export const STATUS_FILTERS = ["all", "unwatched", "in-progress", "watched"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

export const statusLabels: Record<StatusFilter, string> = {
    all: "All videos",
    unwatched: "Unwatched",
    "in-progress": "In progress",
    watched: "Watched",
};

export function isStatusFilter(value: unknown): value is StatusFilter {
    return STATUS_FILTERS.some((status) => status === value);
}

/** Watched, started but not finished, or neither. Videos not read yet count as unwatched. */
export function matchesStatus(entry: VideoEntry, status: StatusFilter): boolean {
    const { video } = entry;
    switch (status) {
        case "all":
            return true;
        case "watched":
            return video?.isWatched === true;
        case "in-progress":
            return video !== null && !video.isWatched && video.watchProgressSeconds > 0;
        case "unwatched":
            return video === null || (!video.isWatched && video.watchProgressSeconds === 0);
    }
}
