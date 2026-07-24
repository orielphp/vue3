import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { useOrielTableState } from "@/composables/orielTableState";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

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

// ADR-0030: the widened composable vocabulary (explicit-clear, batch apply).
describe("useOrielTableState filters breadth (ADR-0030)", () => {
    it("writes the explicit-clear form when clearing a defaulted filter", () => {
        window.history.replaceState({}, "", "/members?filter%5Brole%5D=admin");
        const state = useOrielTableState({
            filters: [{ ...ROLE_FILTER, hasDefault: true, value: "admin" }],
        });

        state.setFilter("role", null);

        expect(lastVisitUrl()).toContain("filter[role]=");
        expect(lastVisitUrl()).not.toContain("filter[role]=admin");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("applies a pending buffer in one navigation", () => {
        const state = useOrielTableState({
            filters: [ROLE_FILTER, { name: "verified", label: "Verified", type: "ternary" }],
        });

        state.applyFilters({ role: "admin,member", verified: null });

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[role]=admin,member");
        expect(lastVisitUrl()).not.toContain("filter[verified]");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("clears a defaulted filter to the explicit-clear form in resetFilters", () => {
        window.history.replaceState({}, "", "/members?search=ada&filter%5Brole%5D=admin");
        const state = useOrielTableState({
            search: { enabled: true, value: "ada" },
            filters: [{ ...ROLE_FILTER, hasDefault: true, value: "admin" }],
        });

        state.resetFilters();

        expect(lastVisitUrl()).toContain("filter[role]=");
        expect(lastVisitUrl()).not.toContain("filter[role]=admin");
        expect(lastVisitUrl()).not.toContain("search=");
    });
});

// ADR-0030 D5/D6: the deferred popover buffer and the per-type controls.
describe("OrielTable deferred filters (ADR-0030)", () => {
    afterEach(() => {
        document.body.innerHTML = "";
    });

    const MULTI_FILTER = { ...ROLE_FILTER, multiple: true };
    const BASE_FILTER = { name: "recent", label: "Recent signups", type: "base" };
    const TERNARY_FILTER = {
        name: "verified",
        label: "Verified",
        type: "ternary",
        trueLabel: "Yes",
        falseLabel: "No",
        placeholder: "Any",
    };

    function mountTable(props: Record<string, unknown>) {
        return mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: { node: { type: "table", props } as OrielNode },
        });
    }

    async function openFilters(wrapper: ReturnType<typeof mountTable>) {
        await wrapper.find('[data-slot="table-filters-trigger"]').trigger("click");
    }

    function popover(): HTMLElement | null {
        return document.body.querySelector<HTMLElement>('[data-slot="table-filters"]');
    }

    it("buffers checkbox-group changes and applies them in one navigation", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [MULTI_FILTER] });
        await openFilters(wrapper);

        const members = document.body.querySelectorAll<HTMLElement>('[data-slot="table-filter-member"]');
        expect(members).toHaveLength(2);

        members[0]!.click();
        members[1]!.click();
        expect(hoisted.get).not.toHaveBeenCalled();

        document.body.querySelector<HTMLElement>('[data-slot="table-filters-apply"]')!.click();

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[role]=admin,member");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("navigates per change and hides Apply under liveFilters", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [MULTI_FILTER], liveFilters: true });
        await openFilters(wrapper);

        document.body.querySelector<HTMLElement>('[data-slot="table-filter-member"]')!.click();

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[role]=admin");
        expect(document.body.querySelector('[data-slot="table-filters-apply"]')).toBeNull();
    });

    it("renders a checkbox row for a base filter and applies its activation token", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [BASE_FILTER] });
        await openFilters(wrapper);

        document.body.querySelector<HTMLElement>('[data-slot="table-filter-checkbox"]')!.click();
        expect(hoisted.get).not.toHaveBeenCalled();

        document.body.querySelector<HTMLElement>('[data-slot="table-filters-apply"]')!.click();

        expect(lastVisitUrl()).toContain("filter[recent]=1");
    });

    it("renders a switch for a toggle() base filter", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [{ ...BASE_FILTER, toggle: true }] });
        await openFilters(wrapper);

        expect(document.body.querySelector('[data-slot="table-filter-toggle"]')).not.toBeNull();
        expect(document.body.querySelector('[data-slot="table-filter-checkbox"]')).toBeNull();
    });

    it("renders the ternary as a labelled select carrying its three labels", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [{ ...TERNARY_FILTER, value: "0" }] });
        await openFilters(wrapper);

        const control = popover()!.querySelector('[data-slot="table-filter-verified"]');
        expect(control).not.toBeNull();
        // The applied false verdict resolves to the falseLabel in the trigger.
        expect(control!.textContent).toContain("No");
    });

    it("skips an unknown filter type with a dev warning", async () => {
        const wrapper = mountTable({
            ...FILTERED_TABLE,
            filters: [{ name: "mystery", label: "Mystery", type: "range" }, ROLE_FILTER],
        });

        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain('unknown filter type "range"');
        spies.warn.mockClear();

        await openFilters(wrapper);
        expect(popover()!.querySelector('[data-slot="table-filter-mystery"]')).toBeNull();
        expect(popover()!.querySelector('[data-slot="table-filter-role"]')).not.toBeNull();
    });

    it("counts a multi-value filter once in the trigger badge", () => {
        const wrapper = mountTable({
            ...FILTERED_TABLE,
            filters: [{ ...MULTI_FILTER, value: ["admin", "member"] }],
        });

        expect(wrapper.find('[data-slot="table-filters-count"]').text()).toBe("1");
    });
});
