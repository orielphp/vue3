import { enableAutoUnmount, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get }, usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

const RECENT = { name: "recent", label: "Recent signups", type: "base" };
const ROLE = {
    name: "role",
    label: "Role",
    multiple: true,
    options: [
        { value: "admin", label: "Admin" },
        { value: "member", label: "Member" },
    ],
};

function mountTable(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, {
        attachTo: document.body,
        props: {
            node: {
                type: "table",
                props: {
                    id: "members",
                    columns: [{ key: "name", label: "Name" }],
                    rows: [{ _key: "1", name: "Ada" }],
                    ...props,
                },
            } as OrielNode,
        },
    });
}

function lastVisitUrl(): string {
    const calls = hoisted.get.mock.calls;

    return decodeURIComponent(calls[calls.length - 1]![0] as string);
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/members");
});

describe("a filter placed in one of the table's regions", () => {
    it("draws in its region and leaves the layout and its trigger to the rest", () => {
        const wrapper = mountTable({ filters: [{ ...RECENT, placement: "toolbar-start" }, ROLE] });
        const region = wrapper.find('[data-region="toolbar-start"]');

        expect(region.find('[data-slot="table-filter-recent"]').exists()).toBe(true);
        expect(region.find('[data-slot="table-filter-role"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
    });

    it("draws no layout trigger when every filter is placed, which a placed one alone does not suppress", () => {
        const placed = mountTable({ filters: [{ ...RECENT, placement: "above-content" }] });

        expect(placed.find('[data-region="above-content"] [data-slot="table-filter-recent"]').exists()).toBe(true);
        expect(placed.find('[data-slot="table-filters-trigger"]').exists()).toBe(false);
    });

    it("stages a change until Apply, then applies it in one navigation", async () => {
        const wrapper = mountTable({ filters: [{ ...RECENT, placement: "toolbar-end" }, ROLE] });
        const region = wrapper.find('[data-region="toolbar-end"]');

        await region.find('[data-slot="table-filter-checkbox"]').trigger("click");
        expect(hoisted.get).not.toHaveBeenCalled();

        await region.find('[data-slot="table-filters-apply"]').trigger("click");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[recent][isActive]=1");
    });

    it("shares the layout's buffer, so one Apply carries what both staged", async () => {
        const wrapper = mountTable({ filters: [{ ...RECENT, placement: "above-content" }, ROLE] });

        await wrapper.find('[data-slot="table-filters-trigger"]').trigger("click");
        document.body.querySelector<HTMLElement>('[data-slot="table-filters"] [data-slot="table-filter-member"]')!.click();
        await nextTick();
        await wrapper.find('[data-region="above-content"] [data-slot="table-filter-checkbox"]').trigger("click");
        await wrapper.find('[data-region="above-content"] [data-slot="table-filters-apply"]').trigger("click");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[recent][isActive]=1");
        expect(lastVisitUrl()).toContain("filter[role][values][]=admin");
    });

    it("applies each change at once and draws no Apply under live filters", async () => {
        const wrapper = mountTable({ filters: [{ ...RECENT, placement: "footer" }], liveFilters: true });

        expect(wrapper.find('[data-region="footer"] [data-slot="table-filters-apply"]').exists()).toBe(false);

        await wrapper.find('[data-region="footer"] [data-slot="table-filter-checkbox"]').trigger("click");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[recent][isActive]=1");
    });

    it("shows the applied value, and the new one after the server answers", async () => {
        const wrapper = mountTable({ filters: [{ ...RECENT, placement: "below-content", value: { isActive: "1" } }] });
        const checked = () => wrapper.find('[data-region="below-content"] [data-slot="table-filter-checkbox"]').attributes("data-state");

        expect(checked()).toBe("checked");

        await wrapper.setProps({
            node: {
                type: "table",
                props: { id: "members", columns: [{ key: "name", label: "Name" }], rows: [], filters: [{ ...RECENT, placement: "below-content" }] },
            } as OrielNode,
        });

        expect(checked()).toBe("unchecked");
    });

    it("keeps a staged value across a re-render that leaves the applied state alone, as a poll's does", async () => {
        const node = (rows: unknown[]) => ({
            type: "table",
            props: { id: "members", columns: [{ key: "name", label: "Name" }], rows, filters: [{ ...RECENT, placement: "toolbar-end" }, ROLE] },
        }) as OrielNode;
        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: node([{ _key: "1", name: "Ada" }]) } });
        const checkbox = () => wrapper.find('[data-region="toolbar-end"] [data-slot="table-filter-checkbox"]');

        await checkbox().trigger("click");
        await wrapper.setProps({ node: node([{ _key: "1", name: "Ada" }, { _key: "2", name: "Grace" }]) });

        expect(checkbox().attributes("data-state")).toBe("checked");

        await wrapper.find('[data-region="toolbar-end"] [data-slot="table-filters-apply"]').trigger("click");

        expect(lastVisitUrl()).toContain("filter[recent][isActive]=1");
    });
});
