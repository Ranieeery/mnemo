import { describe, expect, it } from "vitest";
import type { VideoEntry } from "../ipc/bindings";
import { entryFixture, videoFixture } from "../test/fixtures";
import { isStatusFilter, matchesStatus } from "./statusFilter";

const read = (id: number, overrides: Parameters<typeof videoFixture>[0] = {}) =>
    entryFixture(videoFixture({ id, ...overrides }));

describe("matchesStatus", () => {
    const watched = read(1, { isWatched: true, watchProgressSeconds: 1500 });
    const started = read(2, { watchProgressSeconds: 30 });
    const fresh = read(3);
    const notRead: VideoEntry = { path: "D:\\Show\\Extra.mkv", name: "Extra.mkv", video: null };

    it.each([
        ["watched", [watched]],
        ["in-progress", [started]],
        ["unwatched", [fresh, notRead]],
        ["all", [watched, started, fresh, notRead]],
    ] as const)("keeps %s videos", (status, expected) => {
        expect([watched, started, fresh, notRead].filter((entry) => matchesStatus(entry, status))).toEqual(expected);
    });
});

describe("isStatusFilter", () => {
    it("recognizes the filters", () => {
        expect(isStatusFilter("in-progress")).toBe(true);
        expect(isStatusFilter("finished")).toBe(false);
        expect(isStatusFilter(undefined)).toBe(false);
    });
});
