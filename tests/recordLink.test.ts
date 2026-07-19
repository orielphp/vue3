import { describe, expect, it } from "vitest";
import { recordLinkColumnKey } from "@/lib/recordLink";

// ADR-0017 D5 amendment (2026-07-19): the row's real <a> link rides the first
// visible TEXT column, not positional index 0, which became the pinned avatar
// image under ADR-0025. A text link beats an image link for assistive tech.
describe("recordLinkColumnKey", () => {
    it("picks the first visible text column", () => {
        expect(
            recordLinkColumnKey([{ key: "avatar", type: "image" }, { key: "name" }, { key: "email", type: "text" }]),
        ).toBe("name");
    });

    it("skips leading image and icon columns to reach the first text column", () => {
        expect(
            recordLinkColumnKey([{ key: "avatar", type: "image" }, { key: "status", type: "icon" }, { key: "title", type: "text" }]),
        ).toBe("title");
    });

    it("falls back to the first visible column when none is text", () => {
        expect(recordLinkColumnKey([{ key: "avatar", type: "image" }, { key: "status", type: "icon" }])).toBe("avatar");
    });

    it("treats a missing type as text", () => {
        expect(recordLinkColumnKey([{ key: "name" }])).toBe("name");
    });

    it("takes the next visible text column when the first text column is hidden", () => {
        // The caller passes already-visible columns, so a hidden Name is simply
        // absent and the anchor moves to the next visible text column (email).
        expect(recordLinkColumnKey([{ key: "avatar", type: "image" }, { key: "email", type: "text" }])).toBe("email");
    });

    it("returns undefined when there are no columns", () => {
        expect(recordLinkColumnKey([])).toBeUndefined();
    });
});
