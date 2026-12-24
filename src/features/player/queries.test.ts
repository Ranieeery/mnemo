import { describe, expect, it } from "vitest";
import type { TaggedVideos } from "../../shared/ipc/bindings";
import { createQueryClient } from "../../shared/ipc/queryClient";
import { queryKeys } from "../../shared/ipc/queryKeys";
import { libraryFolderFixture, videoFixture } from "../../shared/test/fixtures";
import { mockCommands } from "../../shared/test/ipc";
import { saveProgress } from "./queries";

describe("saveProgress", () => {
    const video = videoFixture({ id: 1, durationSeconds: 600, watchProgressSeconds: 0 });

    it("refreshes the library folders, which can be sorted by recently watched", async () => {
        mockCommands({ save_progress: { ...video, watchProgressSeconds: 30 } });
        const queryClient = createQueryClient();
        queryClient.setQueryData(queryKeys.libraryFolders(), [libraryFolderFixture()]);
        queryClient.setQueryData(queryKeys.home(10), null);
        queryClient.setQueryData(queryKeys.tags(), []);

        await saveProgress(queryClient, video, 30, false);

        expect(queryClient.getQueryState(queryKeys.libraryFolders())?.isInvalidated).toBe(true);
        expect(queryClient.getQueryState(queryKeys.home(10))?.isInvalidated).toBe(true);
        // Unrelated data stays fresh while the video plays.
        expect(queryClient.getQueryState(queryKeys.tags())?.isInvalidated).toBe(false);
    });

    it("leaves a view that another change made stale to be read again", async () => {
        // Regression: tagging a video while watching it, the tag screen went on showing the old list for a minute,
        // because every save marked all the views as just read.
        mockCommands({ save_progress: { ...video, watchProgressSeconds: 42 } });
        const queryClient = createQueryClient();
        const tagged = queryKeys.taggedVideos(["anime"]);
        const folder = queryKeys.folder("D:\\Other");
        queryClient.setQueryData(tagged, { videos: [video], tags: [] });
        queryClient.setQueryData(folder, { groups: [] });
        await queryClient.invalidateQueries({ queryKey: queryKeys.library });

        await saveProgress(queryClient, video, 42, false);

        expect(queryClient.getQueryData<TaggedVideos>(tagged)?.videos[0]?.watchProgressSeconds).toBe(42);
        expect(queryClient.getQueryState(tagged)?.isInvalidated).toBe(true);
        expect(queryClient.getQueryState(folder)?.isInvalidated).toBe(true);
    });
});
