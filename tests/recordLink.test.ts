import { describe, expect, it } from "vitest";
import { recordLinkColumnKey } from "@/lib/recordLink";
import { wrapperFor } from "@/lib/cellWrapper";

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

// ADR-0033 L1: the anchor may not land on an interactive cell, because an <a>
// or a <button> nested inside the row's <a> is invalid HTML5. Filament v5 emits
// exactly that nesting; Oriel filters the candidates instead.
describe("recordLinkColumnKey under ADR-0033 anchor precedence", () => {
    it("skips a column carrying its own static url and hops to the next eligible one", () => {
        expect(
            recordLinkColumnKey([{ key: "title", url: "/docs/{key}" }, { key: "summary" }]),
        ).toBe("summary");
    });

    it("skips a column whose cells carry a per-record url", () => {
        expect(
            recordLinkColumnKey([{ key: "owner", urlPerRecord: true }, { key: "summary" }]),
        ).toBe("summary");
    });

    it("skips a column whose cell is an action button", () => {
        expect(
            recordLinkColumnKey([{ key: "archive", action: { type: "action" } }, { key: "summary" }]),
        ).toBe("summary");
    });

    it("skips every editable column type", () => {
        for (const type of ["toggle", "select", "text-input"]) {
            expect(recordLinkColumnKey([{ key: "edited", type }, { key: "summary" }])).toBe("summary");
        }
    });

    it("never falls back onto a checkbox column, which is editable like the rest", () => {
        expect(recordLinkColumnKey([{ key: "done", type: "checkbox" }, { key: "avatar", type: "image" }])).toBe("avatar");
    });

    it("renders no row anchor when every visible column is interactive", () => {
        // The correct answer is no anchor, not a wrong anchor: the guarded row
        // click still navigates, and nothing nests.
        expect(
            recordLinkColumnKey([
                { key: "done", type: "toggle" },
                { key: "title", url: "/docs/1" },
                { key: "archive", action: { type: "action" } },
            ]),
        ).toBeUndefined();
    });

    it("still falls back to a non-text DISPLAY column, which nests legally", () => {
        // An <img> inside an <a> is valid; only interactivity is excluded. This
        // is the ADR-0017 D5 amendment fallback, preserved.
        expect(
            recordLinkColumnKey([{ key: "done", type: "toggle" }, { key: "avatar", type: "image" }]),
        ).toBe("avatar");
    });

    it("proves no combination of props yields two nested interactive wrappers", () => {
        // The exhaustive matrix: for every column that would render its own
        // interactive wrapper, it must never also be chosen as the row anchor.
        const interactive = [
            { key: "a", url: "/x" },
            { key: "b", urlPerRecord: true },
            { key: "c", action: { type: "action" } },
            { key: "d", type: "toggle" },
            { key: "e", type: "select" },
            { key: "f", type: "text-input" },
        ];

        for (const column of interactive) {
            expect(recordLinkColumnKey([column])).toBeUndefined();
            expect(recordLinkColumnKey([column, { key: "plain" }])).toBe("plain");
        }
    });
});

// ADR-0082: disabledClick() is the fifth exclusion, and it is the only one that
// does not mean "something interactive already sits here". v5 folds the record
// url into the same guard (index.blade.php:2334-2340 at v5.8.2), so a column
// that refuses clicks refuses the row's anchor too.
describe("recordLinkColumnKey with disabledClick", () => {
    it("never anchors the row on a column whose click is disabled", () => {
        expect(recordLinkColumnKey([{ key: "name", disabledClick: true }])).toBeUndefined();
    });

    it("moves the anchor to the next eligible column", () => {
        expect(
            recordLinkColumnKey([{ key: "name", disabledClick: true }, { key: "email" }]),
        ).toBe("email");
    });

    it("POSITIVE CONTROL: the same column anchors the row without the flag", () => {
        expect(recordLinkColumnKey([{ key: "name" }])).toBe("name");
    });
});

describe("wrapperFor with disabledClick", () => {
    const row = { _key: "1", _url: "/records/1" };

    it("renders plain content even when the column carries its own url", () => {
        expect(wrapperFor({ key: "name", url: "/x/{key}", disabledClick: true }, row, "name")).toBe("none");
    });

    it("renders plain content even when the column carries its own action", () => {
        expect(
            wrapperFor({ key: "name", action: { type: "action" } as never, disabledClick: true }, row, "name"),
        ).toBe("none");
    });

    it("POSITIVE CONTROL: the same columns wrap without the flag", () => {
        expect(wrapperFor({ key: "name", url: "/x/{key}" }, row, "name")).toBe("cell-link");
        expect(wrapperFor({ key: "name", action: { type: "action" } as never }, row, "name")).toBe("cell-action");
    });
});
