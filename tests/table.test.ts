import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

// OrielTable drives Inertia visits through router.get; spy on it so the URL
// state changes can be asserted without an Inertia app.
vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const TABLE_PROPS = {
    id: "members",
    columns: [
        { key: "name", label: "Name", sortable: true },
        { key: "email", label: "Email", sortable: true },
    ],
    rows: [
        { _key: "1", name: "Ada Lovelace", email: "ada@example.com" },
        { _key: "2", name: "Grace Hopper", email: "grace@example.com" },
    ],
    sort: { column: "name", direction: "asc" },
    pagination: { page: 1, perPage: 10, total: 40, lastPage: 4, perPageOptions: [10, 25, 50] },
};

function renderTable(props: Record<string, unknown> = TABLE_PROPS) {
    return mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode } });
}

function firstVisitUrl(): string {
    return hoisted.get.mock.calls[0]![0] as string;
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/members");
});

describe("OrielTable", () => {
    it("navigates to an ascending sort on a previously unsorted column and resets the page", async () => {
        const wrapper = renderTable();
        const emailHeader = wrapper.findAll('[data-slot="table-head"]')[1]!;

        await emailHeader.get("button").trigger("click");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(firstVisitUrl()).toContain("sort=email");
        expect(firstVisitUrl()).toContain("page=1");
        expect(hoisted.get).toHaveBeenCalledWith(
            expect.any(String),
            {},
            expect.objectContaining({ preserveState: true, preserveScroll: true }),
        );
    });

    it("toggles the active ascending column to descending using the minus prefix", async () => {
        const wrapper = renderTable();
        const nameHeader = wrapper.findAll('[data-slot="table-head"]')[0]!;

        await nameHeader.get("button").trigger("click");

        expect(firstVisitUrl()).toContain("sort=-name");
    });

    it("announces the sorted column through aria-sort", () => {
        const wrapper = renderTable();
        const headers = wrapper.findAll('[data-slot="table-head"]');

        expect(headers[0]!.attributes("aria-sort")).toBe("ascending");
        expect(headers[1]!.attributes("aria-sort")).toBe("none");
    });

    it("navigates to the next page from the pagination control", async () => {
        const wrapper = renderTable();

        await wrapper.get('[data-slot="pagination-next"]').trigger("click");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(firstVisitUrl()).toContain("page=2");
    });

    it("renders a skeleton and marks the table busy while a reload is in flight", async () => {
        hoisted.get.mockImplementation((_url, _data, options) => {
            (options as { onStart?: () => void })?.onStart?.();
        });
        const wrapper = renderTable();

        await wrapper.findAll('[data-slot="table-head"]')[1]!.get("button").trigger("click");
        await nextTick();

        expect(wrapper.find('[data-slot="skeleton"]').exists()).toBe(true);
        expect(wrapper.find('[aria-busy="true"]').exists()).toBe(true);
    });

    it("tolerates a column key a row does not carry by rendering a blank cell", () => {
        const wrapper = renderTable({
            ...TABLE_PROPS,
            columns: [
                { key: "name", label: "Name" },
                { key: "ghost", label: "Ghost" },
            ],
            rows: [{ _key: "1", name: "Ada Lovelace" }],
        });

        const cells = wrapper.findAll('[data-slot="table-cell"]');
        expect(cells).toHaveLength(2);
        expect(cells[0]!.text()).toBe("Ada Lovelace");
        expect(cells[1]!.text()).toBe("");
    });

    it("renders the empty state when there are no rows", () => {
        const wrapper = renderTable({
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            pagination: { page: 1, perPage: 10, total: 0, lastPage: 1, perPageOptions: [10, 25, 50] },
            emptyStateHeading: "No members yet",
            emptyStateDescription: "Members you add will appear here.",
        });

        expect(wrapper.text()).toContain("No members yet");
        expect(wrapper.text()).toContain("Members you add will appear here.");
        expect(wrapper.find('[data-slot="table-cell"]').exists()).toBe(true);
    });
});
