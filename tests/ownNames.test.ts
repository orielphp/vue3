import { describe, expect, it } from "vitest";
import { consoleSpies as spies } from "./console-guard";
import { actionSizeClass, iconSizeClass, sizeClass, weightClass } from "@/lib/displayTuners";
import { calloutSurface, modalIconClass, surfaceColor, tagSurfaceClass, textColor, textColorClass } from "@/lib/colorVariant";

/**
 * A name from the wire that happens to be an inherited member of Object ("constructor", "toString",
 * "__proto__") must answer what an unknown name answers, never Object's own function. Each site is
 * read against an unknown name as its control.
 */
const INHERITED = ["constructor", "toString", "hasOwnProperty", "__proto__", "valueOf"];

describe.each(INHERITED)("the inherited name %s", (name) => {
    it.each([
        ["textColorClass", (n: string) => textColorClass(n)],
        ["surfaceColor", (n: string) => surfaceColor(n, "test")],
        ["textColor", (n: string) => textColor(n, "test")],
        ["calloutSurface", (n: string) => calloutSurface(n)],
        ["tagSurfaceClass", (n: string) => tagSurfaceClass(n)],
        ["modalIconClass", (n: string) => modalIconClass(n)],
        ["weightClass", (n: string) => weightClass(n)],
        ["sizeClass", (n: string) => sizeClass(n)],
        ["actionSizeClass", (n: string) => actionSizeClass(n)],
        ["iconSizeClass", (n: string) => iconSizeClass(n)],
    ])("answers %s as an unknown name does", (_site, resolve) => {
        const answer = resolve(name);

        expect(answer).toEqual(resolve("zzz-unknown"));
        // A dev warning for the name is the same allowance an unknown name earns.
        spies.warn.mockClear();
    });
});
