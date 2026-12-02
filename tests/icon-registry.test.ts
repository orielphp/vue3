import { describe, expect, it } from "vitest";
import { registerIcons, resolveIcon } from "@/lib/iconRegistry";
import { consoleSpies } from "./console-guard";

// R5-08: an icon name can be record data (an icon column whose closure returns the state), so a name
// such as "constructor" must not resolve to a member Object.prototype lends the registry.
describe("resolveIcon", () => {
    it("answers null for a name only Object.prototype knows, with the development warning", () => {
        for (const inherited of ["constructor", "toString", "hasOwnProperty", "__proto__"]) {
            consoleSpies.warn.mockClear();

            expect(resolveIcon(inherited)).toBeNull();
            expect(consoleSpies.warn).toHaveBeenCalledTimes(1);
        }

        consoleSpies.warn.mockClear();
    });

    it("still answers a registered name, and a name a host registers", () => {
        const custom = { render: () => null };

        registerIcons({ "my-glyph": custom });

        expect(resolveIcon("circle-check")).not.toBeNull();
        expect(resolveIcon("my-glyph")).toBe(custom);
    });
});
