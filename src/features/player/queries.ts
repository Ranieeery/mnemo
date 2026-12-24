import { type QueryClient, useQuery } from "@tanstack/react-query";
import { commands, type PlayerPreferences, type SubtitleFile, type Video } from "../../shared/ipc/bindings";
import { call, errorMessage } from "../../shared/ipc/client";
import { queryKeys } from "../../shared/ipc/queryKeys";
import { type Cue, parseSubtitles } from "../../shared/lib/subtitles";
import { toast } from "../../shared/ui";
import { updateCachedVideo } from "../../shared/video";
import { unpackFonts } from "./lib/subtitleFonts";

/** The library record of the video, or `null` when it was not processed yet (it still plays, without progress). */
export function useVideoRecord(path: string) {
    return useQuery({ queryKey: queryKeys.video(path), queryFn: () => call(commands.getVideo(path)) });
}

/** The videos that play in sequence around this one, in the order "Up next" shows. */
export function usePlaylist(path: string) {
    return useQuery({ queryKey: queryKeys.playlist(path), queryFn: () => call(commands.listPlaylist(path)) });
}

/** Subtitles as text, with the whole file too when it brings its own styling. */
export type LoadedSubtitles = {
    cues: Cue[];
    /** The file, when it is ASS. */
    ass: string | null;
};

function loadSubtitles({ format, content }: SubtitleFile): LoadedSubtitles {
    return { cues: parseSubtitles(format, content), ass: format === "ass" ? content : null };
}

/** The external subtitle next to the video; without cues when there is none. */
export function useExternalSubtitles(path: string) {
    return useQuery({
        queryKey: queryKeys.subtitle(path),
        queryFn: async (): Promise<LoadedSubtitles> => {
            const file = await call(commands.findSubtitle(path));
            return file ? loadSubtitles(file) : { cues: [], ass: null };
        },
        staleTime: Number.POSITIVE_INFINITY,
    });
}

/** The audio and subtitle tracks inside the video file. */
export function useMediaTracks(path: string) {
    return useQuery({
        queryKey: queryKeys.mediaTracks(path),
        queryFn: () => call(commands.listMediaTracks(path)),
        staleTime: Number.POSITIVE_INFINITY,
    });
}

/** An embedded subtitle track, extracted by ffmpeg on first use and kept for the session. */
export function useEmbeddedSubtitles(path: string, index: number | null) {
    return useQuery({
        queryKey: queryKeys.embeddedSubtitle(path, index ?? -1),
        queryFn: async () => loadSubtitles(await call(commands.extractSubtitle(path, index ?? -1))),
        enabled: index !== null,
        staleTime: Number.POSITIVE_INFINITY,
        // Extraction reads the whole file; a failure would only repeat.
        retry: false,
    });
}

/** Keeps a video's subtitle delay. A plain function because the last save can happen while the player unmounts. */
export async function saveSubtitleDelay(queryClient: QueryClient, videoId: number, delayMs: number): Promise<void> {
    try {
        updateCachedVideo(queryClient, await call(commands.setSubtitleDelay(videoId, delayMs)));
    } catch (error) {
        toast({ title: "Could not save the subtitle delay", description: errorMessage(error), tone: "danger" });
    }
}

/** The fonts attached to the video, for its styled subtitles. Tens of megabytes at times: let go of with the player. */
export function useSubtitleFonts(path: string, enabled: boolean) {
    return useQuery({
        queryKey: queryKeys.subtitleFonts(path),
        queryFn: async () => unpackFonts(await call(commands.getSubtitleFonts(path))),
        enabled,
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: 0,
        structuralSharing: false,
        retry: false,
    });
}

/**
 * Persists the playback position and puts the updated video in every cached view. A plain function (not a mutation
 * hook) because the last save happens while the player unmounts.
 */
export async function saveProgress(
    queryClient: QueryClient,
    video: Video,
    positionSeconds: number,
    finished: boolean
): Promise<Video> {
    const updated = await call(commands.saveProgress(video.id, positionSeconds, finished));
    updateCachedVideo(queryClient, updated);
    if (updated.isWatched !== video.isWatched) {
        // Becoming watched moves the video between home sections and changes folder progress.
        await queryClient.invalidateQueries({ queryKey: queryKeys.library });
    } else {
        // Watching moves its library folder up when the folders are sorted by "Recently watched" (a small query;
        // the home, not shown while playing, only refreshes when it is shown again).
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: queryKeys.libraryFolders() }),
            queryClient.invalidateQueries({ queryKey: queryKeys.homeSections() }),
        ]);
    }
    return updated;
}

/** The player preferences saved last time. Read once per session; afterwards the player store holds them. */
export function useSavedPlayerPreferences(enabled: boolean) {
    return useQuery({
        queryKey: queryKeys.playerPreferences(),
        queryFn: () => call(commands.getPlayerPreferences()),
        enabled,
        staleTime: Number.POSITIVE_INFINITY,
    });
}

/** Saves the player preferences. A plain function because the last save happens while the player unmounts. */
export async function savePlayerPreferences(preferences: PlayerPreferences): Promise<void> {
    try {
        await call(commands.updatePlayerPreferences(preferences));
    } catch (error) {
        toast({ title: "Could not save player preferences", description: errorMessage(error), tone: "danger" });
    }
}
