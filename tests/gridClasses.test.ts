import { describe, expect, it } from "vitest";
import { columnSpanClasses, gridColumnsClasses } from "@/lib/gridClasses";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

// The ADR-0028 literal class tables: every wire shape maps to classes that
// exist verbatim in source (and therefore in dist, where the host's Tailwind
// @source scan picks them up).

describe("gridColumnsClasses", () => {
    it("maps the absent prop to the container default with bare semantics", () => {
        expect(gridColumnsClasses(undefined, 2)).toEqual(["grid-cols-1", "lg:grid-cols-2"]);
        expect(gridColumnsClasses(undefined, 1)).toEqual(["grid-cols-1"]);
    });

    it("maps a bare integer to the lg-up shorthand", () => {
        expect(gridColumnsClasses(3, 2)).toEqual(["grid-cols-1", "lg:grid-cols-3"]);
        expect(gridColumnsClasses(12, 2)).toEqual(["grid-cols-1", "lg:grid-cols-12"]);
        expect(gridColumnsClasses(1, 2)).toEqual(["grid-cols-1"]);
    });

    it("maps a breakpoint object mobile-first with an implicit single-column base", () => {
        expect(gridColumnsClasses({ md: 2, xl: 4 }, 2)).toEqual([
            "grid-cols-1",
            "md:grid-cols-2",
            "xl:grid-cols-4",
        ]);
        expect(gridColumnsClasses({ "default": 3, "2xl": 6 }, 2)).toEqual([
            "grid-cols-3",
            "2xl:grid-cols-6",
        ]);
    });

    it("warns and ignores out-of-vocabulary entries", () => {
        expect(gridColumnsClasses({ md: 2, xs: 3 }, 2)).toEqual(["grid-cols-1", "md:grid-cols-2"]);
        expect(spies.warn).toHaveBeenCalledOnce();
        spies.warn.mockClear();

        expect(gridColumnsClasses(13, 2)).toEqual(["grid-cols-1", "lg:grid-cols-2"]);
        expect(spies.warn).toHaveBeenCalledOnce();
        spies.warn.mockClear();

        expect(gridColumnsClasses("wide", 1)).toEqual(["grid-cols-1"]);
        expect(spies.warn).toHaveBeenCalledOnce();
        spies.warn.mockClear();
    });
});

describe("columnSpanClasses", () => {
    it("maps the absent prop and the implicit span of 1 to no classes", () => {
        expect(columnSpanClasses(undefined)).toEqual([]);
        expect(columnSpanClasses(1)).toEqual([]);
    });

    it("maps a bare integer or full to the lg-up shorthand", () => {
        expect(columnSpanClasses(2)).toEqual(["col-span-1", "lg:col-span-2"]);
        expect(columnSpanClasses("full")).toEqual(["col-span-1", "lg:col-span-full"]);
    });

    it("maps a breakpoint object with an implicit base span", () => {
        expect(columnSpanClasses({ md: 2, xl: 3 })).toEqual([
            "col-span-1",
            "md:col-span-2",
            "xl:col-span-3",
        ]);
        expect(columnSpanClasses({ "default": "full" })).toEqual(["col-span-full"]);
        expect(columnSpanClasses({ "default": 2, "2xl": "full" })).toEqual([
            "col-span-2",
            "2xl:col-span-full",
        ]);
    });

    it("warns and ignores out-of-vocabulary values", () => {
        expect(columnSpanClasses(0)).toEqual([]);
        expect(spies.warn).toHaveBeenCalledOnce();
        spies.warn.mockClear();

        expect(columnSpanClasses({ md: "wide" })).toEqual([]);
        expect(spies.warn).toHaveBeenCalledOnce();
        spies.warn.mockClear();
    });
});
