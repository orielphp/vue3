import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn() }, usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { filtersHasTrigger, resolveFiltersLayout } from "@/lib/filterFormClasses";

// v5's filtersFormSchema(), filtersFormMaxHeight(), a filter's columnStart() and the Hidden layout.
const TABLE = {
    id: "members",
    columns: [{ key: "name", label: "Name" }],
    rows: [{ _key: "1", name: "Ada" }],
    filters: [
        { name: "role", label: "Role", options: [{ value: "admin", label: "Admin" }] },
        { name: "recent", label: "Recent signups", type: "base" },
    ],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
};

const table = (extra: Record<string, unknown>) =>
    mount(OrielNodeRenderer, { attachTo: document.body, props: { node: { type: "table", props: { ...TABLE, ...extra } } as OrielNode } });

const slot = (name: string): OrielNode => ({ type: "table-filter-slot", props: { name } });

describe("filtersFormSchema", () => {
    it("draws the author's layout around each filter's own control, in the order the tree names them", () => {
        const wrapper = table({
            filtersLayout: "before-content",
            filtersFormSchema: [
                { type: "section", props: { heading: "Visibility" }, children: [slot("recent")] },
                slot("role"),
            ],
        });

        const text = wrapper.text();
        const section = wrapper.get('[data-slot="table-filter-recent"]');

        expect(text).toContain("Visibility");
        expect(section.element.closest("[data-slot='card']")).not.toBeNull();
        expect(wrapper.find('[data-slot="table-filter-role"]').exists()).toBe(true);
        expect(wrapper.findAll("[data-slot^='table-filter-']").map((node) => node.attributes("data-slot")).filter((slotName) => ["table-filter-recent", "table-filter-role"].includes(slotName ?? ""))).toEqual(["table-filter-recent", "table-filter-role"]);
    });

    it("draws the flat grid when no schema came", () => {
        const wrapper = table({ filtersLayout: "before-content" });

        expect(wrapper.find("[data-oriel-table-filters-grid]").exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filter-role"]').exists()).toBe(true);
    });
});

describe("the hidden layout", () => {
    it("is a layout with no trigger and no form, the filters staying in state", () => {
        expect(resolveFiltersLayout("hidden")).toBe("hidden");
        expect(filtersHasTrigger("hidden")).toBe(false);

        const wrapper = table({ filtersLayout: "hidden" });

        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-filter-role"]').exists()).toBe(false);
        expect(wrapper.find("[data-oriel-table-filters]").exists()).toBe(false);
    });
});

describe("a filter's column start", () => {
    it("lands on the filter's cell as a grid start class", () => {
        const wrapper = table({ filtersLayout: "before-content", filtersFormColumns: 3, filters: [{ ...TABLE.filters[0], columnStart: 2 }, TABLE.filters[1]] });

        expect(wrapper.get('[data-slot="table-filter-role"]').classes()).toContain("lg:col-start-2");
    });
});

describe("filtersFormMaxHeight", () => {
    it("bounds the dropdown's scroll area with the author's length", async () => {
        const wrapper = table({ filtersFormMaxHeight: "20rem" });

        await wrapper.get('[data-slot="table-filters-trigger"]').trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect((document.querySelector('[data-slot="table-filters"]') as HTMLElement | null)?.style.maxHeight).toBe("20rem");
    });
});

describe("filtersFormSchema grid items", () => {
    it("gives a placed filter its own span and start on the grid item, and honors a layout node's span", () => {
        const wrapper = table({
            filtersLayout: "before-content",
            filtersFormColumns: 3,
            filters: [{ ...TABLE.filters[0], columnStart: 2, columnSpan: 2 }, TABLE.filters[1]],
            filtersFormSchema: [
                { type: "section", props: { heading: "Visibility", columnSpan: "full" }, children: [slot("recent")] },
                slot("role"),
            ],
        });

        const item = wrapper.get('[data-slot="table-filter-role"]').element.parentElement as HTMLElement;

        expect(item.className).toContain("lg:col-start-2");
        expect(item.className).toContain("lg:col-span-2");
        expect((wrapper.get('[data-slot="card"]').element.parentElement as HTMLElement).className).toContain("col-span-full");
    });
});
