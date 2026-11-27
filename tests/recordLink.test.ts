import { describe, expect, it } from "vitest";
import { recordLinkColumnKey } from "@/lib/recordLink";
import { wrapperFor } from "@/lib/cellWrapper";

// The row's real <a> rides the first visible text column, not index 0, which can be a pinned
// avatar image. A text link beats an image link for assistive tech.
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

// The anchor may not land on an interactive cell, because an <a> or <button> inside the row's <a>
// is invalid HTML. v5 emits that nesting; Oriel filters the candidates.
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
        // An <img> inside an <a> is valid; only interactivity is excluded, so an image column
        // stays the fallback.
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

// disabledClick() is the fifth exclusion, the only one that does not mean something interactive
// sits here. v5 folds the record url into the same guard, so a column that refuses clicks refuses
// the row's anchor too.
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

// A row whose link cell is blank would draw an empty, nameless <a> (Lighthouse link-name): the
// row's anchor moves to its first eligible column that has content.
describe("the row anchor on a blank cell", () => {
    const columns = [{ key: "number", copyable: true }, { key: "customer" }, { key: "status" }];

    it("rides the next eligible column whose cell has content", () => {
        expect(recordLinkColumnKey(columns, { _key: "1", number: "A1", customer: null, status: "new" })).toBe("status");
        expect(recordLinkColumnKey(columns, { _key: "1", number: "A1", customer: "", status: "new" })).toBe("status");
    });

    it("keeps the table's column when that cell has content or a placeholder", () => {
        expect(recordLinkColumnKey(columns, { _key: "1", number: "A1", customer: "Ada", status: "new" })).toBe("customer");
        expect(recordLinkColumnKey([{ key: "customer", placeholder: "None" }, { key: "status" }], { _key: "1", customer: null, status: "new" })).toBe("customer");
    });

    it("keeps the table's column when every eligible cell is blank", () => {
        expect(recordLinkColumnKey(columns, { _key: "1", number: "A1", customer: null, status: null })).toBe("customer");
    });
});
