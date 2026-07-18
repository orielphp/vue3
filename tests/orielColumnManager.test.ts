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
