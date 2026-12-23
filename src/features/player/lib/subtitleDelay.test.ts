import { describe, expect, it } from "vitest";
import { formatSubtitleDelay } from "./subtitleDelay";

describe("formatSubtitleDelay", () => {
    it("shows seconds with the direction", () => {
        expect(formatSubtitleDelay(300)).toBe("+0.3 s");
        expect(formatSubtitleDelay(-1500)).toBe("−1.5 s");
        expect(formatSubtitleDelay(60_000)).toBe("+60 s");
        expect(formatSubtitleDelay(0)).toBe("0 s");
    });
});
