import { beforeEach, describe, expect, it } from "vitest";
import { ref } from "vue";
import { type ManagerColumn, useColumnManager } from "@/composables/orielColumnManager";
import type { TableTr } from "@/lib/tableTranslations";

// The English templates stand in for the wire strings; tr() returns the
// fallback it is handed, so the composable interpolates the real templates.
const tr: TableTr = (_key, fallback) => fallback;

// The table-level reorder switch defaults on for the reorder specs; a column opts out of the
// reorderable run with fixed(), and the fixed block pins to the start edge.
function manager(columns: ManagerColumn[], tableId = "t", reorderable = true) {
    return useColumnManager(ref(columns), tr, { tableId, reorderable });
}

const keys = <T extends ManagerColumn>(columns: readonly T[]): string[] => columns.map((column) => column.key);

beforeEach(() => {
    window.localStorage.clear();
});

describe("defaults", () => {
    it("pins fixed columns to the start edge and orders the rest by declaration", () => {
        const m = manager([
            { key: "a" },
            { key: "f", fixed: true },
            { key: "t", toggleable: true },
            { key: "h", toggleable: true, toggledHiddenByDefault: true },
        ]);

        // f is declared second but renders first: fixed pins to the start edge.
        expect(keys(m.orderedColumns.value)).toEqual(["f", "a", "t", "h"]);
        expect(keys(m.visibleColumns.value)).toEqual(["f", "a", "t"]);
        expect(m.isHidden("h")).toBe(true);
    });

    it("leaves fixed() inert and keeps declaration order when the table is not reorderable", () => {
        const m = manager([{ key: "a" }, { key: "f", fixed: true }, { key: "b" }], "t", false);

        expect(keys(m.orderedColumns.value)).toEqual(["a", "f", "b"]);
        expect(m.hasReorderable.value).toBe(false);
        expect(keys(m.reorderableColumns.value)).toEqual([]);
    });

    it("is not manageable when nothing is toggleable and the table is not reorderable", () => {
        const m = manager([{ key: "a" }, { key: "b" }], "t", false);

        expect(m.isManageable.value).toBe(false);
        expect(m.hasReorderable.value).toBe(false);
        expect(m.hasToggleable.value).toBe(false);
    });

    it("is reorderable when the table opts in, even with no toggleable column", () => {
        const m = manager([{ key: "a" }, { key: "b" }]);

        expect(m.hasReorderable.value).toBe(true);
        expect(m.isManageable.value).toBe(true);
        expect(m.hasToggleable.value).toBe(false);
        expect(m.isReorderableColumn("a")).toBe(true);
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

describe("fixed edge-pinning and the reorderable region", () => {
    it("pins every fixed column to the start edge in declaration order", () => {
        const m = manager([{ key: "a" }, { key: "f1", fixed: true }, { key: "b" }, { key: "f2", fixed: true }, { key: "c" }]);

        expect(keys(m.orderedColumns.value)).toEqual(["f1", "f2", "a", "b", "c"]);
        expect(keys(m.reorderableColumns.value)).toEqual(["a", "b", "c"]);
        expect(m.isReorderableColumn("f1")).toBe(false);
        expect(m.isReorderableColumn("a")).toBe(true);
    });

    it("renders a fixed column declared LAST pinned to the start edge (edge-pinning)", () => {
        // The demo layout: the avatar column is declared last but fixed(), so it must pin to the
        // start.
        const m = manager([{ key: "name" }, { key: "email" }, { key: "avatar", fixed: true }]);

        expect(keys(m.orderedColumns.value)).toEqual(["avatar", "name", "email"]);
    });
});

describe("hidden columns and the reorderable run", () => {
    // Mirrors the demo layout: avatar fixed, subscribed toggleable +
    // hidden-by-default, the rest reorderable. A hidden column has no header grip,
    // so it is not part of the interactive run, but it keeps its stored slot.
    const cols: ManagerColumn[] = [
        { key: "name" },
        { key: "email" },
        { key: "sub", toggleable: true, toggledHiddenByDefault: true },
        { key: "avatar", fixed: true },
        { key: "created" },
    ];

    it("excludes a hidden column from the reorderable run and its total", () => {
        const m = manager(cols);

        expect(keys(m.orderedColumns.value)).toEqual(["avatar", "name", "email", "sub", "created"]);
        expect(keys(m.reorderableColumns.value)).toEqual(["name", "email", "created"]);
        expect(m.isReorderableColumn("sub")).toBe(false);
    });

    it("anchors a hidden column's slot when the visible run is reordered", () => {
        const m = manager(cols);

        m.move("name", "created");
        expect(keys(m.orderedColumns.value)).toEqual(["avatar", "email", "created", "sub", "name"]);
        expect(keys(m.visibleColumns.value)).toEqual(["avatar", "email", "created", "name"]);
    });

    it("re-shows a hidden column at its anchored slot when toggled on", () => {
        const m = manager(cols);
        m.toggle("sub");

        expect(m.isReorderableColumn("sub")).toBe(true);
        expect(keys(m.reorderableColumns.value)).toEqual(["name", "email", "sub", "created"]);
        expect(keys(m.visibleColumns.value)).toEqual(["avatar", "name", "email", "sub", "created"]);
    });
});

describe("reorder within the contiguous region", () => {
    const cols: ManagerColumn[] = [{ key: "f", fixed: true }, { key: "r1" }, { key: "r2" }, { key: "r3" }];

    it("permutes the reorderable run while the pinned fixed block stays put", () => {
        const m = manager(cols);

        m.move("r1", "r3");
        expect(keys(m.orderedColumns.value)).toEqual(["f", "r2", "r3", "r1"]);
    });

    it("ignores a move whose source or target is a fixed column", () => {
        const m = manager(cols);

        m.move("f", "r1");
        m.move("r1", "f");
        expect(keys(m.orderedColumns.value)).toEqual(["f", "r1", "r2", "r3"]);
    });

    it("applies a full reorderable order from a drag, leaving the fixed block pinned", () => {
        const m = manager(cols);

        m.applyReorderableOrder(["r3", "r2", "r1"]);
        expect(keys(m.orderedColumns.value)).toEqual(["f", "r3", "r2", "r1"]);
    });

    it("ignores a drag sequence that is not a permutation of the reorderable run", () => {
        const m = manager(cols);

        m.applyReorderableOrder(["r1"]);
        m.applyReorderableOrder(["r1", "f", "r2"]);
        expect(keys(m.orderedColumns.value)).toEqual(["f", "r1", "r2", "r3"]);
    });
});

describe("persistence and sanitization", () => {
    it("persists a customization and rehydrates it, keeping fixed at the start edge", () => {
        const cols: ManagerColumn[] = [{ key: "f", fixed: true }, { key: "a" }, { key: "b" }, { key: "t", toggleable: true }];

        const first = manager(cols, "shared");
        first.toggle("t");
        first.move("a", "b");

        const second = manager(cols, "shared");
        second.hydrate();

        expect(second.isHidden("t")).toBe(true);
        expect(keys(second.orderedColumns.value)).toEqual(["f", "b", "a", "t"]);
    });

    it("sanitizes a stored order that puts a fixed key mid-list, forcing it to the start edge", () => {
        const cols: ManagerColumn[] = [{ key: "a" }, { key: "f", fixed: true }, { key: "b" }];
        // A stored order from a build that predates fixed(), with f mid-list.
        window.localStorage.setItem("oriel:columns:stale", JSON.stringify({ order: ["a", "f", "b"], hidden: [] }));

        const m = manager(cols, "stale");
        m.hydrate();

        expect(keys(m.orderedColumns.value)).toEqual(["f", "a", "b"]);
    });

    it("drops an unknown stored key and appends a column the stored order never saw", () => {
        const cols: ManagerColumn[] = [{ key: "a" }, { key: "b" }, { key: "c" }];
        window.localStorage.setItem("oriel:columns:drift", JSON.stringify({ order: ["b", "a", "gone"], hidden: [] }));

        const m = manager(cols, "drift");
        m.hydrate();

        // gone is dropped; c (unseen by the stored order) appends in declaration order.
        expect(keys(m.orderedColumns.value)).toEqual(["b", "a", "c"]);
    });

    it("reset restores the pinned defaults and clears the stored key", () => {
        const cols: ManagerColumn[] = [{ key: "a" }, { key: "f", fixed: true }, { key: "t", toggleable: true }];

        const m = manager(cols, "resettable");
        m.toggle("t");
        expect(window.localStorage.getItem("oriel:columns:resettable")).not.toBeNull();

        m.reset();
        expect(keys(m.orderedColumns.value)).toEqual(["f", "a", "t"]);
        expect(window.localStorage.getItem("oriel:columns:resettable")).toBeNull();
    });

    it("reads nothing and stays default when localStorage is empty", () => {
        const m = manager([{ key: "a" }, { key: "t", toggleable: true }], "empty");
        m.hydrate();

        expect(keys(m.visibleColumns.value)).toEqual(["a", "t"]);
    });
});

describe("keyboard grab-and-move over the contiguous region", () => {
    const cols: ManagerColumn[] = [{ key: "f", fixed: true }, { key: "b", label: "Bee" }, { key: "c" }, { key: "d" }];

    function press(key: string): KeyboardEvent {
        return new KeyboardEvent("keydown", { key });
    }

    it("grabs, moves, and drops with the arrow keys, announcing each phase over the region", () => {
        const m = manager(cols);

        m.onReorderKeydown(press(" "), "b");
        expect(m.grabbedKey.value).toBe("b");
        expect(m.announcement.value).toContain("Grabbed Bee");
        expect(m.announcement.value).toContain("Position 1 of 3");

        m.onReorderKeydown(press("ArrowRight"), "b");
        expect(keys(m.orderedColumns.value)).toEqual(["f", "c", "b", "d"]);
        expect(m.announcement.value).toBe("Moved Bee to position 2 of 3.");

        m.onReorderKeydown(press(" "), "b");
        expect(m.grabbedKey.value).toBeNull();
        expect(m.announcement.value).toBe("Dropped Bee at position 2 of 3.");
    });

    it("restores the original order when cancelled with Escape", () => {
        const m = manager(cols);

        m.onReorderKeydown(press("Enter"), "b");
        m.onReorderKeydown(press("ArrowRight"), "b");
        m.onReorderKeydown(press("Escape"), "b");

        expect(m.grabbedKey.value).toBeNull();
        expect(keys(m.orderedColumns.value)).toEqual(["f", "b", "c", "d"]);
        expect(m.announcement.value).toBe("Reordering cancelled. Bee returned to position 1 of 3.");
    });

    it("does not step past the region start onto the pinned fixed block", () => {
        const m = manager(cols);

        m.onReorderKeydown(press(" "), "b"); // b is the first reorderable column
        m.onReorderKeydown(press("ArrowLeft"), "b");

        // ArrowLeft at position 1 of 3 is a no-op: the arrows never reach the fixed f.
        expect(keys(m.orderedColumns.value)).toEqual(["f", "b", "c", "d"]);
        expect(m.announcement.value).toContain("Position 1 of 3");
    });

    it("does not grab a fixed column", () => {
        const m = manager(cols);

        m.onReorderKeydown(press(" "), "f");
        expect(m.grabbedKey.value).toBeNull();
    });

    it("does not grab any column when the table is not reorderable", () => {
        const m = manager(cols, "t", false);

        m.onReorderKeydown(press(" "), "b");
        expect(m.grabbedKey.value).toBeNull();
    });
});

// Two tables on one page whose column key lists match must not derive the same storage key and
// share one set of preferences, an everyday shape with a relation manager beside its parent.
describe("stored-preference key isolation", () => {
    const identical: ManagerColumn[] = [{ key: "title", toggleable: true }, { key: "status" }];

    it("separates two tables with identical columns by their wire id", () => {
        const parent = useColumnManager(ref([...identical]), tr, { wireId: "projects" });
        const nested = useColumnManager(ref([...identical]), tr, { wireId: "tasks" });

        expect(parent.tableId).not.toBe(nested.tableId);
    });

    it("keeps one table stable across renders, so preferences still persist", () => {
        // The positive control for the isolation above: the key must be a
        // FUNCTION of the table, not merely unique per call, or hiding a column
        // would never be remembered at all.
        const first = useColumnManager(ref([...identical]), tr, { wireId: "tasks" });
        const second = useColumnManager(ref([...identical]), tr, { wireId: "tasks" });

        expect(first.tableId).toBe(second.tableId);
    });

    it("files a table's preference under the same key when its column set later changes", () => {
        // A visible() closure that turns a column on must not orphan the reader's stored order.
        const before = useColumnManager(ref<ManagerColumn[]>([...identical]), tr, { wireId: "tasks" });
        const after = useColumnManager(ref<ManagerColumn[]>([...identical, { key: "owner", toggleable: true }]), tr, { wireId: "tasks" });

        expect(after.tableId).toBe(before.tableId);
    });

    it("hides a column in one table without hiding it in the other", () => {
        const parent = useColumnManager(ref([...identical]), tr, { wireId: "projects" });
        const nested = useColumnManager(ref([...identical]), tr, { wireId: "tasks" });

        parent.toggle("title");

        expect(parent.isHidden("title")).toBe(true);
        expect(nested.isHidden("title")).toBe(false);

        // ...and a table rebuilt from storage sees only its own verdict.
        // hydrate() is explicit here because the component calls it from
        // onMounted rather than at construction (no hydration mismatch).
        const rebuiltNested = useColumnManager(ref([...identical]), tr, { wireId: "tasks" });
        const rebuiltParent = useColumnManager(ref([...identical]), tr, { wireId: "projects" });

        rebuiltNested.hydrate();
        rebuiltParent.hydrate();

        expect(rebuiltNested.isHidden("title")).toBe(false);
        expect(rebuiltParent.isHidden("title")).toBe(true);
    });
});

describe("a viewed hidden list", () => {
    it("drops a column the manager cannot toggle and keeps the toggleable one beside it", () => {
        const m = manager([{ key: "a" }, { key: "t", toggleable: true }]);

        m.applyViewColumns({ hidden: ["a", "t"] });

        expect(m.isHidden("a")).toBe(false);
        expect(m.isHidden("t")).toBe(true);
    });
});

// A partial reload patches the table, so a column a visible() closure turns on arrives in the
// same manager.
describe("a column set that changes after mount", () => {
    it("draws a column that appears, in its declared place, hidden when it is hidden by default", async () => {
        const columns = ref<ManagerColumn[]>([{ key: "a" }, { key: "c" }]);
        const m = useColumnManager(columns, tr, { tableId: "t" });

        columns.value = [{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d", toggleable: true, toggledHiddenByDefault: true }];
        await Promise.resolve();

        expect(keys(m.orderedColumns.value)).toEqual(["a", "b", "c", "d"]);
        expect(keys(m.visibleColumns.value)).toEqual(["a", "b", "c"]);
        expect(window.localStorage.getItem("oriel:columns:t")).toBeNull();
    });

    it("keeps the reader's own order and seats a new column after it", async () => {
        const columns = ref<ManagerColumn[]>([{ key: "a" }, { key: "b" }]);
        const m = useColumnManager(columns, tr, { tableId: "t", reorderable: true });
        m.applyReorderableOrder(["b", "a"]);

        columns.value = [{ key: "a" }, { key: "b" }, { key: "c" }];
        await Promise.resolve();

        expect(keys(m.orderedColumns.value)).toEqual(["b", "a", "c"]);
    });
});
