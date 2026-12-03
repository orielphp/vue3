import { describe, expect, it } from "vitest";
import { getPath, nestDotted, setPath } from "@/lib/dottedPath";

describe("getPath", () => {
    it("reads through nested objects and arrays", () => {
        expect(getPath({ a: { b: [{ c: 1 }] } }, ["a", "b", "0", "c"])).toBe(1);
    });

    it("answers the root for an empty path", () => {
        const root = { a: 1 };

        expect(getPath(root, [])).toBe(root);
    });

    it("answers undefined once a segment leaves an object", () => {
        expect(getPath({ a: 1 }, ["a", "b"])).toBeUndefined();
        expect(getPath({ a: null }, ["a", "b"])).toBeUndefined();
        expect(getPath({}, ["x", "y"])).toBeUndefined();
    });

    it("reads an own key named like an Object member as data", () => {
        expect(getPath({ constructor: { x: 2 } }, ["constructor", "x"])).toBe(2);
        expect(getPath({ toString: "s" }, ["toString"])).toBe("s");
    });
});

describe("setPath", () => {
    it("creates the objects on the way", () => {
        const root: Record<string, unknown> = {};

        setPath(root, ["a", "b", "c"], 1);

        expect(root).toEqual({ a: { b: { c: 1 } } });
    });

    it("keeps a sibling and replaces a scalar that is in the way", () => {
        const root: Record<string, unknown> = { a: { keep: 1, b: 5 } };

        setPath(root, ["a", "b", "c"], 2);

        expect(root).toEqual({ a: { keep: 1, b: { c: 2 } } });
    });

    it("writes into an array held on the path", () => {
        const root: Record<string, unknown> = { rows: [{ x: 1 }] };

        setPath(root, ["rows", "0", "x"], 9);

        expect(root).toEqual({ rows: [{ x: 9 }] });
    });

    it("does nothing for an empty path", () => {
        const root: Record<string, unknown> = { a: 1 };

        setPath(root, [], 2);

        expect(root).toEqual({ a: 1 });
    });

    it("writes a segment named like an Object member as data", () => {
        const root: Record<string, unknown> = {};

        setPath(root, ["constructor", "name"], "n");
        setPath(root, ["toString"], "s");

        expect(root).toEqual({ constructor: { name: "n" }, toString: "s" });
        expect(Object.prototype.hasOwnProperty.call(root, "constructor")).toBe(true);
    });
});

describe("nestDotted", () => {
    it("nests a dotted name and leaves a flat one", () => {
        expect(nestDotted({ "team.name": "a", "team.size": 2, title: "t" })).toEqual({ team: { name: "a", size: 2 }, title: "t" });
    });

    it("lets a later scalar replace an earlier nesting, as the loops always did", () => {
        expect(nestDotted({ "a.b": 1, a: 2 })).toEqual({ a: 2 });
    });
});
