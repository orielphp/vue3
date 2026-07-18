import { beforeEach, describe, expect, it } from "vitest";
import { ref } from "vue";
import { type ManagerColumn, useColumnManager } from "@/composables/orielColumnManager";
import type { TableTr } from "@/lib/tableTranslations";

// The English templates stand in for the wire strings; tr() returns the
// fallback it is handed, so the composable interpolates the real templates.
const tr: TableTr = (_key, fallback) => fallback;

function manager(columns: ManagerColumn[], tableId = "t") {
    return useColumnManager(ref(columns), tr, { tableId });
}

const keys = <T extends ManagerColumn>(columns: readonly T[]): string[] => columns.map((column) => column.key);

beforeEach(() => {
    window.localStorage.clear();
});

describe("defaults", () => {
    it("orders columns by declaration and hides toggledHiddenByDefault ones", () => {
        const m = manager([
            { key: "a" },
            { key: "r", reorderable: true },
            { key: "t", toggleable: true },
            { key: "h", toggleable: true, toggledHiddenByDefault: true },
        ]);

        expect(keys(m.orderedColumns.value)).toEqual(["a", "r", "t", "h"]);
        expect(keys(m.visibleColumns.value)).toEqual(["a", "r", "t"]);
        expect(m.isHidden("h")).toBe(true);
    });

    it("is unmanageable when no column is toggleable or reorderable", () => {
        const m = manager([{ key: "a" }, { key: "b" }]);

        expect(m.isManageable.value).toBe(false);
        expect(m.hasReorderable.value).toBe(false);
        expect(m.hasToggleable.value).toBe(false);
    });
});

describe("visibility", () => {
    it("toggles a toggleable column and ignores a non-toggleable one", () => {
        const m = manager([{ key: "a" }, { key: "t", toggleable: true }]);

        m.toggle("t");
        expect(keys(m.visibleColumns.value)).toEqual(["a"]);
        m.toggle("t");
        expect(keys(m.visibleColumns.value)).toEqual(["a", "t"]);

        m.toggle("a");
        expect(keys(m.visibleColumns.value)).toEqual(["a", "t"]);
    });
});

describe("reorder", () => {
    const cols: ManagerColumn[] = [
        { key: "a" },
        { key: "b", reorderable: true },
        { key: "c" },
        { key: "d", reorderable: true },
    ];

    it("permutes reorderable columns while anchoring fixed ones", () => {
        const m = manager(cols);

        m.move("d", "b");

        // b and d swap; a (index 0) and c (index 2) stay anchored.
        expect(keys(m.orderedColumns.value)).toEqual(["a", "d", "c", "b"]);
    });

    it("ignores a move whose source or target is not reorderable", () => {
        const m = manager(cols);

        m.move("a", "b");
        m.move("b", "c");
        expect(keys(m.orderedColumns.value)).toEqual(["a", "b", "c", "d"]);
    });

    it("applies a full reorderable order from a drag, anchoring fixed columns", () => {
        const m = manager(cols);

        m.applyReorderableOrder(["d", "b"]);
        expect(keys(m.orderedColumns.value)).toEqual(["a", "d", "c", "b"]);
    });

    it("ignores a drag sequence that is not a permutation of the reorderable keys", () => {
        const m = manager(cols);

        m.applyReorderableOrder(["b"]);
        m.applyReorderableOrder(["a", "b"]);
        expect(keys(m.orderedColumns.value)).toEqual(["a", "b", "c", "d"]);
    });
});

describe("reorder across a fixed column (ADR-0025 D2 hop-over)", () => {
    // A fixed column sits between reorderables, mirroring the demo layout where
    // the fixed avatar column separates the reorderable content columns.
    const cols: ManagerColumn[] = [
        { key: "r1", label: "R1", reorderable: true },
        { key: "f" },
        { key: "r2", label: "R2", reorderable: true },
        { key: "r3", label: "R3", reorderable: true },
    ];

    it("moves a reorderable across the fixed column, forward direction", () => {
        const m = manager(cols);

        // r1 hops the fixed f into r2's slot; f stays anchored at index 1.
        m.move("r1", "r2");
        expect(keys(m.orderedColumns.value)).toEqual(["r2", "f", "r1", "r3"]);
    });

    it("moves a reorderable across the fixed column, backward direction", () => {
        const m = manager(cols);

        // r2 hops the fixed f into r1's slot; the mirror of the forward case.
        m.move("r2", "r1");
        expect(keys(m.orderedColumns.value)).toEqual(["r2", "f", "r1", "r3"]);
    });

    it("moves the reorderable at the boundary adjacent to the fixed column", () => {
        const m = manager(cols);

        // r2 is the reorderable directly after the fixed f; moving it to r3
        // leaves f anchored and permutes only the reorderable slots.
        m.move("r2", "r3");
        expect(keys(m.orderedColumns.value)).toEqual(["r1", "f", "r3", "r2"]);
    });

    it("applies a full reorderable order with the fixed column interleaved", () => {
        const m = manager(cols);

        // A drag result reverses the reorderable order; f is rewoven back into
        // its declaration slot untouched.
        m.applyReorderableOrder(["r3", "r2", "r1"]);
        expect(keys(m.orderedColumns.value)).toEqual(["r3", "f", "r2", "r1"]);
    });

    it("steps a grabbed column across the fixed column, announcing the reorderable-slot basis", () => {
        const m = manager(cols);
        const press = (key: string): KeyboardEvent => new KeyboardEvent("keydown", { key });

        m.onReorderKeydown(press(" "), "r1");
        expect(m.announcement.value).toContain("Position 1 of 3");

        // Two right steps carry r1 past the fixed f to the last reorderable slot;
        // the position counts among the three reorderable slots, not all columns.
        m.onReorderKeydown(press("ArrowRight"), "r1");
        m.onReorderKeydown(press("ArrowRight"), "r1");
        expect(keys(m.orderedColumns.value)).toEqual(["r2", "f", "r3", "r1"]);
        expect(m.announcement.value).toBe("Moved R1 to position 3 of 3.");
    });
});

describe("persistence", () => {
    it("persists a customization and rehydrates it in a fresh instance", () => {
        const cols: ManagerColumn[] = [{ key: "a", reorderable: true }, { key: "b", reorderable: true }, { key: "t", toggleable: true }];

        const first = manager(cols, "shared");
        first.toggle("t");
        first.move("b", "a");

        const second = manager(cols, "shared");
        second.hydrate();

        expect(second.isHidden("t")).toBe(true);
        expect(keys(second.orderedColumns.value)).toEqual(["b", "a", "t"]);
    });

    it("reset restores defaults and clears the stored key", () => {
        const cols: ManagerColumn[] = [{ key: "a" }, { key: "t", toggleable: true }];

        const m = manager(cols, "resettable");
        m.toggle("t");
        expect(window.localStorage.getItem("oriel:columns:resettable")).not.toBeNull();

        m.reset();
        expect(keys(m.visibleColumns.value)).toEqual(["a", "t"]);
        expect(window.localStorage.getItem("oriel:columns:resettable")).toBeNull();
    });

    it("reads nothing and stays default when localStorage is empty", () => {
        const m = manager([{ key: "a" }, { key: "t", toggleable: true }], "empty");
        m.hydrate();

        expect(keys(m.visibleColumns.value)).toEqual(["a", "t"]);
    });
});

describe("keyboard grab-and-move", () => {
    const cols: ManagerColumn[] = [
        { key: "a" },
        { key: "b", label: "Bee", reorderable: true },
        { key: "c" },
        { key: "d", reorderable: true },
    ];

    function press(key: string): KeyboardEvent {
        return new KeyboardEvent("keydown", { key });
    }

    it("grabs, moves, and drops with the arrow keys, announcing each phase", () => {
        const m = manager(cols);

        m.onReorderKeydown(press(" "), "b");
        expect(m.grabbedKey.value).toBe("b");
        expect(m.announcement.value).toContain("Grabbed Bee");
        expect(m.announcement.value).toContain("Position 1 of 2");

        m.onReorderKeydown(press("ArrowRight"), "b");
        expect(keys(m.orderedColumns.value)).toEqual(["a", "d", "c", "b"]);
        expect(m.announcement.value).toBe("Moved Bee to position 2 of 2.");

        m.onReorderKeydown(press(" "), "b");
        expect(m.grabbedKey.value).toBeNull();
        expect(m.announcement.value).toBe("Dropped Bee at position 2 of 2.");
    });

    it("restores the original order when cancelled with Escape", () => {
        const m = manager(cols);

        m.onReorderKeydown(press("Enter"), "b");
        m.onReorderKeydown(press("ArrowRight"), "b");
        m.onReorderKeydown(press("Escape"), "b");

        expect(m.grabbedKey.value).toBeNull();
        expect(keys(m.orderedColumns.value)).toEqual(["a", "b", "c", "d"]);
        expect(m.announcement.value).toBe("Reordering cancelled. Bee returned to position 1 of 2.");
    });

    it("does not grab a non-reorderable column", () => {
        const m = manager(cols);

        m.onReorderKeydown(press(" "), "a");
        expect(m.grabbedKey.value).toBeNull();
    });
});
