import { screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { TaggedVideos } from "../../shared/ipc/bindings";
import { videoFixture } from "../../shared/test/fixtures";
import { callsOf, commandError, mockCommands } from "../../shared/test/ipc";
import { renderScreen } from "../../shared/test/render";
import type { StatusFilter } from "../../shared/video";
import { TagsPage } from "./components/TagsPage";

const watched = videoFixture({ id: 1, title: "Pilot", filePath: "D:\\Show\\1.mkv", isWatched: true });
const fresh = videoFixture({ id: 2, title: "Finale", filePath: "D:\\Show\\2.mkv" });
const anime = { id: 1, name: "anime", videoCount: 2 };
const movie = { id: 2, name: "movie", videoCount: 1 };
const short = { id: 3, name: "short", videoCount: 1 };

/** Two videos tagged "anime", one of them "movie" too; a third, "short", shares no tag with them. */
function tagged({ names }: { names: string[] }): TaggedVideos {
    if (names.length === 0) {
        return { videos: [], tags: [anime, movie, short] };
    }
    const both = names.includes("movie");
    return {
        videos: both ? [fresh] : [watched, fresh],
        tags: both ? [{ ...anime, videoCount: 1 }, movie] : [anime, movie],
    };
}

/** The page with its choices kept in state, as the route keeps them in the URL. */
function Page({ initial = [] }: { initial?: string[] }) {
    const [search, setSearch] = useState<{ chosen: string[]; status: StatusFilter }>({
        chosen: initial,
        status: "all",
    });
    return <TagsPage {...search} onChange={setSearch} />;
}

const mockTags = (answer: unknown = tagged) =>
    mockCommands({ get_tagged_videos: answer, list_library_folders: [], list_hidden_folders: [] });

describe("TagsPage", () => {
    it("narrows the videos and the tags with each tag chosen, keeping the focus", async () => {
        const calls = mockTags();
        const { user } = renderScreen(<Page />);
        expect(await screen.findByText(/Choose a tag to see its videos/)).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "anime, 2 videos" }));
        expect(await screen.findByRole("button", { name: "Pilot, watched" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Finale" })).toBeInTheDocument();
        // No video has both, so choosing it too would lead nowhere.
        expect(screen.queryByRole("button", { name: /^short/ })).not.toBeInTheDocument();
        expect(screen.getByRole("status")).toHaveTextContent("2 videos tagged “anime”");

        await user.click(screen.getByRole("button", { name: "movie, 1 video" }));
        await waitFor(() => expect(screen.queryByRole("button", { name: "Pilot, watched" })).not.toBeInTheDocument());
        expect(callsOf(calls, "get_tagged_videos").at(-1)).toEqual({ names: ["anime", "movie"] });
        const chosen = screen.getByRole("button", { name: "movie, 1 video" });
        expect(chosen).toHaveAttribute("aria-pressed", "true");
        expect(chosen).toHaveFocus();
        expect(screen.getByRole("status")).toHaveTextContent("1 video tagged “anime” and “movie”");

        await user.click(chosen);
        expect(await screen.findByRole("button", { name: "Pilot, watched" })).toBeInTheDocument();
    });

    it("filters by status and offers to show everything again", async () => {
        mockTags();
        const { user } = renderScreen(<Page initial={["anime"]} />);
        await user.click(await screen.findByRole("button", { name: "Watched" }));
        expect(screen.getByRole("status")).toHaveTextContent("Showing 1 of 2 videos tagged “anime”");
        expect(screen.queryByRole("button", { name: "Finale" })).not.toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "In progress" }));
        expect(screen.getByText("No videos match the filter")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Show all videos" }));
        expect(screen.getByRole("button", { name: "Finale" })).toBeInTheDocument();
    });

    it("lets go of a tag that no video has any more", async () => {
        mockTags(({ names }: { names: string[] }) =>
            names.length === 0 ? { videos: [], tags: [anime] } : { videos: [], tags: [] }
        );
        const { user } = renderScreen(<Page initial={["deleted"]} />);
        expect(await screen.findByText("No videos have these tags")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "deleted, 0 videos" }));
        expect(await screen.findByRole("button", { name: "anime, 2 videos" })).toBeInTheDocument();
    });

    it("says how to add tags when no video has one", async () => {
        mockTags({ videos: [], tags: [] });
        renderScreen(<Page />);
        expect(await screen.findByText("No tagged videos yet")).toBeInTheDocument();
    });

    it("offers to try again when the tags cannot be read", async () => {
        mockTags(() => {
            throw commandError("database", "database is locked");
        });
        renderScreen(<Page />);
        expect(await screen.findByText("database is locked")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
    });
});
