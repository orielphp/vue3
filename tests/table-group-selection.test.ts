import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

// ADR-0098: the group checkbox selects its whole group across every page, from
// the keys the server sends on the descriptor; selectGroupsOnly() leaves it as
// the only selection control; groupsOnly() renders one summary row per group.

const TRANSLATIONS = {
    selectedCount: ":count selected",
    clearSelection: "Clear selection",
    selectRow: "Select row",
    selectPage: "Select all on this page",
    selectAllMatching: "Select all :total",
    allSelected: "All :total selected",
    selectGroup: "Select :title",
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
    it("leaves the group checkbox as the only selection control", async () => {
        const wrapper = render({ selectGroupsOnly: true });

        expect(wrapper.find('[data-slot="table-group-select"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-select-row"]')).toHaveLength(0);
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(false);

        await wrapper.get('[data-slot="table-group-select"]').trigger("click");

        expect(wrapper.get('[data-slot="table-selection-count"]').text()).toBe("3 selected");
        expect(wrapper.find('[data-slot="table-select-all-matching"]').exists()).toBe(false);
    });

    it("draws every control without the flag, the positive control", async () => {
        const wrapper = render();

        expect(wrapper.findAll('[data-slot="table-select-row"]')).toHaveLength(2);
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);

        await wrapper.get('[data-slot="table-group-select"]').trigger("click");

        expect(wrapper.find('[data-slot="table-select-all-matching"]').exists()).toBe(true);
    });

    it("keeps the selection cell in every row, so the group checkbox still lines up", () => {
        const wrapper = render({ selectGroupsOnly: true });
        const cellsOf = (index: number) => wrapper.findAll("tbody tr")[index]!.findAll("td, th").reduce((total, cell) => total + Number(cell.attributes("colspan") ?? 1), 0);

        // Row 0 is the group header, row 1 the first record.
        expect(cellsOf(1)).toBe(cellsOf(0));
        expect(wrapper.findAll("thead th")).toHaveLength(3);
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
