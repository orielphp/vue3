import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "../src";
import { OrielNodeRenderer } from "../src";
import { useOrielTableState } from "../src/composables/orielTableState";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const ROLE_FILTER = {
    name: "role",
    label: "Role",
    options: [
        { value: "admin", label: "Admin" },
        { value: "member", label: "Member" },
    ],
};

const FILTERED_TABLE = {
    id: "members",
    columns: [
        { key: "name", label: "Name" },
        { key: "role", label: "Role" },
    ],
    rows: [{ _key: "1", name: "Ada", role: "admin" }],
    filters: [ROLE_FILTER],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, perPageOptions: [10, 25, 50] },
};

function renderTable(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode } });
}

function lastVisitUrl(): string {
    const calls = hoisted.get.mock.calls;

    return decodeURIComponent(calls[calls.length - 1]![0] as string);
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/members");
});

describe("useOrielTableState filters", () => {
    it("navigates with the spatie bracket filter parameter and a page reset", () => {
        const state = useOrielTableState({ filters: [ROLE_FILTER] });

        state.setFilter("role", "member");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[role]=member");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("removes the filter parameter when the value is cleared", () => {
        window.history.replaceState({}, "", "/members?filter%5Brole%5D=admin");
        const state = useOrielTableState({ filters: [ROLE_FILTER] });

        state.setFilter("role", null);

        expect(lastVisitUrl()).not.toContain("filter[role]=");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("resetFilters clears the search and every filter and returns to page one", () => {
        window.history.replaceState({}, "", "/members?search=ada&filter%5Brole%5D=admin&page=3");
        const state = useOrielTableState({ search: { enabled: true, value: "ada" }, filters: [ROLE_FILTER] });

        state.resetFilters();

        expect(lastVisitUrl()).not.toContain("search=");
        expect(lastVisitUrl()).not.toContain("filter[role]=");
        expect(lastVisitUrl()).toContain("page=1");
    });
});

describe("OrielTable filters", () => {
    it("renders a filters trigger only when filters are present", () => {
        expect(renderTable(FILTERED_TABLE).find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(
            renderTable({ ...FILTERED_TABLE, filters: undefined }).find('[data-slot="table-filters-trigger"]').exists(),
        ).toBe(false);
    });

    it("shows the active filter count when a filter has a value", () => {
        const wrapper = renderTable({ ...FILTERED_TABLE, filters: [{ ...ROLE_FILTER, value: "admin" }] });
        const count = wrapper.find('[data-slot="table-filters-count"]');

        expect(count.exists()).toBe(true);
        expect(count.text()).toBe("1");
    });

    it("shows no count badge when no filter is active", () => {
        expect(renderTable(FILTERED_TABLE).find('[data-slot="table-filters-count"]').exists()).toBe(false);
    });

    it("shows the no-results state when an active filter matches nothing", () => {
        const wrapper = renderTable({
            ...FILTERED_TABLE,
            rows: undefined,
            filters: [{ ...ROLE_FILTER, value: "member" }],
            pagination: { page: 1, perPage: 10, total: 0, lastPage: 1, perPageOptions: [10, 25, 50] },
            emptyStateHeading: "No members yet",
        });

        expect(wrapper.text()).toContain("No records match");
        expect(wrapper.text()).not.toContain("No members yet");
        expect(wrapper.find('[data-slot="table-reset-filters"]').exists()).toBe(true);
    });
});
