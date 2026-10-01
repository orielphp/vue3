import { describe, expect, it } from "vitest";

import { clampAlt, colorStyle, cssColor, dimension, gridBreakpoint, gridTrack, isStorableColorName, MAX_ALT_LENGTH } from "@/lib/richContentBelt";

// The editor's reading of the attributes the tail stores. Each table below is the same table as the
// server's (core's RichEditorTailTest): the two readings must agree, so a value one accepts and the
// other refuses is a defect in whichever table moved.

describe("cssColor", () => {
    it.each([
        ["#dc2626", "#dc2626"],
        ["#fff", "#fff"],
        ["#dc262680", "#dc262680"],
        ["transparent", "transparent"],
        ["oklch(0.577 0.245 27.325)", "oklch(0.577 0.245 27.325)"],
        ["rgb(220 38 38 / 50%)", "rgb(220 38 38 / 50%)"],
        ["  #fff  ", "#fff"],
    ])("keeps %s", (value, expected) => {
        expect(cssColor(value)).toBe(expected);
    });

    it.each([
        [""],
        ["#12345"],
        ["red;position:fixed"],
        ["rgb(var(--x))"],
        ["url(https://x.test)"],
        ["rgb(1 2 3 })"],
        ["rgb(1 2 3 \\)"],
        ['rgb(1 2 3 ")'],
        ["rgb(1 2 /* 3)"],
        ["rgb(1\n2 3)"],
        ["a".repeat(21)],
    ])("refuses %j", (value) => {
        expect(cssColor(value)).toBeUndefined();
    });

    it("trims as PHP does, so a no-break space the server keeps is not stripped here", () => {
        expect(cssColor(" #fff")).toBeUndefined();
        expect(cssColor("\t#fff\n")).toBe("#fff");
    });

    it("refuses null and undefined rather than reading them as a colour", () => {
        expect(cssColor(null)).toBeUndefined();
        expect(cssColor(undefined)).toBeUndefined();
    });
});

describe("isStorableColorName", () => {
    it.each([["brand"], ["brand-2"], ["#0ea5e9"], ["oklch(0.5 0.2 30)"]])("keeps %s", (name) => {
        expect(isStorableColorName(name)).toBe(true);
    });

    it.each([['a"b'], ["a;b"], ["1brand"], [""], ["a".repeat(33)]])("refuses %j", (name) => {
        expect(isStorableColorName(name)).toBe(false);
    });
});

describe("colorStyle", () => {
    it("writes exactly the two custom properties, in order", () => {
        expect(colorStyle("#dc2626", "#f87171")).toBe("--color: #dc2626; --dark-color: #f87171");
        expect(colorStyle("#0ea5e9")).toBe("--color: #0ea5e9; --dark-color: #0ea5e9");
    });

    it("writes nothing when either shade is not a colour", () => {
        expect(colorStyle("red;x")).toBeUndefined();
        expect(colorStyle("#fff", "url(x)")).toBeUndefined();
    });
});

describe("gridTrack", () => {
    it.each([["1", 1], ["2", 2], ["12", 12], [3, 3]])("keeps %j", (value, expected) => {
        expect(gridTrack(value)).toBe(expected);
    });

    it.each([["0"], ["13"], ["-1"], ["2.5"], ["3; x"], ["99999"], [""], [null]])("refuses %j", (value) => {
        expect(gridTrack(value)).toBeUndefined();
    });
});

describe("gridBreakpoint", () => {
    it.each([["default"], ["sm"], ["md"], ["lg"], ["xl"], ["2xl"]])("keeps %s", (value) => {
        expect(gridBreakpoint(value)).toBe(value);
    });

    it.each([["evil"], ['md"x'], [""], [null]])("refuses %j", (value) => {
        expect(gridBreakpoint(value)).toBeUndefined();
    });
});

describe("dimension", () => {
    it.each([["300", 300], ["300.5", 300.5], ["10000", 10000], [320, 320]])("keeps %j", (value, expected) => {
        expect(dimension(value)).toBe(expected);
    });

    it.each([["100000"], ["100%"], ["300px"], ["1e3"], ["0"], ["-5"], ["300; position: fixed"], [""], [null], [Number.NaN]])("refuses %j", (value) => {
        expect(dimension(value)).toBeUndefined();
    });
});

describe("clampAlt", () => {
    it("cuts to the thousand characters v5 allows, counting characters not bytes", () => {
        expect(clampAlt("a".repeat(1500))).toHaveLength(MAX_ALT_LENGTH);
        expect(Array.from(clampAlt("é".repeat(1200)) ?? "")).toHaveLength(MAX_ALT_LENGTH);
        expect(clampAlt("fine")).toBe("fine");
        expect(clampAlt(null)).toBeNull();
    });
});
