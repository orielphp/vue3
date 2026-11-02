import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

// The group checkbox selects its whole group across every page, from the keys the server sends on
// the descriptor; selectGroupsOnly() leaves the group checkboxes and row checkboxes; groupsOnly()
// renders one summary row per group.

const TRANSLATIONS = {
    selectedCount: ":count selected",
    clearSelection: "Clear selection",
    selectRow: "Select row",
    selectPage: "Select all on this page",
    selectAllMatching: "Select all :total",
    allSelected: "All :total selected",
};

function groupedNode(overrides: Record<string, unknown> = {}): OrielNode {
    return {
        type: "table",
        props: {
            id: "projects",
            columns: [{ key: "name", label: "Name", sortable: true }, { key: "budget", label: "Budget", align: "end" }],
            // Page 1 of 2: A1 and A2 render, A3 is on page 2.
            rows: [
                { _key: "1", name: "A1", budget: "10" },
                { _key: "2", name: "A2", budget: "20" },
            ],
            toolbarActions: [{ type: "bulk-action", props: { label: "Archive selected", action: "/projects/archive" } }],
            group: { key: "status" },
            groups: [{ key: "active", title: "Status: active", count: 2, keys: ["1", "2", "3"] }],
            pagination: { page: 1, perPage: 2, total: 5, lastPage: 3, pageOptions: [2] },
            translations: TRANSLATIONS,
            ...overrides,
        },
    } as OrielNode;
}

function render(overrides: Record<string, unknown> = {}) {
    return mount(OrielNodeRenderer, { attachTo: document.body, props: { node: groupedNode(overrides) } });
}

async function fireArchive(wrapper: ReturnType<typeof render>): Promise<void> {
    await wrapper.get('[data-slot="table-bulk-actions"]').trigger("click");
    await flushPromises();

    const item = Array.from(document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')).find(
        (candidate) => candidate.textContent?.trim() === "Archive selected",
    );

    item!.click();
    await flushPromises();
}

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.visit.mockReset();
    window.history.replaceState({}, "", "/projects");
});

afterEach(() => {
    document.body.querySelectorAll('[data-slot^="dropdown-menu"]').forEach((node) => node.remove());
});

describe("the group checkbox across pages (ADR-0098)", () => {
    it("selects every key the server sent, including the ones on other pages", async () => {
        const wrapper = render();

        await wrapper.get('[data-slot="table-group-select"]').trigger("click");

        expect(wrapper.get('[data-slot="table-selection-count"]').text()).toBe("3 selected");

        await fireArchive(wrapper);

        expect(hoisted.visit).toHaveBeenCalledWith(
            "/projects/archive",
            expect.objectContaining({ data: { records: ["1", "2", "3"], mode: "explicit" } }),
        );
    });

    it("covers only the rows on the page when the server sent no keys", async () => {
        const wrapper = render({ groups: [{ key: "active", title: "Status: active", count: 2 }] });

        await wrapper.get('[data-slot="table-group-select"]').trigger("click");

        expect(wrapper.get('[data-slot="table-selection-count"]').text()).toBe("2 selected");
    });

    it("reads indeterminate while the group is selected only on this page", async () => {
        const wrapper = render();

        await wrapper.get('[data-slot="table-select-page"]').trigger("click");

        expect(wrapper.get('[data-slot="table-group-select"]').attributes("data-state")).toBe("indeterminate");

        await wrapper.get('[data-slot="table-group-select"]').trigger("click");

        expect(wrapper.get('[data-slot="table-group-select"]').attributes("data-state")).toBe("checked");
        expect(wrapper.get('[data-slot="table-selection-count"]').text()).toBe("3 selected");
    });

    it("unticks the whole group out of an all-mode selection, into the except-list", async () => {
        const wrapper = render();

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");
        await wrapper.get('[data-slot="table-select-all-matching"]').trigger("click");
        await wrapper.get('[data-slot="table-group-select"]').trigger("click");

        expect(wrapper.get('[data-slot="table-selection-count"]').text()).toBe("2 selected");

        await fireArchive(wrapper);

        expect(hoisted.visit).toHaveBeenCalledWith(
            expect.stringContaining("/projects/archive"),
            expect.objectContaining({ data: { mode: "all", deselected: ["1", "2", "3"] } }),
        );
    });
});

describe("selectGroupsOnly() (ADR-0098)", () => {
    it("removes the page checkbox and the Select all offer, and keeps the row and group checkboxes", async () => {
        const wrapper = render({ selectGroupsOnly: true });

        expect(wrapper.find('[data-slot="table-group-select"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-select-row"]')).toHaveLength(2);
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(false);

        await wrapper.get('[data-slot="table-group-select"]').trigger("click");

        expect(wrapper.get('[data-slot="table-selection-count"]').text()).toBe("3 selected");
        expect(wrapper.find('[data-slot="table-select-all-matching"]').exists()).toBe(false);
    });

    it("draws the page checkbox and the offer without the flag, the positive control", async () => {
        const wrapper = render();

        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);

        await wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click");

        expect(wrapper.find('[data-slot="table-select-all-matching"]').exists()).toBe(true);
    });

    it("keeps the header's selection cell, so the column still lines up", () => {
        const wrapper = render({ selectGroupsOnly: true });

        expect(wrapper.findAll("thead th")).toHaveLength(3);
        expect(wrapper.findAll("thead th")[0]!.find('[role="checkbox"]').exists()).toBe(false);
    });
});

describe("groupsOnly() (ADR-0098)", () => {
    function report(overrides: Record<string, unknown> = {}) {
        return render({
            rows: undefined,
            pagination: undefined,
            groupsOnly: true,
            groups: [
                { key: "active", title: "Status: active", count: 3, summary: { heading: "Status: active", values: { budget: "60" } } },
                { key: "planned", title: "Status: planned", count: 2, summary: { heading: "Status: planned", values: { budget: "12" } } },
            ],
            summaries: [{ heading: "Total", values: { budget: "72" } }],
            ...overrides,
        });
    }

    it("renders one row per group, headed by the group as the row's own header", () => {
        const wrapper = report();
        const rows = wrapper.findAll("tbody tr");

        expect(rows.map((row) => row.attributes("data-slot"))).toEqual(["table-group-summary", "table-group-summary"]);
        expect(rows.map((row) => row.get('th[scope="row"]').text())).toEqual(["Status: active", "Status: planned"]);
        expect(rows[0]!.get('[data-oriel-summary-key="budget"]').text()).toBe("60");
        expect(wrapper.get('[data-slot="table-summary"]').text()).toContain("72");
    });

    it("draws no group header, no checkbox, no sort control and no pager", () => {
        const wrapper = report();

        expect(wrapper.find('[data-slot="table-group-header"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-group-select"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-sort-column"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(false);
        // One cell per column and nothing leading it: no selection column.
        expect(wrapper.findAll("thead th")).toHaveLength(2);
    });

    it("draws the sort control and the checkboxes on the same table while it is an ordinary one", () => {
        const wrapper = render();

        expect(wrapper.find('[data-slot="table-sort-column"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(true);
        expect(wrapper.find('th[scope="row"]').exists()).toBe(false);
    });

    it("shows the empty state when no group matched", () => {
        const wrapper = report({ groups: [], summaries: [] });

        expect(wrapper.find('[data-slot="table-group-summary"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-empty-state"]').exists()).toBe(true);
    });
});

// The group checkbox against the selection cap.
describe("the group checkbox against the selection cap (ADR-0098 review)", () => {
    // "Radio mode" is Oriel's nickname, not a v5 term: a cap of one replaces rather than adds, as
    // v5's selectRecords() slices to one (table.js:143-147).
    it("draws no group checkbox at a cap of one, which is v5's radio mode", () => {
        expect(render({ maxSelectableRecords: 1 }).find('[data-slot="table-group-select"]').exists()).toBe(false);
        // The control: a cap of two keeps it.
        expect(render({ maxSelectableRecords: 3 }).find('[data-slot="table-group-select"]').exists()).toBe(true);
    });

    it("disables a group larger than the cap allows, and says why", async () => {
        const wrapper = render({ maxSelectableRecords: 2, translations: { ...TRANSLATIONS, selectionCapReached: "Selection limit reached, :max maximum" } });
        const box = wrapper.get('[data-slot="table-group-select"]');

        expect(box.attributes("disabled")).toBeDefined();
        expect(box.attributes("aria-label")).toBe("Selection limit reached, 2 maximum");
        expect(box.attributes("title")).toBe("Selection limit reached, 2 maximum");

        await box.trigger("click");

        expect(wrapper.find('[data-slot="table-selection-count"]').exists()).toBe(false);

        // The control: a cap the group fits under leaves it enabled and named.
        const fits = render({ maxSelectableRecords: 3 }).get('[data-slot="table-group-select"]');

        expect(fits.attributes("disabled")).toBeUndefined();
        expect(fits.attributes("aria-label")).toBe("Select all in Status: active");
    });
});

// The server's side is pinned in TableGroupsOnlyTest; this pins how the renderer draws the shape
// the server sends.
describe("groupsOnly() groups whose summaries came out empty (ADR-0098 review)", () => {
    it("draws the group headed by its title, its empty column still a cell of its own", () => {
        const wrapper = render({
            rows: undefined,
            pagination: undefined,
            groupsOnly: true,
            groups: [
                { key: "", title: "Kind: None", count: 1, summary: { heading: "Kind: None", values: { budget: [] } } },
                { key: "alpha", title: "Kind: alpha", count: 2, summary: { heading: "Kind: alpha", values: { budget: "7" } } },
            ],
        });
        const rows = wrapper.findAll("tbody tr");

        expect(rows.map((row) => row.get('th[scope="row"]').text())).toEqual(["Kind: None", "Kind: alpha"]);
        expect(rows[0]!.get('[data-oriel-summary-key="budget"]').text()).toBe("");
        expect(wrapper.find('[data-slot="table-empty-state"]').exists()).toBe(false);
    });
});
