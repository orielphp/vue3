import { describe, expect, it, vi } from "vitest";
import { consoleSpies as spies } from "./console-guard";
import { columnOrderClasses, columnStartClasses, flexClasses, stackClasses } from "@/lib/gridClasses";
import { chartColorValue } from "@/lib/chart";
import { filtersBlockWidthClass, filtersDropdownClass, filtersModalWidthClass } from "@/lib/filterFormClasses";
import { confirmationWidthClass, modalWidthClass } from "@/lib/modalWidth";
import { pickerWidthClass } from "@/lib/pickerWidth";
import { switchTrackStyle } from "@/lib/switchAppearance";
import { cellClass } from "@/lib/tableClasses";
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
        ["columnOrderClasses", (n: string) => columnOrderClasses(n)],
        ["columnOrderClasses at a breakpoint", (n: string) => columnOrderClasses({ md: n })],
        ["columnStartClasses", (n: string) => columnStartClasses(n)],
        ["flexClasses align", (n: string) => flexClasses(undefined, n, undefined)],
        ["flexClasses verticalAlignment", (n: string) => flexClasses(undefined, undefined, n)],
        ["stackClasses align", (n: string) => stackClasses(n, undefined)],
        ["filtersBlockWidthClass", (n: string) => filtersBlockWidthClass(n)],
        ["filtersDropdownClass", (n: string) => filtersDropdownClass(n)],
        ["filtersModalWidthClass", (n: string) => filtersModalWidthClass(n)],
        ["modalWidthClass", (n: string) => modalWidthClass(n, false)],
        ["modalWidthClass as a sheet", (n: string) => modalWidthClass(n, true)],
        ["confirmationWidthClass", (n: string) => confirmationWidthClass(n)],
        ["pickerWidthClass", (n: string) => pickerWidthClass(n, "width")],
        ["cellClass verticalAlignment", (n: string) => cellClass({ verticalAlignment: n }, false)],
        ["switchTrackStyle", (n: string) => switchTrackStyle(true, { onColor: n })],
    ])("answers %s as an unknown name does", (_site, resolve) => {
        const answer = resolve(name);

        expect(answer).toEqual(resolve("zzz-unknown"));
        // A dev warning for the name is the same allowance an unknown name earns.
        spies.warn.mockClear();
    });
});

describe.each(INHERITED)("the chart colour %s", (name) => {
    it("reads the primary token, as an unknown colour does", () => {
        const read = vi.fn(() => "");
        vi.spyOn(window, "getComputedStyle").mockReturnValue({ getPropertyValue: read } as unknown as CSSStyleDeclaration);

        chartColorValue(document.body, name);
        spies.warn.mockClear();

        expect(read).toHaveBeenCalledWith("--primary");
    });
});
