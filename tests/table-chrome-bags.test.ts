import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn() }, usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

function mountTable(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, {
        props: {
            node: {
                type: "table",
                props: {
                    id: "members",
                    columns: [{ key: "name", label: "Name", searchable: true }],
                    search: { enabled: true },
                    rows: [{ _key: "1", name: "Ada" }],
                    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
                    ...props,
                },
            } as OrielNode,
        },
    });
}

describe("the table's chrome bags", () => {
    it("lets the author's key win and concatenates class, on each of the three elements", () => {
        const wrapper = mountTable({
            extraAttributes: { "aria-busy": "false", class: "host-table" },
            extraToolbarAttributes: { "data-slot": "host-toolbar", class: "host-toolbar" },
            extraPaginationAttributes: { "data-slot": "host-pagination" },
        });

        expect(wrapper.attributes("aria-busy")).toBe("false");
        expect(wrapper.classes()).toContain("host-table");

        const toolbar = wrapper.find('[data-slot="host-toolbar"]');

        expect(toolbar.classes()).toEqual(expect.arrayContaining(["host-toolbar", "flex", "pb-4"]));
        expect(wrapper.find('[data-slot="host-pagination"]').find('[data-slot="table-per-page"]').exists()).toBe(true);
    });

    it("draws none of the three without a bag", () => {
        const wrapper = mountTable({});

        expect(wrapper.find('[data-slot="table-toolbar"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-pagination"]').exists()).toBe(true);
        expect(wrapper.attributes("class")).toBeUndefined();
    });
});
