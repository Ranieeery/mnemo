import { describe, expect, it } from "vitest";
import { chapterIndexAt, chapterJump, chapterTitle } from "./chapters";

const chapters = [
    { startSeconds: 0, title: "Opening" },
    { startSeconds: 90, title: null },
    { startSeconds: 1300, title: "Ending" },
];

describe("chapterIndexAt", () => {
    it("finds the chapter playing", () => {
        expect(chapterIndexAt(chapters, 0)).toBe(0);
        expect(chapterIndexAt(chapters, 89.9)).toBe(0);
        expect(chapterIndexAt(chapters, 90)).toBe(1);
        expect(chapterIndexAt(chapters, 5000)).toBe(2);
        expect(chapterIndexAt([{ startSeconds: 10, title: null }], 5)).toBe(-1);
        expect(chapterIndexAt([], 5)).toBe(-1);
    });
});

describe("chapterTitle", () => {
    it("numbers the chapters without a title", () => {
        expect(chapterTitle(chapters, 0)).toBe("Opening");
        expect(chapterTitle(chapters, 1)).toBe("Chapter 2");
    });
});

describe("chapterJump", () => {
    it("goes to the next chapter, if there is one", () => {
        expect(chapterJump(chapters, 30, 1)).toBe(1);
        expect(chapterJump(chapters, 1400, 1)).toBe(-1);
    });

    it("goes back to the start of the chapter, or to the one before right after it started", () => {
        expect(chapterJump(chapters, 200, -1)).toBe(1);
        expect(chapterJump(chapters, 92, -1)).toBe(0);
        expect(chapterJump(chapters, 1, -1)).toBe(0);
    });

    it("has nowhere to go back to before the first chapter", () => {
        const late = [
            { startSeconds: 10, title: null },
            { startSeconds: 20, title: null },
        ];
        expect(chapterJump(late, 5, -1)).toBe(-1);
        expect(chapterJump(late, 5, 1)).toBe(0);
    });
});
