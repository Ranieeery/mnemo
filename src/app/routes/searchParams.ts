/** Search params of the screens, validated because the URL can contain anything. */

import { isVideoSort, type VideoSort } from "../../features/browser";
import { isSettingsTab, type SettingsTab } from "../../features/settings";
import { isStatusFilter, type StatusFilter } from "../../shared/video";

type HomeSearch = { q?: string };
/** `sort` and `status` are left out while they hold their defaults, to keep the URL short. */
type FolderSearch = { path: string; q?: string; sort?: VideoSort; status?: StatusFilter };
/** The chosen tags, by name, and the status filter; both left out while they hold nothing. */
type TagsSearch = { tags?: string[]; status?: StatusFilter };
type WatchSearch = { path: string };
type SettingsSearch = { tab?: SettingsTab };

function optionalQuery(value: unknown): { q?: string } {
    return typeof value === "string" && value.trim() ? { q: value } : {};
}

function requiredPath(value: unknown): string {
    return typeof value === "string" ? value : "";
}

export function validateHomeSearch(search: Record<string, unknown>): HomeSearch {
    return optionalQuery(search.q);
}

export function validateFolderSearch(search: Record<string, unknown>): FolderSearch {
    return {
        path: requiredPath(search.path),
        ...optionalQuery(search.q),
        ...(isVideoSort(search.sort) ? { sort: search.sort } : {}),
        ...(isStatusFilter(search.status) ? { status: search.status } : {}),
    };
}

export function validateTagsSearch(search: Record<string, unknown>): TagsSearch {
    const names = Array.isArray(search.tags) ? search.tags.filter((name) => typeof name === "string" && name) : [];
    return {
        ...(names.length > 0 ? { tags: [...new Set<string>(names)] } : {}),
        ...(isStatusFilter(search.status) ? { status: search.status } : {}),
    };
}

export function validateWatchSearch(search: Record<string, unknown>): WatchSearch {
    return { path: requiredPath(search.path) };
}

export function validateSettingsSearch(search: Record<string, unknown>): SettingsSearch {
    return isSettingsTab(search.tab) ? { tab: search.tab } : {};
}
