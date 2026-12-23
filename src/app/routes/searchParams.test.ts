import { describe, expect, it } from "vitest";
import { validateFolderSearch, validateTagsSearch } from "./searchParams";

describe("validateFolderSearch", () => {
    it("keeps a valid sort and status filter", () => {
        expect(validateFolderSearch({ path: "D:\\Show", sort: "duration-desc", status: "watched" })).toEqual({
            path: "D:\\Show",
            sort: "duration-desc",
            status: "watched",
        });
    });

    it("drops unknown values, so the folder falls back to its defaults", () => {
        expect(validateFolderSearch({ path: "D:\\Show", q: "pilot", sort: "size", status: 3 })).toEqual({
            path: "D:\\Show",
            q: "pilot",
        });
    });
});

describe("validateTagsSearch", () => {
    it("keeps the chosen tags once each, and the status filter", () => {
        expect(validateTagsSearch({ tags: ["anime", "2024", "anime"], status: "unwatched" })).toEqual({
            tags: ["anime", "2024"],
            status: "unwatched",
        });
    });

    it("drops what is not a tag name", () => {
        expect(validateTagsSearch({ tags: [1, "", null] })).toEqual({});
        expect(validateTagsSearch({ tags: "anime", status: "all videos" })).toEqual({});
    });
});
