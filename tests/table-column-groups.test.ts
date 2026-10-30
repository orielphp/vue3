import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import OrielTable from "@/components/OrielTable.vue";
import { useColumnManager } from "@/composables/orielColumnManager";
import { installConsoleGuard } from "./console-guard";

/**
 * Column groups, v5's ColumnGroup: a header row above the leaf headings, one cell per run of the
 * drawn columns. The leaf list is untouched, so the run is read off the column manager's one
 * derivation of what is on screen, and the group's own breakpoint flags are one more input to it.
 */

enableAutoUnmount(afterEach);
installConsoleGuard();

type Listener = () => void;

const MIN_WIDTHS: Record<string, number> = { "40rem": 640, "48rem": 768, "64rem": 1024, "80rem": 1280, "96rem": 1536 };

function stubViewport(width: number): void {
    vi.stubGlobal("matchMedia", (query: string) => {
        const minWidth = MIN_WIDTHS[/min-width: ([\d.]+rem)/.exec(query)![1]!]!;

        return {
            matches: width >= minWidth,
            addEventListener: (_event: string, _listener: Listener) => undefined,
            removeEventListener: (_event: string, _listener: Listener) => undefined,
        };
    });
}

const COLUMNS = [
    { key: "customer", label: "Customer" },
    { key: "net", label: "Net", sortable: true, toggleable: true },
    { key: "tax", label: "Tax", toggleable: true },
    { key: "city", label: "City", toggleable: true },
    { key: "country", label: "Country", toggleable: true },
];

const GROUPS = [
    { label: "Amounts", columns: ["net", "tax"] },
    { label: "Delivery", columns: ["city", "country"] },
];

const ROWS = [
    { _key: "1", customer: "Ada", net: 120, tax: 24, city: "London", country: "UK" },
    { _key: "2", customer: "Grace", net: 80, tax: 16, city: "Arlington", country: "US" },
];

const PAGINATION = { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] };

function table(overrides: Record<string, unknown> = {}) {
    return mount(OrielTable, {
        attachTo: document.body,
        props: { id: "orders", columns: COLUMNS, columnGroups: GROUPS, rows: ROWS, pagination: PAGINATION, ...overrides },
    });
}

type Wrapper = ReturnType<typeof table>;

// The group row as the reader sees it: each cell's tag, span and text, in document order.
function groupRow(wrapper: Wrapper): string[] {
    const row = wrapper.find('[data-slot="table-header-groups-row"]');

    if (!row.exists()) {
        return [];
    }

    return row.findAll("th, td").map((cell) => `${cell.element.tagName.toLowerCase()}:${cell.attributes("colspan") ?? "1"}:${cell.text()}`);
}

const leafHeads = (wrapper: Wrapper): string[] => wrapper.findAll("th[data-oriel-col-key]").map((th) => th.attributes("data-oriel-col-key")!);

beforeEach(() => {
    window.localStorage.clear();
    stubViewport(1280);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("the group header row", () => {
    it("spans each group over its drawn members and leaves an empty data cell over an ungrouped column", () => {
        const wrapper = table();

        expect(groupRow(wrapper)).toEqual(["td:1:", "th:2:Amounts", "th:2:Delivery"]);
        expect(leafHeads(wrapper)).toEqual(["customer", "net", "tax", "city", "country"]);
    });

    it("scopes the group cells to their column group and the leaf headings to their column", () => {
        const wrapper = table();
        const groups = wrapper.findAll('[data-slot="table-header-group"]');

        expect(groups.map((th) => th.attributes("scope"))).toEqual(["colgroup", "colgroup"]);
        expect(wrapper.findAll("th[data-oriel-col-key]").every((th) => th.attributes("scope") === "col")).toBe(true);
        // The column groups the scope names, so a colgroup header has a group to apply to.
        expect(wrapper.findAll("colgroup").map((group) => group.attributes("span"))).toEqual(["1", "2", "2"]);
    });

    it("counts the leading selection and trailing actions cells, so the row stays aligned", () => {
        const wrapper = table({
            selectable: true,
            recordActions: [{ type: "action", key: "edit", props: { label: "Edit", url: "/edit" } }],
        });

        expect(groupRow(wrapper)).toEqual(["td:1:", "td:1:", "th:2:Amounts", "th:2:Delivery", "td:1:"]);
        expect(wrapper.findAll("colgroup").map((group) => group.attributes("span"))).toEqual(["1", "1", "2", "2"]);
    });

    it("draws no group row and no column groups on a table without groups", () => {
        const wrapper = table({ columnGroups: undefined });

        expect(wrapper.find('[data-slot="table-header-groups-row"]').exists()).toBe(false);
        expect(wrapper.findAll("colgroup")).toHaveLength(0);
        // POSITIVE CONTROL: the leaf headings are all there.
        expect(leafHeads(wrapper)).toHaveLength(5);
    });

    it("carries the group's alignment, wrap opt-out and raw header bag, the bag's class concatenated", () => {
        const wrapper = table({
            columnGroups: [
                { label: "Amounts", columns: ["net", "tax"], align: "center", extraHeaderAttributes: { "data-group": "amounts", class: "author-class", onclick: "void 0" } },
                { label: "Delivery", columns: ["city", "country"], align: "end", wrapHeader: true },
            ],
        });
        const [amounts, delivery] = wrapper.findAll('[data-slot="table-header-group"]');

        expect(amounts!.attributes("data-group")).toBe("amounts");
        expect(amounts!.attributes("onclick")).toBe("void 0");
        expect(amounts!.classes()).toEqual(expect.arrayContaining(["text-center", "author-class", "whitespace-nowrap"]));
        expect(delivery!.classes()).toEqual(expect.arrayContaining(["text-end", "whitespace-normal"]));
    });

    it("keeps a sortable member's sort button and aria-sort under its group", async () => {
        const wrapper = table({ sort: { column: "net", direction: "desc" } });
        const net = wrapper.find('th[data-oriel-col-key="net"]');

        expect(net.attributes("aria-sort")).toBe("descending");
        expect(net.find('[data-slot="table-sort-column"]').exists()).toBe(true);
        expect(groupRow(wrapper)).toContain("th:2:Amounts");
    });

    it("draws the group row on a table with no records, under which the empty state spans every column", () => {
        const wrapper = table({ rows: [], pagination: { ...PAGINATION, total: 0 } });

        expect(groupRow(wrapper)).toEqual(["td:1:", "th:2:Amounts", "th:2:Delivery"]);
        expect(wrapper.find("tbody td[colspan]").attributes("colspan")).toBe("5");
    });

    it("keeps the footer leaf based: each summary cell sits under its own column, whatever group heads it", () => {
        const wrapper = table({ summaries: [{ heading: "Total", values: { net: "200", tax: "40" } }] });
        const footer = wrapper.find("tfoot tr");
        const cells = footer.findAll("td, th");
        const spans = cells.map((cell) => Number(cell.attributes("colspan") ?? "1"));

        expect(spans.reduce((sum, span) => sum + span, 0)).toBe(5);
        const filled = wrapper.findAll("[data-oriel-summary-cell]").filter((cell) => cell.text() !== "");

        expect(filled.map((cell) => [cell.attributes("data-oriel-summary-key"), cell.text()])).toEqual([["net", "200"], ["tax", "40"]]);
    });

    it("puts the record group headers in the body and the column group row in the head, so the two never meet", () => {
        const wrapper = table({
            group: { key: "city", direction: "asc" },
            groupOptions: [{ value: "city", label: "City" }],
            groups: [
                { key: "London", title: "London", count: 1 },
                { key: "Arlington", title: "Arlington", count: 1 },
            ],
        });

        expect(wrapper.find('thead [data-slot="table-header-groups-row"]').exists()).toBe(true);
        expect(wrapper.findAll('tbody [data-slot="table-header-groups-row"]')).toHaveLength(0);
        const headers = wrapper.findAll('tbody [data-slot="table-group-header"]');

        expect(headers.map((header) => header.attributes("data-oriel-group-key"))).toEqual(["London", "Arlington"]);
        // Each record group header still spans the leaf columns, which the column group row leaves
        // alone.
        expect(headers[0]!.find("td").attributes("colspan")).toBe("5");
    });
});

describe("what the manager and the viewport take off", () => {
    it("narrows a group as the reader toggles members off, and drops its cell with the last", async () => {
        const wrapper = table();
        const vm = wrapper.vm as unknown as { toggle: (key: string) => void };

        vm.toggle("tax");
        await nextTick();
        expect(groupRow(wrapper)).toEqual(["td:1:", "th:1:Amounts", "th:2:Delivery"]);

        vm.toggle("net");
        await nextTick();
        expect(groupRow(wrapper)).toEqual(["td:1:", "th:2:Delivery"]);
        expect(leafHeads(wrapper)).toEqual(["customer", "city", "country"]);

        vm.toggle("city");
        vm.toggle("country");
        await nextTick();
        // No group has a member on screen, so there is no group row at all.
        expect(wrapper.find('[data-slot="table-header-groups-row"]').exists()).toBe(false);
        expect(leafHeads(wrapper)).toEqual(["customer"]);
    });

    it("narrows a group over a member the viewport takes off, and counts only what is drawn", () => {
        stubViewport(390);
        const wrapper = table({ columns: COLUMNS.map((column) => (column.key === "country" ? { ...column, visibleFrom: "md" } : column)) });

        expect(groupRow(wrapper)).toEqual(["td:1:", "th:2:Amounts", "th:1:Delivery"]);
        expect(leafHeads(wrapper)).toEqual(["customer", "net", "tax", "city"]);
    });

    it("takes a group's members off with the group's own breakpoint flag, the viewport input the columns already read", () => {
        stubViewport(390);
        const wrapper = table({ columnGroups: [GROUPS[0], { ...GROUPS[1], visibleFrom: "md" }] });

        expect(groupRow(wrapper)).toEqual(["td:1:", "th:2:Amounts"]);
        expect(leafHeads(wrapper)).toEqual(["customer", "net", "tax"]);
    });

    it("draws the group again once the viewport reaches its breakpoint", () => {
        stubViewport(1280);
        const wrapper = table({ columnGroups: [GROUPS[0], { ...GROUPS[1], visibleFrom: "md", hiddenFrom: "2xl" }] });

        expect(groupRow(wrapper)).toEqual(["td:1:", "th:2:Amounts", "th:2:Delivery"]);
    });

    it("draws no group row on a stacked table below sm, and draws it on the same table above", () => {
        stubViewport(390);
        const stacked = table({ stackedOnMobile: true });

        expect(stacked.find('[data-slot="table-header-groups-row"]').exists()).toBe(false);
        expect(stacked.findAll("colgroup")).toHaveLength(0);

        stacked.unmount();
        stubViewport(1280);

        expect(groupRow(table({ stackedOnMobile: true }))).toEqual(["td:1:", "th:2:Amounts", "th:2:Delivery"]);
    });

    it("never records a viewport hide in a saved view's column state", async () => {
        stubViewport(390);
        const wrapper = table({
            columnGroups: [GROUPS[0], { ...GROUPS[1], visibleFrom: "md" }],
            savedViews: { items: [], save: { url: "/saved-views" } },
        });

        const trigger = wrapper.find('[data-slot="table-saved-views-trigger"]');
        await trigger.trigger("pointerdown", { button: 0 });
        await trigger.trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 20));
        document.querySelector<HTMLElement>('[data-slot="table-saved-views-save"]')!.click();
        await nextTick();
        const input = document.querySelector<HTMLInputElement>('[data-slot="table-saved-view-label"]')!;
        input.value = "Narrow";
        input.dispatchEvent(new Event("input"));
        await nextTick();
        document.querySelector<HTMLElement>('[data-slot="table-saved-view-columns"]')!.click();
        await nextTick();
        document.querySelector<HTMLElement>('[data-slot="table-saved-view-confirm"]')!.click();

        // Delivery's members are off this screen, and the view still records them shown.
        expect(leafHeads(wrapper)).not.toContain("city");
        expect((hoisted.visit.mock.calls[0]![1] as Record<string, unknown>).data).toEqual({
            label: "Narrow",
            columns: { order: ["customer", "net", "tax", "city", "country"], hidden: [] },
        });
    });
});

describe("reordering inside groups", () => {
    const tr = (_key: string, fallback: string) => fallback;
    const columns = [{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d" }, { key: "e" }];
    const groups = [["b", "c"], ["d", "e"]];
    const keys = (manager: ReturnType<typeof useColumnManager>) => manager.orderedColumns.value.map((column) => column.key);

    function managed(id = "groups") {
        return useColumnManager(ref(columns), tr, { tableId: id, reorderable: true, groups: () => groups });
    }

    it("moves a member within its group", () => {
        const manager = managed();

        manager.move("c", "b");

        expect(keys(manager)).toEqual(["a", "c", "b", "d", "e"]);
    });

    it("refuses a move that would carry a member out of its group or a column into one", () => {
        const manager = managed();

        manager.move("b", "a");
        manager.move("a", "b");
        manager.move("c", "d");
        manager.applyReorderableOrder(["a", "b", "d", "c", "e"]);

        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);

        // POSITIVE CONTROL: an ungrouped column dropped past a whole group is accepted.
        manager.applyReorderableOrder(["b", "c", "a", "d", "e"]);

        expect(keys(manager)).toEqual(["b", "c", "a", "d", "e"]);
    });

    it("steps an ungrouped column past a whole group, and stops a member at its group's edge", () => {
        const manager = managed();
        const key = (name: string) => new KeyboardEvent("keydown", { key: name });

        manager.onReorderKeydown(key(" "), "a");
        manager.onReorderKeydown(key("ArrowRight"), "a");

        expect(keys(manager)).toEqual(["b", "c", "a", "d", "e"]);
        expect(manager.announcement.value).toBe("Moved a to position 3 of 5.");

        manager.onReorderKeydown(key(" "), "a");
        manager.onReorderKeydown(key(" "), "c");
        manager.onReorderKeydown(key("ArrowRight"), "c");

        expect(keys(manager)).toEqual(["b", "c", "a", "d", "e"]);
    });

    it("re-announces where a refused press left the column, clearing first so an identical message is read again", async () => {
        const manager = managed("refused");
        const key = (name: string) => new KeyboardEvent("keydown", { key: name });

        manager.onReorderKeydown(key(" "), "c");
        const grabbed = "Grabbed c. Position 3 of 5. Use arrow keys to move, space to drop, escape to cancel.";

        expect(manager.announcement.value).toBe(grabbed);

        manager.onReorderKeydown(key("ArrowRight"), "c");

        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);
        expect(manager.announcement.value).toBe("");

        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(manager.announcement.value).toBe(grabbed);
    });

    it("discards a stored or viewed order that splits a group for the declared one", () => {
        window.localStorage.setItem("oriel:columns:split", JSON.stringify({ order: ["b", "a", "c", "d", "e"], hidden: ["e"] }));
        const manager = managed("split");

        manager.hydrate();

        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);
        expect(manager.isHidden("e")).toBe(true);

        manager.applyViewColumns({ order: ["a", "d", "b", "c", "e"] });

        expect(keys(manager)).toEqual(["a", "b", "c", "d", "e"]);

        // POSITIVE CONTROL: a view keeping each group whole is applied as it is.
        manager.applyViewColumns({ order: ["d", "e", "a", "c", "b"] });

        expect(keys(manager)).toEqual(["d", "e", "a", "c", "b"]);
    });
});

describe("a hidden column beside a group", () => {
    const tr = (_key: string, fallback: string) => fallback;
    const press = (manager: ReturnType<typeof useColumnManager>, column: string, ...names: string[]) =>
        names.forEach((name) => manager.onReorderKeydown(new KeyboardEvent("keydown", { key: name }), column));
    const drawn = (manager: ReturnType<typeof useColumnManager>) => manager.visibleColumns.value.map((column) => column.key);

    it("lets a column step past a group a reader-toggled column sits beside", () => {
        const manager = useColumnManager(ref([{ key: "a" }, { key: "b" }, { key: "h", toggleable: true }, { key: "x" }]), tr, {
            tableId: "toggled",
            reorderable: true,
            groups: () => [["a", "b"]],
        });

        manager.toggle("h");
        press(manager, "x", " ", "ArrowLeft");

        expect(drawn(manager)).toEqual(["x", "a", "b"]);
        expect(manager.announcement.value).toBe("Moved x to position 1 of 3.");
        // The hidden column is never written inside the group, so showing it again keeps it whole.
        manager.toggle("h");
        expect(drawn(manager).join(",")).toMatch(/a,b/);
    });

    it("lets a drag carry a column past a group a viewport-hidden column sits beside", () => {
        const manager = useColumnManager(ref([{ key: "a" }, { key: "b" }, { key: "h" }, { key: "x" }]), tr, {
            tableId: "viewport",
            reorderable: true,
            offScreen: (key) => key === "h",
            groups: () => [["a", "b"]],
        });

        manager.applyReorderableOrder(["x", "a", "b"]);

        expect(drawn(manager)).toEqual(["x", "a", "b"]);
    });

    it("lets a column step past a group a hidden-by-default column sits beside", () => {
        const manager = useColumnManager(
            ref([{ key: "x" }, { key: "h", toggleable: true, toggledHiddenByDefault: true }, { key: "a" }, { key: "b" }]),
            tr,
            { tableId: "default", reorderable: true, groups: () => [["a", "b"]] },
        );

        press(manager, "x", " ", "ArrowRight");

        expect(drawn(manager)).toEqual(["a", "b", "x"]);
    });

    it("moves a group's drawn member again and again with its hidden member travelling inside the group", () => {
        const manager = useColumnManager(ref([{ key: "a1" }, { key: "a2", toggleable: true }, { key: "c" }, { key: "d" }]), tr, {
            tableId: "member",
            reorderable: true,
            groups: () => [["a1", "a2"]],
        });

        manager.toggle("a2");
        press(manager, "a1", " ", "ArrowRight", "ArrowRight");

        expect(drawn(manager)).toEqual(["c", "d", "a1"]);
        expect(manager.orderedColumns.value.map((column) => column.key)).toEqual(["c", "d", "a1", "a2"]);
    });

    it("seats a group whose first member is hidden at its first drawn member", () => {
        const manager = useColumnManager(ref([{ key: "h", toggleable: true }, { key: "a" }, { key: "b" }, { key: "x" }]), tr, {
            tableId: "leading",
            reorderable: true,
            groups: () => [["h", "a", "b"]],
        });

        manager.toggle("h");
        manager.applyReorderableOrder(["x", "a", "b"]);

        expect(manager.orderedColumns.value.map((column) => column.key)).toEqual(["x", "h", "a", "b"]);
    });

    it("still refuses carrying a column into a group with a hidden column beside it", () => {
        const manager = useColumnManager(ref([{ key: "a" }, { key: "b" }, { key: "h", toggleable: true }, { key: "x" }]), tr, {
            tableId: "into",
            reorderable: true,
            groups: () => [["a", "b"]],
        });

        manager.toggle("h");
        manager.applyReorderableOrder(["a", "x", "b"]);

        expect(drawn(manager)).toEqual(["a", "b", "x"]);
    });
});
