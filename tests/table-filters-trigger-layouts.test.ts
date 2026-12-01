import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn() }, usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { PopoverContent } from "reka-ui";
import { filtersHasTrigger, type FiltersLayout } from "@/lib/filterFormClasses";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const TABLE = {
    id: "members",
    columns: [{ key: "name", label: "Name" }],
    rows: [{ _key: "1", name: "Ada" }],
    filters: [
        {
            name: "role",
            label: "Role",
            options: [
                { value: "admin", label: "Admin" },
                { value: "member", label: "Member" },
            ],
        },
    ],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
};

const trigger = (layout: string | undefined) =>
    mount(OrielNodeRenderer, { props: { node: { type: "table", props: { ...TABLE, filtersLayout: layout } } as OrielNode } }).find(
        '[data-slot="table-filters-trigger"]',
    );

describe("the filters trigger", () => {
    // Which layouts draw one is a divergence from v5, which also draws it for the plain before and
    // after-content layouts, where a click toggles nothing.
    it.each<[FiltersLayout, boolean]>([
        ["dropdown", true],
        ["modal", true],
        ["before-content-collapsible", true],
        ["after-content-collapsible", true],
        ["before-content", false],
        ["after-content", false],
        ["above-content", false],
        ["above-content-collapsible", false],
        ["below-content", false],
    ])("%s draws it: %s", (layout, drawn) => {
        expect(filtersHasTrigger(layout)).toBe(drawn);
    });

    it("is absent in the table for a plain before or after-content layout and present for its collapsible twin", () => {
        expect(trigger("before-content").exists()).toBe(false);
        expect(trigger("after-content").exists()).toBe(false);
        expect(trigger("before-content-collapsible").exists()).toBe(true);
        expect(trigger("after-content-collapsible").exists()).toBe(true);
        expect(trigger(undefined).exists()).toBe(true);
    });

    it("leaves the always-visible form in place when there is no trigger to open it", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "table", props: { ...TABLE, filtersLayout: "before-content" } } as OrielNode },
        });

        expect(wrapper.find('[data-slot="table-filter-role"]').exists()).toBe(true);
    });

    it("toggles the collapsible block through its trigger", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "table", props: { ...TABLE, filtersLayout: "before-content-collapsible" } } as OrielNode },
        });

        const filterRow = '[data-slot="table-filter-role"]';
        const closed = wrapper.find(filterRow).exists();

        await wrapper.get('[data-slot="table-filters-trigger"]').trigger("click");

        expect(wrapper.find(filterRow).exists()).toBe(!closed);
    });
});

describe("filtersFormWidth() on the dropdown", () => {
    async function openDropdown(width?: string): Promise<HTMLElement> {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "table", props: { ...TABLE, filtersLayout: "dropdown", ...(width === undefined ? {} : { filtersFormWidth: width }) } } as OrielNode },
            attachTo: document.body,
        });

        await wrapper.get('[data-slot="table-filters-trigger"]').trigger("click");
        await vi.waitFor(() => expect(document.body.querySelector('[data-slot="table-filters"]')).not.toBeNull());

        return document.body.querySelector<HTMLElement>('[data-slot="table-filters"]')!;
    }

    it("bounds the popover at the declared width rather than the fixed w-72", async () => {
        const panel = await openDropdown("2xl");

        expect(panel.classList.contains("max-w-2xl")).toBe(true);
        expect(panel.classList.contains("w-72")).toBe(false);
        document.body.innerHTML = "";
    });

    it("keeps w-72 when no width is declared", async () => {
        const panel = await openDropdown();

        expect(panel.classList.contains("w-72")).toBe(true);
        document.body.innerHTML = "";
    });
});

describe("the filters dropdown", () => {
    // v5's dropdowns sit on Alpine's x-anchor, `shift({padding: 5})` (alpinejs packages/anchor/src/index.js:39),
    // so a dropdown kept on screen stays 5px off its edge; reka's default padding is 0, flush at a phone's edge.
    it("keeps 5px from the screen's edge, as v5's anchored dropdowns do", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "table", props: TABLE } as OrielNode }, attachTo: document.body });
        await wrapper.get('[data-slot="table-filters-trigger"]').trigger("click");

        expect(wrapper.findComponent(PopoverContent).props("collisionPadding")).toBe(5);
        wrapper.unmount();
    });
});

