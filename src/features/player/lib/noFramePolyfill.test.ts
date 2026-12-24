import { expect, it } from "vitest";
import jassub from "../../../../node_modules/jassub/package.json";

it("keeps the GPL polyfill of JASSUB out of the app", async () => {
    // Resolved through the alias in `vite.config.ts`, as in the build.
    const polyfill: object = await import("rvfc-polyfill");
    expect(polyfill).toHaveProperty("isStandIn", true);
});

it("knows every dependency JASSUB brings", () => {
    // A new one needs its license checked and listed in the notices before it ships.
    expect(Object.keys(jassub.dependencies).sort()).toEqual(["abslink", "lfa-ponyfill", "rvfc-polyfill", "throughput"]);
});
