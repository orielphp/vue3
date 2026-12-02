import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    findCollapsibleContainer,
    flattenLayoutColumns,
    isLayoutContainer,
    type LayoutNode,
    resetUnknownContainerWarnings,
} from "@/lib/layoutColumns";
import { consoleSpies } from "./console-guard";
import { isRecordLinkEligible, recordLinkColumnKey } from "@/lib/recordLink";
import { splitClasses, stackClasses } from "@/lib/gridClasses";

/**
 * Columns layout on the client: flattening, the anchor-descent matrix, and the bounded class
 * tables.
 */

const text = (key: string) => ({ key });
const image = (key: string) => ({ key, type: "image" });
const editable = (key: string) => ({ key, type: "toggle" });
const linked = (key: string) => ({ key, url: "/x/{key}" });
const acting = (key: string) => ({ key, action: { type: "action", props: {} } });
const copyable = (key: string) => ({ key, type: "color", copyable: true });

const split = (...children: LayoutNode[]) => ({ type: "split", children });
const stack = (...children: LayoutNode[]) => ({ type: "stack", children });
const panel = (...children: LayoutNode[]) => ({ type: "panel", children });
const grid = (...children: LayoutNode[]) => ({ type: "grid", children });

beforeEach(() => resetUnknownContainerWarnings());

describe("telling a container from a column", () => {
    it("keys on children, not on type, so an unknown container is still a container", () => {
        expect(isLayoutContainer({ type: "carousel", children: [] } as LayoutNode)).toBe(true);
        expect(isLayoutContainer(text("a"))).toBe(false);
        // A column whose type happens to name a container is still a column,
        // because it has no children.
        expect(isLayoutContainer({ key: "split" } as LayoutNode)).toBe(false);
    });
});

describe("flattening (L2: children are the unit)", () => {
    it("returns every column in document order, at any depth", () => {
        const nodes = [
            split(image("avatar"), stack(text("title"), panel(grid(text("body"), text("when"))))),
            text("footer"),
        ];

        expect(flattenLayoutColumns(nodes).map((column) => column.key)).toEqual([
            "avatar",
            "title",
            "body",
            "when",
            "footer",
        ]);
    });

    it("skips an unknown container whole, and warns once rather than per row", () => {
        const warn = consoleSpies.warn;
        const nodes = [split(text("title"), { type: "carousel", children: [text("hidden")] })];

        // Twice, as two rows would: the flattened list is stable and the
        // console does not fill up.
        expect(flattenLayoutColumns(nodes).map((column) => column.key)).toEqual(["title"]);
        expect(flattenLayoutColumns(nodes).map((column) => column.key)).toEqual(["title"]);

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]![0]).toContain("carousel");

        warn.mockClear();
    });

    it("excludes an unknown container's children so the anchor cannot land on an unrendered cell", () => {
        // The only TEXT column hides inside the unknown container. If flatten
        // included it, recordLinkColumnKey would anchor a cell that never
        // renders and the row would silently lose its link.
        const nodes = [split(image("avatar"), { type: "carousel", children: [text("title")] })];

        expect(recordLinkColumnKey(flattenLayoutColumns(nodes))).toBe("avatar");
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining("carousel"));
        consoleSpies.warn.mockClear();
    });
});

describe("the anchor descent matrix (ADR-0033 L1, extended across containers)", () => {
    // Each case is a container arrangement plus the key the row anchor must
    // land on. The rule never changes with depth: first eligible TEXT column in
    // flattened document order, else first eligible column of any type, else
    // no anchor at all.
    const cases: Array<[string, LayoutNode[], string | undefined]> = [
        ["a flat list, unchanged from the headed mode", [text("a"), text("b")], "a"],
        ["one level down", [split(text("a"), text("b"))], "a"],
        ["two levels down", [split(stack(text("a")))], "a"],
        ["four levels down", [split(stack(panel(grid(text("deep")))))], "deep"],
        ["past an image to the first text sibling", [split(image("avatar"), text("title"))], "title"],
        ["past an image in a DIFFERENT container", [split(image("avatar"), stack(text("title")))], "title"],
        ["past a linked column, which would nest an anchor", [split(linked("a"), text("b"))], "b"],
        ["past an acting column, which would nest a button", [split(acting("a"), text("b"))], "b"],
        ["past an editable column, which renders a control", [split(editable("a"), text("b"))], "b"],
        ["past a copyable swatch, which renders a copy button", [split(copyable("a"), text("b"))], "b"],
        ["onto an image when the tree declares no text column", [split(image("avatar"), editable("on"))], "avatar"],
        ["nowhere when every column in the tree is interactive", [split(linked("a"), stack(editable("b")))], undefined],
        [
            "onto the first text column even when a later container holds one too",
            [split(text("first")), panel(text("second"))],
            "first",
        ],
        [
            "past interactive columns spread across sibling containers",
            [stack(editable("a")), stack(linked("b")), stack(text("c"))],
            "c",
        ],
    ];

    it.each(cases)("descends %s", (_label, nodes, expected) => {
        expect(recordLinkColumnKey(flattenLayoutColumns(nodes))).toBe(expected);
    });

    it("agrees with the per-column predicate at every depth", () => {
        const nodes = [split(linked("a"), stack(editable("b"), text("c"), copyable("d")))];
        const flat = flattenLayoutColumns(nodes);

        expect(flat.filter(isRecordLinkEligible).map((column) => column.key)).toEqual(["c"]);
    });
});

describe("the collapsible container", () => {
    it("finds the one marked container, nested or not", () => {
        expect(findCollapsibleContainer([split(text("a"))])).toBeUndefined();

        const nested = { type: "panel", children: [text("b")], collapsible: true };

        expect(findCollapsibleContainer([split(text("a"), nested)])).toBe(nested);
    });
});

describe("the bounded class tables", () => {
    it("stacks a split below its breakpoint and rows it from there", () => {
        expect(splitClasses("md")).toEqual(["flex", "flex-col gap-2 md:flex-row md:items-center md:gap-3"]);
        expect(splitClasses(undefined)).toEqual(["flex", "flex-row items-center gap-3"]);
    });

    it("falls back to horizontal on an out-of-vocabulary breakpoint, and says so", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        expect(splitClasses("tablet")).toEqual(["flex", "flex-row items-center gap-3"]);
        expect(warn).toHaveBeenCalled();

        warn.mockRestore();
    });

    it("maps each stack rhythm tier and each alignment", () => {
        expect(stackClasses(undefined, undefined)).toEqual(["flex", "flex-col", "items-start"]);
        expect(stackClasses(undefined, 1)).toEqual(["flex", "flex-col", "items-start", "gap-1"]);
        expect(stackClasses(undefined, 2)).toEqual(["flex", "flex-col", "items-start", "gap-2"]);
        expect(stackClasses("end", 3)).toEqual(["flex", "flex-col", "items-end", "gap-3"]);
    });

    it("ignores an out-of-vocabulary rhythm tier rather than emitting a class nothing defines", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        expect(stackClasses(undefined, 9)).toEqual(["flex", "flex-col", "items-start"]);
        expect(warn).toHaveBeenCalled();

        warn.mockRestore();
    });
});
