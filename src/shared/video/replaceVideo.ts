import type { QueryClient } from "@tanstack/react-query";
import type { Video } from "../ipc/bindings";
import { queryKeys } from "../ipc/queryKeys";

function isVideo(value: object): value is Video {
    return "id" in value && "filePath" in value && "isWatched" in value && "watchProgressSeconds" in value;
}

/**
 * Returns `data` with every copy of the video `updated.id` replaced, whatever the shape of the cached query (lists,
 * home sections, folder groups, search entries). Untouched branches keep their identity so React can skip them.
 */
export function replaceVideo<T>(data: T, updated: Video): T;
export function replaceVideo(data: unknown, updated: Video): unknown {
    return replaceIn(data, updated);
}

/**
 * Puts a changed video in every cached view that shows it. The views keep their age: only the video is new, so one
 * that another change made stale is still read again when shown (writing to the cache alone would mark it as fresh).
 */
export function updateCachedVideo(queryClient: QueryClient, updated: Video) {
    for (const query of queryClient.getQueryCache().findAll({ queryKey: queryKeys.library })) {
        const { data, dataUpdatedAt, isInvalidated } = query.state;
        const next = replaceVideo(data, updated);
        if (next === data) {
            continue;
        }
        queryClient.setQueryData(query.queryKey, next, { updatedAt: dataUpdatedAt });
        if (isInvalidated) {
            query.invalidate();
        }
    }
}

function replaceIn(value: unknown, updated: Video): unknown {
    if (Array.isArray(value)) {
        let changed = false;
        const next = value.map((item) => {
            const replaced = replaceIn(item, updated);
            changed ||= replaced !== item;
            return replaced;
        });
        return changed ? next : value;
    }
    if (value === null || typeof value !== "object") {
        return value;
    }
    if (isVideo(value)) {
        return value.id === updated.id ? updated : value;
    }
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(value)) {
        const replaced = replaceIn(field, updated);
        changed ||= replaced !== field;
        next[key] = replaced;
    }
    return changed ? next : value;
}
