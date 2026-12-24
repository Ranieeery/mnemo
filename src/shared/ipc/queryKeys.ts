/**
 * Query keys for backend data, in one place so a mutation in one feature can refresh another feature's data.
 * Everything derived from the library lives under `library`, so `invalidateQueries({ queryKey: queryKeys.library })`
 * refreshes every view after a change.
 */
export const queryKeys = {
    library: ["library"] as const,
    libraryFolders: () => ["library", "folders"] as const,
    libraryFolderStatuses: () => ["library", "folder-statuses"] as const,
    libraryFolderSort: () => ["library", "folder-sort"] as const,
    libraryLayout: () => ["library", "layout"] as const,
    recentFolderIcons: () => ["library", "recent-folder-icons"] as const,
    hiddenFolders: () => ["library", "hidden-folders"] as const,
    /** Every home query, whatever its limit. */
    homeSections: () => ["library", "home"] as const,
    home: (limit: number) => ["library", "home", limit] as const,
    folder: (path: string) => ["library", "folder", path] as const,
    folderSummary: (path: string) => ["library", "folder-summary", path] as const,
    librarySearch: (query: string) => ["library", "search", query] as const,
    /** Every disk search. File changes don't restart them (see `followLibrary`). */
    folderSearches: () => ["library", "folder-search"] as const,
    folderSearch: (path: string, query: string) => ["library", "folder-search", path, query] as const,
    video: (path: string) => ["library", "video", path] as const,
    playlist: (path: string) => ["library", "playlist", path] as const,
    tags: () => ["library", "tags"] as const,
    taggedVideos: (names: readonly string[]) => ["library", "tagged-videos", names] as const,
    videoTags: (videoId: number) => ["library", "video-tags", videoId] as const,
    libraryStats: () => ["library", "stats"] as const,
    watchHistory: () => ["library", "watch-history"] as const,
    watchTotals: (days: number) => ["library", "watch-totals", days] as const,
    orphanedVideos: () => ["library", "orphans"] as const,
    missingVideos: () => ["library", "missing"] as const,
    databaseInfo: () => ["library", "database-info"] as const,
    databaseBackups: () => ["library", "database-backups"] as const,
    subtitle: (path: string) => ["subtitle", path] as const,
    mediaTracks: (path: string) => ["media-tracks", path] as const,
    embeddedSubtitle: (path: string, index: number) => ["embedded-subtitle", path, index] as const,
    subtitleFonts: (path: string) => ["subtitle-fonts", path] as const,
    settings: () => ["settings"] as const,
    playerPreferences: () => ["player-preferences"] as const,
    sidebarPreferences: () => ["sidebar-preferences"] as const,
    keyboardShortcuts: () => ["keyboard-shortcuts"] as const,
    subtitleStyle: () => ["subtitle-style"] as const,
    playableCopySettings: () => ["playable-copy-settings"] as const,
    playableCopiesUsage: () => ["playable-copies-usage"] as const,
    folderRelocation: (from: string, to: string) => ["folder-relocation", from, to] as const,
    mediaTools: () => ["media-tools"] as const,
    updateStatus: () => ["update-status"] as const,
    /** Kept by the backend for the session and pushed by its events; never stored. */
    windowMode: () => ["window-mode"] as const,
};
