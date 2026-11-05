import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import Sortable from "sortablejs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import OrielTable from "@/components/OrielTable.vue";
import { type ManagerColumn, useColumnManager } from "@/composables/orielColumnManager";
import { installConsoleGuard } from "./console-guard";

/**
 * Moving a whole column group as one block. The manager's order stays a flat list of keys with
 * each group's members side by side, so the saved view and the stored preference carry a moved
 * group with no new field; the top level of the reorder run is its stops, an ungrouped column or a
 * group's drawn members together.
 */

enableAutoUnmount(afterEach);
installConsoleGuard();

const tr = (_key: string, fallback: string) => fallback;
const columns: ManagerColumn[] = [{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d" }, { key: "e" }];
const groups = [["b", "c"], ["d", "e"]];
const labels = ["Two", "Three"];

const keys = (manager: ReturnType<typeof useColumnManager>) => manager.orderedColumns.value.map((column) => column.key);
const press = (manager: ReturnType<typeof useColumnManager>, index: number, ...names: string[]) =>
    names.forEach((name) => manager.onGroupReorderKeydown(new KeyboardEvent("keydown", { key: name }), index));

function managed(id: string, overrides: Record<string, unknown> = {}, set = columns) {
    return useColumnManager(ref(set), tr, { tableId: id, reorderable: true, groups: () => groups, groupLabels: () => labels, ...overrides });
}

beforeEach(() => {
    window.localStorage.clear();
});

describe("the stops of the reorder run", () => {
    it("lists an ungrouped column and a group's drawn members as one stop each", () => {
        expect(managed("stops").blocks.value).toEqual([
            { id: "column:a", keys: ["a"] },
            { id: "group:0", keys: ["b", "c"] },
            { id: "group:1", keys: ["d", "e"] },
        ]);
    });

    it("leaves a group out that has nothing on the run, and says so", () => {
        const fixed = managed("fixed", {}, [{ key: "a" }, { key: "b", fixed: true }, { key: "c", fixed: true }, { key: "d" }, { key: "e" }]);

        expect(fixed.blocks.value.map((block) => block.id)).toEqual(["column:a", "group:1"]);
        expect(fixed.isReorderableGroup(0)).toBe(false);
        expect(fixed.isReorderableGroup(1)).toBe(true);

        const hidden = managed("away", { offScreen: (key: string) => key === "d" || key === "e" });

        expect(hidden.isReorderableGroup(1)).toBe(false);
        // POSITIVE CONTROL: the group beside it is still a stop.
        expect(hidden.isReorderableGroup(0)).toBe(true);
    });

    it("is empty on a table that does not reorder", () => {
        expect(managed("static", { reorderable: false }).blocks.value).toEqual([]);
    });
});

describe("moving a group from the keyboard", () => {
    it("steps a group past a whole neighbour in one press, the members travelling together", () => {
        const manager = managed("step");

        press(manager, 0, " ", "ArrowRight");

        expect(keys(manager)).toEqual(["a", "d", "e", "b", "c"]);
        expect(manager.announcement.value).toBe("Moved Two to position 3 of 3.");

        press(manager, 0, "ArrowLeft", "ArrowLeft");

        expect(keys(manager)).toEqual(["b", "c", "a", "d", "e"]);
        expect(manager.announcement.value).toBe("Moved Two to position 1 of 3.");
    });

    it("steps over an ungrouped column and keeps the members' own order", () => {
        const manager = managed("inner");

        manager.move("c", "b");
        press(manager, 0, " ", "ArrowLeft");

        expect(keys(manager)).toEqual(["c", "b", "a", "d", "e"]);
    });

    it("announces the grab, the drop and the cancel by the group's heading and its place among the stops", () => {
        const manager = managed("announce");

        press(manager, 1, " ");

        expect(manager.announcement.value).toBe("Grabbed Three. Position 3 of 3. Use arrow keys to move, space to drop, escape to cancel.");

        press(manager, 1, "ArrowLeft", " ");

        expect(manager.announcement.value).toBe("Dropped Three at position 2 of 3.");
        expect(manager.grabbedGroup.value).toBeNull();

        press(manager, 0, " ", "ArrowRight", "Escape");

        expect(keys(manager)).toEqual(["a", "d", "e", "b", "c"]);
        expect(manager.announcement.value).toBe("Reordering cancelled. Two returned to position 3 of 3.");
    });

    it("puts the order back on cancel", () => {
        const manager = managed("cancel");

        press(manager, 0, " ", "ArrowRight", "Escape");

        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);
    });

    it("stands at the run's edge without announcing a move", () => {
        const manager = managed("edge");

        press(manager, 1, " ");
        const grabbed = manager.announcement.value;

        press(manager, 1, "ArrowRight");

        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);
        expect(manager.announcement.value).toBe(grabbed);
    });

    it("holds one grab at a time, a group's or a column's", () => {
        const manager = managed("one");

        press(manager, 0, " ");
        manager.onReorderKeydown(new KeyboardEvent("keydown", { key: " " }), "a");

        expect(manager.grabbedKey.value).toBeNull();
        expect(manager.grabbedGroup.value).toBe(0);

        press(manager, 0, " ");
        manager.onReorderKeydown(new KeyboardEvent("keydown", { key: " " }), "a");
        press(manager, 1, " ");

        expect(manager.grabbedKey.value).toBe("a");
        expect(manager.grabbedGroup.value).toBeNull();
    });

    it("ignores a grab on a group that has no stop", () => {
        const manager = managed("nostop", { offScreen: (key: string) => key === "d" || key === "e" });

        press(manager, 1, " ", "ArrowLeft");

        expect(manager.grabbedGroup.value).toBeNull();
        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);
    });

    it("moves a group whose member the reader hid with that member travelling inside it", () => {
        const manager = managed("travel", {}, [{ key: "a" }, { key: "b", toggleable: true }, { key: "c" }, { key: "d" }, { key: "e" }]);

        manager.toggle("b");
        press(manager, 0, " ", "ArrowRight");

        expect(keys(manager)).toEqual(["a", "d", "e", "b", "c"]);
        expect(manager.visibleColumns.value.map((column) => column.key)).toEqual(["a", "d", "e", "c"]);
    });

    it("persists a moved group as the flat order, with no field of its own", () => {
        const manager = managed("stored");

        press(manager, 0, " ", "ArrowRight");

        expect(JSON.parse(window.localStorage.getItem("oriel:columns:stored")!)).toEqual({ order: ["a", "d", "e", "b", "c"], hidden: [] });
    });
});

describe("what the review of the group move found", () => {
    it("draws no column twice and splits no group when a stored or viewed order repeats a key", () => {
        window.localStorage.setItem("oriel:columns:repeat", JSON.stringify({ order: ["b", "c", "a", "d", "e", "b"], hidden: [] }));
        const manager = managed("repeat");

        manager.hydrate();

        expect(keys(manager)).toEqual(["b", "c", "a", "d", "e"]);

        manager.applyViewColumns({ order: ["a", "d", "e", "b", "c", "a"] });

        expect(keys(manager)).toEqual(["a", "d", "e", "b", "c"]);
        expect(manager.blocks.value.map((block) => block.id)).toEqual(["column:a", "group:1", "group:0"]);
    });

    it("keeps a view's group order when it leaves out one member, seating the member beside its group", () => {
        const manager = managed("missing");

        manager.applyViewColumns({ order: ["d", "e", "b", "a"] });

        expect(keys(manager)).toEqual(["d", "e", "b", "c", "a"]);

        // POSITIVE CONTROL: a member of an absent group goes to the tail, in declaration order.
        manager.applyViewColumns({ order: ["a"] });

        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);

        window.localStorage.setItem("oriel:columns:missing-stored", JSON.stringify({ order: ["e", "d", "c", "a"], hidden: [] }));
        const stored = managed("missing-stored");

        stored.hydrate();

        expect(keys(stored)).toEqual(["e", "d", "c", "b", "a"]);
    });

    it("lets go of a group grab when the group leaves the run, so the other grips still work", () => {
        const manager = managed("lost", {}, [{ key: "a" }, { key: "b", toggleable: true }, { key: "c", toggleable: true }, { key: "d" }, { key: "e" }]);

        press(manager, 0, " ");
        manager.toggle("b");
        manager.toggle("c");

        expect(manager.grabbedGroup.value).toBeNull();

        press(manager, 1, " ");

        expect(manager.grabbedGroup.value).toBe(1);
    });

    it("lets go of a column grab when the column is hidden", () => {
        const manager = managed("lost-column", {}, [{ key: "a", toggleable: true }, { key: "b" }, { key: "c" }, { key: "d" }, { key: "e" }]);

        manager.onReorderKeydown(new KeyboardEvent("keydown", { key: " " }), "a");
        manager.toggle("a");

        expect(manager.grabbedKey.value).toBeNull();
    });

    it("drops the grab when a reset, a drag or a view changes the order under it, so Escape cannot undo that change", () => {
        const reset = managed("reset");

        reset.applyBlockOrder(["group:1", "column:a", "group:0"]);
        press(reset, 0, " ");
        reset.reset();
        press(reset, 0, "Escape");

        expect(keys(reset)).toEqual(["a", "b", "c", "d", "e"]);

        const dragged = managed("dragged");

        press(dragged, 1, " ");
        dragged.applyReorderableOrder(["b", "c", "a", "d", "e"]);
        press(dragged, 1, "Escape");

        expect(keys(dragged)).toEqual(["b", "c", "a", "d", "e"]);

        const viewed = managed("viewed");

        press(viewed, 0, " ");
        viewed.applyViewColumns({ order: ["d", "e", "a", "b", "c"] });
        press(viewed, 0, "Escape");

        expect(keys(viewed)).toEqual(["d", "e", "a", "b", "c"]);
    });

    it("says where the held grab is when another grip is pressed meanwhile", () => {
        const manager = managed("refused-grab");

        press(manager, 0, " ");
        manager.announcement.value = "";
        manager.onReorderKeydown(new KeyboardEvent("keydown", { key: " " }), "a");

        expect(manager.announcement.value).toBe("Grabbed Two. Position 2 of 3. Use arrow keys to move, space to drop, escape to cancel.");
    });
});

describe("a drag result that is not a permutation of the run", () => {
    it("is ignored whether it repeats a column, leaves one out or names a stranger", () => {
        const manager = managed("run");

        manager.applyReorderableOrder(["a", "b", "c", "d", "e", "a"]);
        manager.applyReorderableOrder(["a", "b"]);
        manager.applyReorderableOrder(["a", "b", "c", "d", "z"]);
        manager.applyReorderableOrder(["a", "a", "c", "d", "e"]);

        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);

        // POSITIVE CONTROL: an exact permutation lands.
        manager.applyReorderableOrder(["a", "d", "e", "b", "c"]);

        expect(keys(manager)).toEqual(["a", "d", "e", "b", "c"]);
    });
});

describe("applying a new order of the stops", () => {
    it("moves each group whole to where it was dropped", () => {
        const manager = managed("apply");

        manager.applyBlockOrder(["group:1", "column:a", "group:0"]);

        expect(keys(manager)).toEqual(["d", "e", "a", "b", "c"]);
    });

    it("ignores an order that is not a permutation of the stops", () => {
        const manager = managed("hostile");

        manager.applyBlockOrder(["group:1", "column:a"]);
        manager.applyBlockOrder(["group:1", "column:a", "group:0", "group:0"]);
        manager.applyBlockOrder(["group:1", "column:a", "group:7"]);
        manager.applyBlockOrder(["column:b", "column:c", "column:a", "group:1"]);
        manager.applyBlockOrder(["group:1", "column:a", "group:0", "column:z"]);

        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);
    });
});

describe("the group row of a mounted table", () => {
    const COLUMNS = [
        { key: "customer", label: "Customer" },
        { key: "net", label: "Net", toggleable: true },
        { key: "tax", label: "Tax", toggleable: true },
        { key: "city", label: "City", toggleable: true },
        { key: "country", label: "Country", toggleable: true },
    ];
    const GROUPS = [
        { label: "Amounts", columns: ["net", "tax"] },
        { label: "Delivery", columns: ["city", "country"] },
    ];
    const ROWS = [{ _key: "1", customer: "Ada", net: 1, tax: 2, city: "London", country: "UK" }];

    function table(overrides: Record<string, unknown> = {}) {
        return mount(OrielTable, {
            attachTo: document.body,
            props: {
                id: "orders",
                columns: COLUMNS,
                columnGroups: GROUPS,
                reorderableColumns: true,
                rows: ROWS,
                pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
                ...overrides,
            },
        });
    }

    const leafHeads = (wrapper: ReturnType<typeof table>) => wrapper.findAll("th[data-oriel-col-key]").map((th) => th.attributes("data-oriel-col-key"));
    const grips = (wrapper: ReturnType<typeof table>) => wrapper.findAll("[data-oriel-group-reorder-handle]");

    beforeEach(() => {
        vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("gives each group heading a grip named for the group, and none on a table that does not reorder", () => {
        const wrapper = table();

        expect(grips(wrapper).map((grip) => grip.attributes("aria-label"))).toEqual(["Reorder Amounts", "Reorder Delivery"]);

        const plain = table({ reorderableColumns: undefined });

        // POSITIVE CONTROL for the absence above: the same table with the flag on draws them.
        expect(grips(plain)).toHaveLength(0);
        expect(grips(wrapper)).toHaveLength(2);
    });

    it("moves the whole group by its grip from the keyboard and keeps the focus on it", async () => {
        const wrapper = table();
        const grip = grips(wrapper)[0]!;

        await grip.trigger("keydown", { key: " " });
        await grip.trigger("keydown", { key: "ArrowRight" });
        await nextTick();

        expect(leafHeads(wrapper)).toEqual(["customer", "city", "country", "net", "tax"]);
        expect(wrapper.find('[data-slot="table-reorder-live"]').text()).toBe("Moved Amounts to position 3 of 3.");
        expect(document.activeElement).toBe(grips(wrapper)[1]!.element);
        expect(grips(wrapper)[1]!.attributes("aria-pressed")).toBe("true");
        expect(wrapper.findAll("[data-slot='table-header-group']").map((th) => th.text())).toEqual(["Delivery", "Amounts"]);
    });

    it("binds the drag to the group row and reads the stops from it, reverting the cell it moved", async () => {
        const wrapper = table();

        await flushPromises();

        const row = wrapper.find('[data-slot="table-header-groups-row"]').element as HTMLElement;
        const sortable = Sortable.get(row);

        expect(sortable).toBeTruthy();

        const bound = (sortable as unknown as { options: { draggable: string; handle: string } }).options;

        // The selectors the drag is bound with match the markup it is bound to: every stop is a
        // drop target and only a group's grip starts one.
        expect([row.querySelectorAll(bound.draggable).length, row.querySelectorAll(bound.handle).length]).toEqual([3, 2]);

        const cells = Array.from(row.querySelectorAll<HTMLElement>("[data-oriel-top-id]"));

        expect(cells.map((cell) => cell.dataset.orielTopId)).toEqual(["column:customer", "group:0", "group:1"]);

        const options = (sortable as unknown as { options: { onStart: (event: unknown) => void; onUpdate: (event: unknown) => void } }).options;
        const moved = cells[2]!;

        options.onStart({ item: moved });
        row.insertBefore(moved, cells[1]!);
        options.onUpdate({ from: row, item: moved });

        // Sortable's own move is undone at once, before Vue renders the new order.
        expect(Array.from(row.querySelectorAll<HTMLElement>("[data-oriel-top-id]")).map((cell) => cell.dataset.orielTopId)).toEqual([
            "column:customer",
            "group:0",
            "group:1",
        ]);

        await nextTick();

        expect(leafHeads(wrapper)).toEqual(["customer", "city", "country", "net", "tax"]);
        expect(Array.from(row.querySelectorAll<HTMLElement>("[data-oriel-top-id]")).map((cell) => cell.dataset.orielTopId)).toEqual([
            "column:customer",
            "group:1",
            "group:0",
        ]);
    });

    it("reverts Sortable's own move on a pointer drop of a header cell and applies the new order through state", async () => {
        const wrapper = table({ columnGroups: undefined });

        await flushPromises();

        const cell = wrapper.find("th[data-oriel-col-key]").element as HTMLElement;
        const row = cell.parentElement as HTMLElement;
        const sortable = Sortable.get(row);

        expect(sortable).toBeTruthy();

        const options = (sortable as unknown as { options: { onStart?: (event: unknown) => void; onUpdate: (event: unknown) => void; onEnd?: (event: unknown) => void } }).options;
        const order = () => Array.from(row.querySelectorAll<HTMLElement>("th[data-oriel-col-key]")).map((th) => th.dataset.orielColKey);
        const before = order();
        const children = Array.from(row.children) as HTMLElement[];
        const moved = children[children.length - 1]!;
        const oldIndex = children.length - 1;
        const earlier = children[oldIndex - 1]!;

        expect(before).toEqual(["customer", "net", "tax", "city", "country"]);

        options.onStart?.({ item: moved });
        row.insertBefore(moved, earlier);
        options.onUpdate({ from: row, item: moved, oldIndex, newIndex: oldIndex - 1 });
        options.onEnd?.({ from: row, item: moved, oldIndex, newIndex: oldIndex - 1 });

        expect(order()).toEqual(before);

        await nextTick();

        expect(leafHeads(wrapper)).toEqual(["customer", "net", "tax", "country", "city"]);
    });

    it("pins a fixed group and offers it no grip, while the group beside it keeps its own", () => {
        const wrapper = table({
            columns: COLUMNS.map((column) => (column.key === "net" || column.key === "tax" ? { ...column, fixed: true } : column)),
        });

        expect(grips(wrapper).map((grip) => grip.attributes("aria-label"))).toEqual(["Reorder Delivery"]);
    });

    it("keeps the group's drag id when the author's header bag names the same attribute", () => {
        const wrapper = table({ columnGroups: [{ ...GROUPS[0], extraHeaderAttributes: { "data-oriel-top-id": "mine" } }, GROUPS[1]] });

        expect(wrapper.findAll("[data-oriel-top-id]").map((cell) => cell.attributes("data-oriel-top-id"))).toEqual(["column:customer", "group:0", "group:1"]);
    });

    it("saves a moved group's order in the view's column state, the same list as any reorder", async () => {
        const wrapper = table({
            savedViews: { items: [], saveUrl: "/views", saveMethod: "post" },
        });
        const grip = grips(wrapper)[0]!;

        await grip.trigger("keydown", { key: " " });
        await grip.trigger("keydown", { key: "ArrowRight" });

        expect(JSON.parse(window.localStorage.getItem(Object.keys(window.localStorage).find((key) => key.startsWith("oriel:columns:"))!)!).order).toEqual([
            "customer",
            "city",
            "country",
            "net",
            "tax",
        ]);
    });
});
