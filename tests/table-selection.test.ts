import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { useOrielSelection } from "@/composables/orielSelection";

const TRANSLATIONS = {
    selectedCount: ":count selected",
    clearSelection: "Clear selection",
    selectRow: "Select row",
    selectPage: "Select all on this page",
    selectAllMatching: "Select all :total",
    allSelected: "All :total selected",
};

/**
 * The selection wire shapes: `selectable`, `selectCurrentPageOnly`, a row's reserved `_selectable:
 * false`, and an action's `accessesSelectedRecords` / `deselectRecordsAfterCompletion`.
 */
function selectionTableNode(overrides: Record<string, unknown> = {}): OrielNode {
    return {
        type: "table",
        props: {
            id: "users",
            selectable: true,
            columns: [{ key: "name", label: "Name" }],
            rows: [
                { _key: "1", name: "Ada Lovelace" },
                { _key: "2", name: "Grace Hopper", _selectable: false },
                { _key: "3", name: "Alan Turing" },
            ],
            pagination: { page: 1, perPage: 10, total: 3, lastPage: 1, pageOptions: [10, 25, 50] },
            translations: TRANSLATIONS,
            ...overrides,
        },
    };
}

const archiveAction = {
    type: "action",
    props: { label: "Archive selected", action: "/users/archive", accessesSelectedRecords: true },
};

beforeEach(() => {
    hoisted.visit.mockReset();
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/users");
});

describe("selection without a bulk action (ADR-0040 S1)", () => {
    it("draws the checkbox column from selectable alone", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: selectionTableNode() } });

        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);
    });

    it("keeps the header checkbox's end padding, so a sort button's bleed stays clear of its 24px target", () => {
        // The vendored head drops a checkbox cell's end padding; the neighbouring sort button's
        // -mx-2 then touches the 16px box, failing target-size's spacing exception.
        const wrapper = mount(OrielNodeRenderer, { props: { node: selectionTableNode() } });
        const head = wrapper.get('[data-slot="table-select-page"]').element.closest("th")!;

        expect(head.className).toContain("[&:has([role=checkbox])]:pr-2");
        expect(head.className.split(" ")).not.toContain("[&:has([role=checkbox])]:pr-0");
    });

    it("keeps the end padding of a data cell that holds a checkbox, and drops it only on the selection column", () => {
        // The vendored cell drops the end padding around any checkbox, so a centred checkbox column
        // sat 4px off its header text; the selection column keeps the dropped padding it was meant for.
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: selectionTableNode({
                    columns: [
                        { key: "name", label: "Name" },
                        { key: "done", label: "Done", type: "checkbox", align: "center", editable: { url: "/users/cell" } },
                    ],
                    rows: [{ _key: "1", name: "Ada Lovelace", done: { value: true } }],
                }),
            },
        });
        const cells = wrapper.get("tbody tr").findAll("td");
        const selection = cells[0]!.classes();
        const done = cells[2]!.classes();

        expect(cells[0]!.find('[data-slot="table-select-row"]').exists()).toBe(true);
        expect(selection).not.toContain("[&:has([role=checkbox])]:pr-2");
        expect(selection).toContain("[&:has([role=checkbox])]:pr-0");
        expect(done).toContain("text-center");
        expect(done).toContain("[&:has([role=checkbox])]:pr-2");
        expect(done).not.toContain("[&:has([role=checkbox])]:pr-0");
    });

    it("draws no checkbox column when the table asked for neither selection nor a bulk action", () => {
        // The positive control for the assertion above: the same table minus
        // selectable() renders no selection column at all.
        const node = selectionTableNode();
        delete (node.props as Record<string, unknown>).selectable;

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-select-row"]').exists()).toBe(false);
    });

    it("posts the selection envelope from a plain toolbar action", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: selectionTableNode({ toolbarActions: [archiveAction] }) },
        });

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await nextTick();

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");

        // What the client sends is under test, so the assertion is on the request rather than the
        // DOM.
        expect(hoisted.visit).toHaveBeenCalledWith(
            "/users/archive",
            expect.objectContaining({ data: { records: ["1"], mode: "explicit" } }),
        );
    });

    it("disables the selection-carrying action while nothing is selected", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: selectionTableNode({ toolbarActions: [archiveAction] }) },
        });

        expect(wrapper.get('[data-slot="bulk-action"]').attributes("disabled")).toBeDefined();
    });
});

describe("the selected row's fill (v5's fi-selected)", () => {
    it("marks a ticked row selected, and only that row", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: selectionTableNode() } });

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        const rows = wrapper.findAll("tbody tr");
        expect(rows[0]!.attributes("data-state")).toBe("selected");
        expect(rows[2]!.attributes("data-state")).toBeUndefined();
        // The vendored row's own `bg-muted` fill is merged away: it fails the
        // muted-foreground pair in light mode.
        expect(rows[0]!.classes()).toContain("data-[state=selected]:bg-muted/40");
        expect(rows[0]!.classes()).not.toContain("data-[state=selected]:bg-muted");
    });

    it("never marks a refused row, even when select-all-matching selects everything else", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: selectionTableNode({ pagination: { page: 1, perPage: 2, total: 3, lastPage: 2, pageOptions: [2] } }) },
        });

        await wrapper.find('[data-slot="table-select-page"]').trigger("click");
        await wrapper.find('[data-slot="table-select-all-matching"]').trigger("click");

        const rows = wrapper.findAll("tbody tr");
        expect(rows[0]!.attributes("data-state")).toBe("selected");
        expect(rows[1]!.attributes("data-state")).toBeUndefined();
    });
});

// v5's selectRecords() slices to one (table.js:143-147).
describe("a cap of one, where a tick replaces rather than adds", () => {
    it("unticks the first row when a second is ticked, so one row is ever selected", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: selectionTableNode({ maxSelectableRecords: 1 }) } });
        const boxes = wrapper.findAll('[data-slot="table-select-row"]');

        await boxes[0]!.trigger("click");
        await boxes[1]!.trigger("click");

        const rows = wrapper.findAll("tbody tr");
        expect(rows[0]!.attributes("data-state")).toBeUndefined();
        expect(rows[2]!.attributes("data-state")).toBe("selected");
    });

    it("unticks the one selected row when it is clicked again", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: selectionTableNode({ maxSelectableRecords: 1 }) } });
        const box = wrapper.findAll('[data-slot="table-select-row"]')[0]!;

        await box.trigger("click");
        await box.trigger("click");

        expect(wrapper.findAll("tbody tr")[0]!.attributes("data-state")).toBeUndefined();
    });

    it("draws no selection banner, as v5 draws no indicator there, beside a cap of two that draws it", async () => {
        const one = mount(OrielNodeRenderer, { props: { node: selectionTableNode({ maxSelectableRecords: 1 }) } });
        const two = mount(OrielNodeRenderer, { props: { node: selectionTableNode({ maxSelectableRecords: 2 }) } });

        await one.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await two.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        expect(one.find('[data-slot="table-clear-selection"]').exists()).toBe(false);
        expect(two.find('[data-slot="table-clear-selection"]').exists()).toBe(true);
    });

    it("draws no select-page checkbox, beside a cap of two that draws it", () => {
        const one = mount(OrielNodeRenderer, { props: { node: selectionTableNode({ maxSelectableRecords: 1 }) } });
        const two = mount(OrielNodeRenderer, { props: { node: selectionTableNode({ maxSelectableRecords: 2 }) } });

        expect(one.find('[data-slot="table-select-page"]').exists()).toBe(false);
        expect(two.find('[data-slot="table-select-page"]').exists()).toBe(true);
    });
});

describe("per-row selectability (ADR-0040 S2)", () => {
    it("renders no checkbox on the refused row and one on each of the others", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: selectionTableNode() } });

        const rows = wrapper.findAll("tbody tr");
        expect(rows).toHaveLength(3);
        expect(rows[0]!.find('[data-slot="table-select-row"]').exists()).toBe(true);
        expect(rows[1]!.find('[data-slot="table-select-row"]').exists()).toBe(false);
        expect(rows[2]!.find('[data-slot="table-select-row"]').exists()).toBe(true);
    });

    it("cannot be selected programmatically either", () => {
        const selection = useOrielSelection({ pagination: { total: 3 } }, (key) => key !== "2");

        selection.toggle("2");

        expect(selection.isSelected("2")).toBe(false);
        expect(selection.count.value).toBe(0);
    });

    it("skips the refused row when the header selects the page", () => {
        const selection = useOrielSelection({ pagination: { total: 3 } }, (key) => key !== "2");

        selection.togglePage(["1", "2", "3"]);

        expect(selection.keys.value).toEqual(["1", "3"]);
        // Checked rather than indeterminate: every row that COULD be ticked is.
        expect(selection.pageState(["1", "2", "3"])).toBe(true);
    });

    it("reads a refused row as unselected even in all mode, where the default is selected", () => {
        const selection = useOrielSelection({ pagination: { total: 3 } }, (key) => key !== "2");

        selection.selectAllMatching();

        expect(selection.isSelected("1")).toBe(true);
        expect(selection.isSelected("2")).toBe(false);
    });
});

describe("an unpaginated table's matching total (ADR-0071 amendment)", () => {
    // `paginated(false)` omits the pagination block, so the matching total must not be read off
    // that block alone: the all-mode count would go to zero, the cross-page offer disappear, and
    // the banner paint "All 0 selected" on a table where everything is selected.
    it("reads the matching total off the rendered rows when there is no pagination block", () => {
        const rows = [{ _key: "1" }, { _key: "2" }, { _key: "3" }];

        const unpaginated = useOrielSelection({ rows });

        // The positive control: the same three rows WITH a block. If the block
        // path broke, the assertion below would still pass on its own.
        const paginated = useOrielSelection({ rows, pagination: { total: 3 } });

        unpaginated.selectAllMatching();
        paginated.selectAllMatching();

        expect(paginated.total.value).toBe(3);
        expect(unpaginated.total.value).toBe(3);
        expect(unpaginated.count.value).toBe(3);
        expect(unpaginated.allSelected.value).toBe(true);
    });

    it("still offers select-all-matching on an unpaginated table with a partial selection", () => {
        const rows = [{ _key: "1" }, { _key: "2" }, { _key: "3" }];

        const selection = useOrielSelection({ rows });

        selection.toggle("1");

        // count 1 of a matching 3, which is exactly the condition the offer
        // exists for. A zeroed total makes `count < total` false and the offer
        // vanishes with nothing reporting a problem.
        expect(selection.count.value).toBe(1);
        expect(selection.canSelectAll.value).toBe(true);
    });
});

describe("the two selection flags (ADR-0040 T2)", () => {
    it("withholds the cross-page offer under selectCurrentPageOnly", () => {
        const withOffer = useOrielSelection({ pagination: { total: 50 } });
        const withoutOffer = useOrielSelection({ pagination: { total: 50 }, selectCurrentPageOnly: true });

        withOffer.toggle("1");
        withoutOffer.toggle("1");

        // The suppression and its positive control together.
        expect(withOffer.canSelectAll.value).toBe(true);
        expect(withoutOffer.canSelectAll.value).toBe(false);
    });

    it("keeps the selection across a filter change only under keepSelectionWhenFiltered", async () => {
        const dropping = reactive({
            pagination: { total: 3 },
            filters: [{ name: "role", label: "Role", value: {} }],
        });
        const keeping = reactive({
            pagination: { total: 3 },
            filters: [{ name: "role", label: "Role", value: {} }],
            keepSelectionWhenFiltered: true,
        });

        const dropped = useOrielSelection(dropping);
        const kept = useOrielSelection(keeping);

        dropped.toggle("1");
        kept.toggle("1");

        dropping.filters[0]!.value = { value: "member" };
        keeping.filters[0]!.value = { value: "member" };
        await nextTick();

        // The suppression and its positive control together: the default is v5's
        // and clears, and only the opted-out table survives the query change.
        expect(dropped.isSelected("1")).toBe(false);
        expect(kept.isSelected("1")).toBe(true);
    });

    it("clears the selection after a successful action that asked to", async () => {
        const node = selectionTableNode({
            toolbarActions: [
                {
                    type: "action",
                    props: {
                        label: "Archive selected",
                        action: "/users/archive",
                        accessesSelectedRecords: true,
                        deselectRecordsAfterCompletion: true,
                    },
                },
            ],
        });

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await nextTick();
        expect(wrapper.text()).toContain("1 selected");

        await wrapper.get('[data-slot="bulk-action"]').trigger("click");

        // Drive Inertia's success branch, the only one that clears: a failure leaves the selection
        // to retry with, where v5 deselects in a finally.
        const options = hoisted.visit.mock.calls[0]![1] as { onSuccess: (page: unknown) => void };
        options.onSuccess({ props: {} });
        await nextTick();

        expect(wrapper.text()).not.toContain("1 selected");
    });

    it("keeps the selection when the action did not ask to clear it", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: selectionTableNode({ toolbarActions: [archiveAction] }) },
        });

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await nextTick();
        await wrapper.get('[data-slot="bulk-action"]').trigger("click");

        const options = hoisted.visit.mock.calls[0]![1] as { onSuccess: (page: unknown) => void };
        options.onSuccess({ props: {} });
        await nextTick();

        expect(wrapper.text()).toContain("1 selected");
    });
});

// v5's header checkbox never sees a row it cannot tick, so neither does the cap that disables it.
describe("the cap beside a refused row (R3-01)", () => {
    const pageBox = (wrapper: ReturnType<typeof mount>) => wrapper.get('[data-slot="table-select-page"]');

    it("leaves the page checkbox enabled when ticking every selectable row fits the cap", () => {
        // Three rows, one refused, a cap of two: the page selects two.
        const wrapper = mount(OrielNodeRenderer, { props: { node: selectionTableNode({ maxSelectableRecords: 2 }) } });

        expect(pageBox(wrapper).attributes("disabled")).toBeUndefined();
        expect(pageBox(wrapper).attributes("aria-label")).toBe("Select all on this page");
    });

    it("leaves the page checkbox enabled once every selectable row is ticked, so one click unticks the page", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: selectionTableNode({ maxSelectableRecords: 2 }) } });

        for (const box of wrapper.findAll('[data-slot="table-select-row"]')) {
            await box.trigger("click");
        }

        expect(wrapper.text()).toContain("2 selected");
        expect(pageBox(wrapper).attributes("disabled")).toBeUndefined();
    });

    it("still disables it when the selectable rows exceed the cap", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: selectionTableNode({ maxSelectableRecords: 2, rows: [{ _key: "1", name: "A" }, { _key: "2", name: "B", _selectable: false }, { _key: "3", name: "C" }, { _key: "4", name: "D" }] }) } });

        expect(pageBox(wrapper).attributes("disabled")).toBeDefined();
        expect(pageBox(wrapper).attributes("aria-label")).toBe("Selection limit reached, 2 maximum");
    });
});

// Headed mode disables a checkbox at the cap and says why; the columns layout draws the same.
describe("the cap in columns-layout mode (R3-06)", () => {
    const layout = (overrides: Record<string, unknown> = {}) =>
        selectionTableNode({
            columnsLayout: true,
            columns: [{ type: "stack", children: [{ key: "name", label: "Name" }] }],
            maxSelectableRecords: 2,
            rows: [{ _key: "1", name: "A" }, { _key: "2", name: "B" }, { _key: "3", name: "C" }],
            ...overrides,
        });

    it("disables the page checkbox and names the cap when the page exceeds it", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: layout() } });
        const box = wrapper.get('[data-slot="table-select-page"]');

        expect(wrapper.find("table").exists()).toBe(false);
        expect(box.attributes("disabled")).toBeDefined();
        expect(box.attributes("aria-label")).toBe("Selection limit reached, 2 maximum");
        expect(box.attributes("title")).toBe("Selection limit reached, 2 maximum");
    });

    it("disables the third record's checkbox at the cap and names the cap, the ticked ones staying enabled", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: layout() } });
        const boxes = () => wrapper.findAll('[data-slot="table-select-row"]');

        await boxes()[0]!.trigger("click");
        await boxes()[1]!.trigger("click");

        expect(boxes().map((box) => box.attributes("disabled") !== undefined)).toEqual([false, false, true]);
        expect(boxes()[2]!.attributes("aria-label")).toBe("Selection limit reached, 2 maximum");
        expect(boxes()[2]!.attributes("title")).toBe("Selection limit reached, 2 maximum");
        expect(boxes()[0]!.attributes("aria-label")).toBe("Select row");
    });

    it("keeps everything enabled with no cap", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: layout({ maxSelectableRecords: undefined }) } });

        expect(wrapper.get('[data-slot="table-select-page"]').attributes("disabled")).toBeUndefined();
        expect(wrapper.findAll('[data-slot="table-select-row"]').every((box) => box.attributes("disabled") === undefined)).toBe(true);
    });
});

// ADR-0044 names the header as the home of a plain action carrying the selection; it clears after
// completion as the toolbar's does (R3-09).
describe("a header action carrying the selection", () => {
    async function runHeader(deselect: boolean): Promise<ReturnType<typeof mount>> {
        const node = selectionTableNode({
            heading: "Users",
            headerActions: [{ type: "action", props: { label: "Archive selected", action: "/users/archive", accessesSelectedRecords: true, ...(deselect ? { deselectRecordsAfterCompletion: true } : {}) } }],
        });
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await nextTick();
        expect(wrapper.text()).toContain("1 selected");

        await wrapper.get('[data-slot="table-header-actions"] [data-slot="bulk-action"]').trigger("click");
        (hoisted.visit.mock.calls[0]![1] as { onSuccess: (page: unknown) => void }).onSuccess({ props: {} });
        await nextTick();

        return wrapper;
    }

    it("clears the selection after a successful run that asked to", async () => {
        expect((await runHeader(true)).text()).not.toContain("1 selected");
    });

    it("keeps the selection when it did not ask to", async () => {
        expect((await runHeader(false)).text()).toContain("1 selected");
    });
});
