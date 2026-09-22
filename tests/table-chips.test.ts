import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { useOrielTableState } from "@/composables/orielTableState";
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

const ACTIVE_TABLE = {
    id: "members",
    columns: [
        { key: "name", label: "Name" },
        { key: "role", label: "Role" },
    ],
    rows: [{ _key: "1", name: "Ada", role: "admin" }],
    search: { enabled: true },
    filters: [{ ...ROLE_FILTER, value: { value: "admin" } }],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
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

describe("OrielTable active-filter chips", () => {
    it("renders one chip per active filter with the filter and option labels", () => {
        const wrapper = renderTable(ACTIVE_TABLE);
        const chips = wrapper.findAll('[data-slot="table-filter-chip"]');

        expect(chips).toHaveLength(1);
        expect(chips[0]!.text()).toContain("Role: Admin");
    });

    it("hides the chip row when no filter is active", () => {
        const wrapper = renderTable({ ...ACTIVE_TABLE, filters: [ROLE_FILTER] });

        expect(wrapper.find('[data-slot="table-active-filters"]').exists()).toBe(false);
    });

    it("does not render the search term as a chip", () => {
        const wrapper = renderTable({ ...ACTIVE_TABLE, search: { enabled: true, value: "ada" } });
        const chips = wrapper.findAll('[data-slot="table-filter-chip"]');

        expect(chips).toHaveLength(1);
        expect(wrapper.find('[data-slot="table-active-filters"]').text()).not.toContain("ada");
    });

    it("removes only that filter when a chip's remove control is clicked, resetting the page", async () => {
        window.history.replaceState({}, "", "/members?search=ada&filter%5Brole%5D=admin&page=3");
        const wrapper = renderTable(ACTIVE_TABLE);

        await wrapper.find('[data-slot="table-filter-chip-remove"]').trigger("click");

        expect(lastVisitUrl()).not.toContain("filter[role]=");
        expect(lastVisitUrl()).toContain("search=ada");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("clears every filter but keeps the search term when clear-all is clicked", async () => {
        window.history.replaceState({}, "", "/members?search=ada&filter%5Brole%5D=admin&page=2");
        const wrapper = renderTable(ACTIVE_TABLE);

        await wrapper.find('[data-slot="table-clear-filters"]').trigger("click");

        expect(lastVisitUrl()).not.toContain("filter[role]=");
        expect(lastVisitUrl()).toContain("search=ada");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("gives each chip remove control an accessible label", () => {
        const wrapper = renderTable(ACTIVE_TABLE);
        const remove = wrapper.find('[data-slot="table-filter-chip-remove"]');

        expect(remove.attributes("aria-label")).toBe("Remove Role: Admin filter");
    });

    it("removes only the clicked filter and leaves the other active", async () => {
        window.history.replaceState({}, "", "/members?filter%5Brole%5D=admin&filter%5Bstatus%5D=active");
        const wrapper = renderTable({
            ...ACTIVE_TABLE,
            filters: [
                { name: "role", label: "Role", options: [{ value: "admin", label: "Admin" }], value: { value: "admin" } },
                { name: "status", label: "Status", options: [{ value: "active", label: "Active" }], value: { value: "active" } },
            ],
        });
        const removes = wrapper.findAll('[data-slot="table-filter-chip-remove"]');

        expect(removes).toHaveLength(2);

        await removes[0]!.trigger("click"); // remove the role chip only

        expect(lastVisitUrl()).not.toContain("filter[role]=");
        expect(lastVisitUrl()).toContain("filter[status]=active");
        expect(lastVisitUrl()).toContain("page=1");
    });
});

describe("useOrielTableState clearFilters", () => {
    it("clears every filter and the page but leaves the search term", () => {
        window.history.replaceState({}, "", "/members?search=ada&filter%5Brole%5D=admin&page=4");
        const state = useOrielTableState({ search: { enabled: true, value: "ada" }, filters: [ROLE_FILTER] });

        state.clearFilters();

        expect(lastVisitUrl()).not.toContain("filter[role]=");
        expect(lastVisitUrl()).toContain("search=ada");
        expect(lastVisitUrl()).toContain("page=1");
    });
});

describe("OrielTable toolbar layout", () => {
    it("places the search on the left and the filters trigger in a right-aligned group", () => {
        const wrapper = renderTable(ACTIVE_TABLE);

        expect(wrapper.find('[data-slot="table-search"]').exists()).toBe(true);

        const actions = wrapper.find('[data-slot="table-toolbar-actions"]');
        expect(actions.exists()).toBe(true);
        expect(actions.classes()).toContain("ml-auto");
        expect(actions.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
    });
});

// ADR-0030 D4: per-value chips for multiple(), per-type chip labels.
describe("OrielTable filter chips breadth (ADR-0030)", () => {
    it("renders one chip per selected value of a multiple filter", () => {
        const wrapper = renderTable({
            ...ACTIVE_TABLE,
            filters: [{ ...ROLE_FILTER, multiple: true, value: { values: ["admin", "member"] } }],
        });
        const chips = wrapper.findAll('[data-slot="table-filter-chip"]');

        expect(chips.map((chip) => chip.text())).toEqual(["Role: Admin", "Role: Member"]);
    });

    it("narrows a multiple filter to the remaining values on chip removal", async () => {
        const wrapper = renderTable({
            ...ACTIVE_TABLE,
            filters: [{ ...ROLE_FILTER, multiple: true, value: { values: ["admin", "member"] } }],
        });

        await wrapper.findAll('[data-slot="table-filter-chip-remove"]')[0]!.trigger("click");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        // The narrowed values array keeps the untouched member (ADR-0051
        // D1/D4a): a real repeated-bracket entry, not the retired comma join,
        // and the removed member must not linger in the written array.
        expect(lastVisitUrl()).toContain("filter[role][values][]=member");
        expect(lastVisitUrl()).not.toContain("filter[role][values][]=admin");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("labels a ternary chip through its own verdict labels", () => {
        const wrapper = renderTable({
            ...ACTIVE_TABLE,
            filters: [
                { name: "verified", label: "Verified", type: "ternary", trueLabel: "Verified users", falseLabel: "Unverified", value: { value: "0" } },
            ],
        });

        expect(wrapper.find('[data-slot="table-filter-chip"]').text()).toBe("Verified: Unverified");
    });

    it("labels a base filter chip with the label alone", () => {
        const wrapper = renderTable({
            ...ACTIVE_TABLE,
            filters: [{ name: "recent", label: "Recent signups", type: "base", value: { isActive: "1" } }],
        });

        expect(wrapper.find('[data-slot="table-filter-chip"]').text()).toBe("Recent signups");
    });
});

/**
 * ADR-0094. The suppression is one v-if, so the assertion that earns its place
 * is the PAIR: the row is there without the flag and gone with it, and the
 * trigger's own count is untouched either way — which is where Oriel's flag is
 * narrower than v5's and where a careless port would have zeroed the badge too.
 */
describe("hiddenFilterIndicators (ADR-0094)", () => {
    it("removes the chip row and leaves the trigger's count alone", () => {
        const shown = renderTable(ACTIVE_TABLE);
        const hidden = renderTable({ ...ACTIVE_TABLE, hiddenFilterIndicators: true });

        expect(shown.findAll('[data-slot="table-filter-chip"]')).toHaveLength(1);
        expect(hidden.findAll('[data-slot="table-filter-chip"]')).toHaveLength(0);

        expect(shown.get('[data-slot="table-filters-count"]').text()).toBe("1");
        expect(hidden.get('[data-slot="table-filters-count"]').text()).toBe("1");
    });
});
