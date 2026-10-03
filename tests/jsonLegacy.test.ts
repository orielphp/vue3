import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe("a browser without JSON.rawJSON", () => {
    it("sends a BigInt as a digit string, and still compares the seed against the form", async () => {
        const original = (JSON as { rawJSON?: unknown }).rawJSON;
        (JSON as { rawJSON?: unknown }).rawJSON = undefined;
        vi.resetModules();

        try {
            const { parseJson, stringifyJson } = await import("@/lib/json");
            const text = stringifyJson({ id: 9007199254740993n });

            expect(text).toBe('{"id":"9007199254740993"}');
            expect(stringifyJson(parseJson(text))).toBe(text);
        } finally {
            (JSON as { rawJSON?: unknown }).rawJSON = original;
        }
    });
});

describe("a reviver without context", () => {
    it("leaves an unsafe integer a rounded number rather than throwing", async () => {
        vi.resetModules();
        const { parseJson } = await import("@/lib/json");
        const parse = JSON.parse;
        vi.spyOn(JSON, "parse").mockImplementation((text, reviver) =>
            parse(text, reviver && ((key, value) => reviver(key, value))),
        );

        expect(parseJson('{"id":9007199254740993}')).toEqual({ id: 9007199254740992 });
    });
});
