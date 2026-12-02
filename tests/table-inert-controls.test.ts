import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

const TRANSLATIONS = { paginationSummary: "Showing :first to :last of :total results", paginationPrevious: "Previous", paginationNext: "Next" };

function renderTable(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, {
        props: {
            node: {
                type: "table",
                props: {
                    id: "members",
                    columns: [{ key: "name", label: "Name" }],
                    rows: [{ _key: "1", name: "Ada" }],
                    translations: TRANSLATIONS,
                    ...props,
                },
            } as OrielNode,
        },
    });
}

// D11 (ADR-0011 amendment): a records() array table sends no pageOptions, no sortable mark and no
// sort, and the renderer draws no control it cannot honour.
describe("a table the server sent no inert control for", () => {
    it("draws no Rows per page select without pageOptions, and keeps the summary", () => {
        const wrapper = renderTable({ pagination: { page: 1, perPage: 10, total: 1, lastPage: 1 } });

        expect(wrapper.find('[data-slot="table-per-page"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(true);
    });

    it("draws the select when pageOptions arrive", () => {
        const wrapper = renderTable({ pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25] } });

        expect(wrapper.find('[data-slot="table-per-page"]').exists()).toBe(true);
    });

    it("draws no sort button and no aria-sort on a header with no sortable mark", () => {
        const wrapper = renderTable({});
        const header = wrapper.get('[data-slot="table-head"]');

        expect(header.find('[data-slot="table-sort-column"]').exists()).toBe(false);
        expect(header.attributes("aria-sort")).toBeUndefined();
    });

    it("keeps the sort button and aria-sort on a sortable header", () => {
        const wrapper = renderTable({ columns: [{ key: "name", label: "Name", sortable: true }] });
        const header = wrapper.get('[data-slot="table-head"]');

        expect(header.find('[data-slot="table-sort-column"]').exists()).toBe(true);
        expect(header.attributes("aria-sort")).toBe("none");
    });
});
