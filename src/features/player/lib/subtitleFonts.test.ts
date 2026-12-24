import { describe, expect, it } from "vitest";
import { unpackFonts } from "./subtitleFonts";

describe("unpackFonts", () => {
    it("splits the fonts by their lengths", () => {
        const packed = new Uint8Array([3, 0, 0, 0, 7, 8, 9, 0, 0, 0, 0, 1, 0, 0, 0, 1]).buffer;
        expect(unpackFonts(packed).map((font) => [...font])).toEqual([[7, 8, 9], [], [1]]);
        expect(unpackFonts(new ArrayBuffer(0))).toEqual([]);
    });

    it("refuses bytes cut short", () => {
        expect(() => unpackFonts(new Uint8Array([9, 0, 0, 0, 1]).buffer)).toThrow();
    });
});
