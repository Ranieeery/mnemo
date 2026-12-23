import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type AppSettings, commands, type HomeData, type SubtitleStyle } from "../../shared/ipc/bindings";
import { call, errorMessage } from "../../shared/ipc/client";
import { queryKeys } from "../../shared/ipc/queryKeys";
import { formatBytes } from "../../shared/lib/formatBytes";
import { plural } from "../../shared/lib/plural";
import { toast } from "../../shared/ui";

export function useLibraryStats() {
    return useQuery({ queryKey: queryKeys.libraryStats(), queryFn: () => call(commands.getLibraryStats()) });
}

export function useAppSettings() {
    return useQuery({ queryKey: queryKeys.settings(), queryFn: () => call(commands.getSettings()) });
}

export function useDatabaseInfo() {
    return useQuery({ queryKey: queryKeys.databaseInfo(), queryFn: () => call(commands.getDatabaseInfo()) });
}

export function useDatabaseBackups() {
    return useQuery({ queryKey: queryKeys.databaseBackups(), queryFn: () => call(commands.listDatabaseBackups()) });
}

export function useCreateDatabaseBackup() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => call(commands.createDatabaseBackup()),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: queryKeys.databaseBackups() });
            toast({ title: "Library backed up", tone: "success" });
        },
        onError: (error) =>
            toast({ title: "Could not back up the library", description: errorMessage(error), tone: "danger" }),
    });
}

/** Goes back to a backup. On success the backend restarts the app, so there is nothing to refresh. */
export function useRestoreDatabaseBackup() {
    return useMutation({
        mutationFn: (name: string) => call(commands.restoreDatabaseBackup(name)),
        onSuccess: () => toast({ title: "Restarting Mnemo…" }),
        onError: (error) =>
            toast({ title: "Could not restore the backup", description: errorMessage(error), tone: "danger" }),
    });
}

export function useOrphanedVideos() {
    return useQuery({ queryKey: queryKeys.orphanedVideos(), queryFn: () => call(commands.listOrphanedVideos()) });
}

export function useMissingVideos() {
    return useQuery({ queryKey: queryKeys.missingVideos(), queryFn: () => call(commands.listMissingVideos()) });
}

/** Settings, library and maintenance actions: refresh everything they may affect and report failures. */
function useSettingsMutation<Variables, Result>(
    mutationFn: (variables: Variables) => Promise<Result>,
    failureTitle: string,
    onSuccess: (result: Result) => void
) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn,
        onSuccess: async (result) => {
            await queryClient.invalidateQueries();
            onSuccess(result);
        },
        onError: (error) => toast({ title: failureTitle, description: errorMessage(error), tone: "danger" }),
    });
}

export function useUpdateSettings() {
    return useSettingsMutation(
        (settings: AppSettings) => call(commands.updateSettings(settings)),
        "Could not save the setting",
        () => toast({ title: "Setting saved", tone: "success" })
    );
}

export function useResetWatchStatus() {
    return useSettingsMutation(
        () => call(commands.resetAllWatchStatus()),
        "Could not reset the watch status",
        (count) =>
            toast({
                title: `Cleared the watch status of ${plural(count, "video")}`,
                description: "Tags were kept.",
                tone: "success",
            })
    );
}

export function useExportLibrary() {
    return useSettingsMutation(
        (path: string) => call(commands.exportLibrary(path)).then(() => path),
        "Could not export the library",
        (path) => toast({ title: "Library exported", description: path, tone: "success" })
    );
}

export function useImportLibrary() {
    return useSettingsMutation(
        (path: string) => call(commands.importLibrary(path)),
        "Could not import the library",
        (summary) =>
            toast({
                title: "Library imported",
                description: `${plural(summary.folders, "folder")}, ${plural(summary.videos, "video")} and ${plural(summary.tags, "tag")}.`,
                tone: "success",
            })
    );
}

export function useCleanOrphanedVideos() {
    return useSettingsMutation(
        () => call(commands.cleanOrphanedVideos()),
        "Could not clean up",
        (count) => toast({ title: `Removed ${plural(count, "orphaned video")}`, tone: "success" })
    );
}

export function useCleanMissingVideos() {
    return useSettingsMutation(
        () => call(commands.cleanMissingVideos()),
        "Could not clean up",
        (count) => toast({ title: `Removed ${plural(count, "missing video")}`, tone: "success" })
    );
}

/**
 * Saves how subtitles look. The player and the preview change at once (the shared query is updated first) and go
 * back if the backend refuses the style.
 */
export function useSaveSubtitleStyle() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (style: SubtitleStyle) => call(commands.updateSubtitleStyle(style)),
        onMutate: async (style) => {
            await queryClient.cancelQueries({ queryKey: queryKeys.subtitleStyle() });
            const previous = queryClient.getQueryData<SubtitleStyle>(queryKeys.subtitleStyle());
            queryClient.setQueryData(queryKeys.subtitleStyle(), style);
            return { previous };
        },
        onSuccess: (saved) => queryClient.setQueryData(queryKeys.subtitleStyle(), saved),
        onError: (error, _style, context) => {
            queryClient.setQueryData(queryKeys.subtitleStyle(), context?.previous);
            toast({ title: "Could not save the subtitle style", description: errorMessage(error), tone: "danger" });
        },
    });
}

/** A few videos are enough to find one with a thumbnail. */
const SAMPLE_FRAME_LIMIT = 4;

function firstThumbnail(home: HomeData): string | null {
    const videos = [
        ...home.continueWatching,
        ...home.recentlyWatched,
        ...home.suggestions,
        ...home.folderPreviews.flatMap((preview) => preview.videos),
    ];
    return videos.find((video) => video.thumbnailPath !== null)?.thumbnailPath ?? null;
}

/** A thumbnail from the library to preview subtitles over real footage; `null` when there is none yet. */
export function useSampleFrame() {
    return useQuery({
        queryKey: queryKeys.home(SAMPLE_FRAME_LIMIT),
        queryFn: () => call(commands.getHome(SAMPLE_FRAME_LIMIT)),
        select: firstThumbnail,
    });
}

/** Disk space the playable copies use now. */
export function usePlayableCopiesUsage() {
    return useQuery({
        queryKey: queryKeys.playableCopiesUsage(),
        queryFn: () => call(commands.getPlayableCopiesUsage()),
    });
}

/** Deletes every playable copy. One open in the player is kept and the toast says so. */
export function useClearPlayableCopies() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => call(commands.clearPlayableCopies()),
        onSuccess: async ({ freedBytes, kept }) => {
            await queryClient.invalidateQueries({ queryKey: queryKeys.playableCopiesUsage() });
            toast({
                title: `Freed ${formatBytes(freedBytes)}`,
                description: kept > 0 ? "The copy open in the player was kept." : undefined,
                tone: "success",
            });
        },
        onError: (error) =>
            toast({ title: "Could not clear the playable copies", description: errorMessage(error), tone: "danger" }),
    });
}

export function useUpdateStatus() {
    return useQuery({ queryKey: queryKeys.updateStatus(), queryFn: () => call(commands.getUpdateStatus()) });
}

export function useSetAutomaticUpdateChecks() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (enabled: boolean) => call(commands.setAutomaticUpdateChecks(enabled)),
        onSuccess: (status) => queryClient.setQueryData(queryKeys.updateStatus(), status),
        onError: (error) =>
            toast({ title: "Could not save the setting", description: errorMessage(error), tone: "danger" }),
    });
}

/** Asks GitHub now. The result is shown next to the button; the status picks up the check time either way. */
export function useCheckForUpdates() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => call(commands.checkForUpdates()),
        onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.updateStatus() }),
    });
}
