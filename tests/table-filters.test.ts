import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), httpGet: vi.fn((_url: string): Promise<unknown> => Promise.resolve([])) }));

vi.mock("@inertiajs/vue3", () => ({
    router: { get: hoisted.get },
    http: {
        getClient: () => ({
            request: ({ url }: { url: string }) =>
                hoisted.httpGet(url).then((data: unknown) => ({ status: 200, data: JSON.stringify(data), headers: {} })),
        }),
    },
    usePage: () => ({ props: {} }),
}));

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

describe("useOrielTableState filters", () => {
    it("navigates with the spatie bracket filter parameter and a page reset", () => {
        const state = useOrielTableState({ filters: [ROLE_FILTER] });

        state.setFilter("role", { value: "member" });

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[role][value]=member");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("removes the filter parameter when the value is cleared", () => {
        window.history.replaceState({}, "", "/members?filter%5Brole%5D%5Bvalue%5D=admin");
        const state = useOrielTableState({ filters: [ROLE_FILTER] });

        state.setFilter("role", {});

        expect(lastVisitUrl()).not.toContain("filter[role]");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("resetFilters clears the search and every filter and returns to page one", () => {
        window.history.replaceState({}, "", "/members?search=ada&filter%5Brole%5D%5Bvalue%5D=admin&page=3");
        const state = useOrielTableState({ search: { enabled: true, value: "ada" }, filters: [ROLE_FILTER] });

        state.resetFilters();

        expect(lastVisitUrl()).not.toContain("search=");
        expect(lastVisitUrl()).not.toContain("filter[role]");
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
        const wrapper = renderTable({ ...FILTERED_TABLE, filters: [{ ...ROLE_FILTER, value: { value: "admin" } }] });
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
            filters: [{ ...ROLE_FILTER, value: { value: "member" } }],
            pagination: { page: 1, perPage: 10, total: 0, lastPage: 1, pageOptions: [10, 25, 50] },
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
        window.history.replaceState({}, "", "/members?filter%5Brole%5D%5Bvalue%5D=admin");
        const state = useOrielTableState({
            filters: [{ ...ROLE_FILTER, hasDefault: true, value: { value: "admin" } }],
        });

        state.setFilter("role", {});

        expect(lastVisitUrl()).toContain("filter[role]=");
        expect(lastVisitUrl()).not.toContain("filter[role][value]=admin");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("applies a pending buffer in one navigation", () => {
        const state = useOrielTableState({
            filters: [ROLE_FILTER, { name: "verified", label: "Verified", type: "ternary" }],
        });

        state.applyFilters({ role: { values: ["admin", "member"] }, verified: {} });

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[role][values][]=admin");
        expect(lastVisitUrl()).toContain("filter[role][values][]=member");
        expect(lastVisitUrl()).not.toContain("filter[verified]");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("clears a defaulted filter to the explicit-clear form in resetFilters", () => {
        window.history.replaceState({}, "", "/members?search=ada&filter%5Brole%5D%5Bvalue%5D=admin");
        const state = useOrielTableState({
            search: { enabled: true, value: "ada" },
            filters: [{ ...ROLE_FILTER, hasDefault: true, value: { value: "admin" } }],
        });

        state.resetFilters();

        expect(lastVisitUrl()).toContain("filter[role]=");
        expect(lastVisitUrl()).not.toContain("filter[role][value]=admin");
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
        expect(lastVisitUrl()).toContain("filter[role][values][]=admin");
        expect(lastVisitUrl()).toContain("filter[role][values][]=member");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("navigates per change and hides Apply under liveFilters", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [MULTI_FILTER], liveFilters: true });
        await openFilters(wrapper);

        document.body.querySelector<HTMLElement>('[data-slot="table-filter-member"]')!.click();

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[role][values][]=admin");
        expect(document.body.querySelector('[data-slot="table-filters-apply"]')).toBeNull();
    });

    it("renders a checkbox row for a base filter and applies its activation token", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [BASE_FILTER] });
        await openFilters(wrapper);

        document.body.querySelector<HTMLElement>('[data-slot="table-filter-checkbox"]')!.click();
        expect(hoisted.get).not.toHaveBeenCalled();

        document.body.querySelector<HTMLElement>('[data-slot="table-filters-apply"]')!.click();

        expect(lastVisitUrl()).toContain("filter[recent][isActive]=1");
    });

    it("renders a switch for a toggle() base filter", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [{ ...BASE_FILTER, toggle: true }] });
        await openFilters(wrapper);

        expect(document.body.querySelector('[data-slot="table-filter-toggle"]')).not.toBeNull();
        expect(document.body.querySelector('[data-slot="table-filter-checkbox"]')).toBeNull();
    });

    it("renders the ternary as a labelled select carrying its three labels", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [{ ...TERNARY_FILTER, value: { value: "0" } }] });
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
            filters: [{ ...MULTI_FILTER, value: { values: ["admin", "member"] } }],
        });

        expect(wrapper.find('[data-slot="table-filters-count"]').text()).toBe("1");
    });
});

// ADR-0031 D7: the searchable filter's popover combobox (a filter input over
// the option list), client-side over the wire options or async through the
// filter's optionsUrl.
describe("OrielTable searchable filters (ADR-0031)", () => {
    afterEach(() => {
        vi.useRealTimers();
        document.body.innerHTML = "";
        // Without this the endpoint spy carries the previous test's calls, so a
        // request-count assertion reads a neighbour's fetch as its own.
        hoisted.httpGet.mockReset();
    });

    function mountTable(props: Record<string, unknown>) {
        return mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: { node: { type: "table", props } as OrielNode },
        });
    }

    async function openFilters(wrapper: ReturnType<typeof mountTable>) {
        await wrapper.find('[data-slot="table-filters-trigger"]').trigger("click");
    }

    function searchInput(): HTMLInputElement {
        return document.body.querySelector<HTMLInputElement>("[data-oriel-filter-search-input]")!;
    }

    async function typeSearch(term: string): Promise<void> {
        const input = searchInput();
        input.value = term;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await Promise.resolve();
    }

    it("filters a single searchable filter's options client-side and applies a pressed option", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [{ ...ROLE_FILTER, searchable: true }] });
        await openFilters(wrapper);

        expect(document.body.querySelector("[data-oriel-filter-searchable]")).not.toBeNull();
        expect(document.body.querySelectorAll("[data-oriel-filter-option]")).toHaveLength(2);

        await typeSearch("mem");
        expect(document.body.querySelectorAll("[data-oriel-filter-option]")).toHaveLength(1);
        expect(hoisted.httpGet).not.toHaveBeenCalled();

        document.body.querySelector<HTMLElement>('[data-oriel-filter-option="member"]')!.click();
        expect(hoisted.get).not.toHaveBeenCalled();

        document.body.querySelector<HTMLElement>('[data-slot="table-filters-apply"]')!.click();
        expect(lastVisitUrl()).toContain("filter[role][value]=member");
    });

    it("keeps the checkbox rows for a multiple searchable filter, narrowed by the query", async () => {
        const wrapper = mountTable({ ...FILTERED_TABLE, filters: [{ ...ROLE_FILTER, multiple: true, searchable: true }] });
        await openFilters(wrapper);

        await typeSearch("adm");
        const members = document.body.querySelectorAll<HTMLElement>('[data-slot="table-filter-member"]');
        expect(members).toHaveLength(1);

        members[0]!.click();
        document.body.querySelector<HTMLElement>('[data-slot="table-filters-apply"]')!.click();
        expect(lastVisitUrl()).toContain("filter[role][values][]=admin");
    });

    it("serves a typed query from the filter's optionsUrl with the debounce and no-results copy", async () => {
        vi.useFakeTimers();
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: "9", label: "Platform" }]));

        const wrapper = mountTable({
            ...FILTERED_TABLE,
            filters: [{ name: "team", label: "Team", searchable: true, optionsUrl: "/teams/options" }],
        });
        await openFilters(wrapper);

        // No static options and an empty query: the search prompt shows.
        expect(document.body.querySelector("[data-oriel-filter-search-prompt]")).not.toBeNull();

        await typeSearch("pla");
        expect(hoisted.httpGet).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1000);
        await vi.runAllTimersAsync();
        await Promise.resolve();

        expect(hoisted.httpGet).toHaveBeenCalledWith("/teams/options?search=pla");
        expect(document.body.querySelector('[data-oriel-filter-option="9"]')).not.toBeNull();
    });

    // ADR-0061 V5: the filter's lazy mode. Rule 9's territory — the rendered list
    // is identical whether the page shipped it or fetched it, so the REQUEST is
    // what tells a working lazy filter from a broken one.
    it("fetches a lazy filter's unsearched first page when the filters open, and only then", async () => {
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: "1", label: "Platform" }]));

        const wrapper = mountTable({
            ...FILTERED_TABLE,
            filters: [{ name: "team", label: "Team", searchable: true, optionsUrl: "/teams/options", options: [], lazyOptions: true }],
        });

        // Nothing on mount: the popover's content is not rendered while closed.
        expect(hoisted.httpGet).not.toHaveBeenCalled();

        await openFilters(wrapper);
        await Promise.resolve();
        await Promise.resolve();

        expect(hoisted.httpGet).toHaveBeenCalledTimes(1);
        expect(hoisted.httpGet).toHaveBeenCalledWith("/teams/options?search=");
        expect(document.body.querySelector('[data-oriel-filter-option="1"]')).not.toBeNull();
    });

    it("leaves an EAGER filter's request count at zero while still painting its options", async () => {
        // The positive control beside the zero: "fires no request" and "failed to
        // render" are the same reading without one.
        const wrapper = mountTable({
            ...FILTERED_TABLE,
            filters: [{ name: "team", label: "Team", searchable: true, optionsUrl: "/teams/options", options: [{ value: "1", label: "Platform" }] }],
        });

        await openFilters(wrapper);
        await Promise.resolve();

        expect(hoisted.httpGet).not.toHaveBeenCalled();
        expect(document.body.querySelector('[data-oriel-filter-option="1"]')).not.toBeNull();
    });

    // Rule 11: the property a reader actually described. The chip's TEXT is what
    // broke — it read the raw key — so the chip's text is what this asserts.
    it("labels a lazy filter's chip from selectedOptions, where its own options cannot", async () => {
        const wrapper = mountTable({
            ...FILTERED_TABLE,
            filters: [{
                name: "team",
                label: "Team",
                searchable: true,
                optionsUrl: "/teams/options",
                options: [],
                lazyOptions: true,
                selectedOptions: [{ value: "4", label: "Platform" }],
                value: { value: "4" },
            }],
        });

        expect(wrapper.find('[data-slot="table-active-filters"]').text()).toContain("Team: Platform");
        // The defect: without the server-resolved pair the chip names the key.
        expect(wrapper.find('[data-slot="table-active-filters"]').text()).not.toContain("Team: 4");
    });

    it("falls back to the raw value when neither source holds the applied pair", async () => {
        // The negative control: the fallback still exists, so the assertion above
        // is reading the new source rather than a coincidence.
        const wrapper = mountTable({
            ...FILTERED_TABLE,
            filters: [{
                name: "team",
                label: "Team",
                searchable: true,
                optionsUrl: "/teams/options",
                options: [],
                lazyOptions: true,
                value: { value: "4" },
            }],
        });

        expect(wrapper.find('[data-slot="table-active-filters"]').text()).toContain("Team: 4");
    });

    it("keeps the applied option in a lazy list whose fetched page omits it", async () => {
        hoisted.httpGet.mockImplementation(() => Promise.resolve([{ value: "1", label: "Design" }]));

        const wrapper = mountTable({
            ...FILTERED_TABLE,
            filters: [{
                name: "team",
                label: "Team",
                searchable: true,
                optionsUrl: "/teams/options",
                options: [],
                lazyOptions: true,
                selectedOptions: [{ value: "4", label: "Platform" }],
                value: { value: "4" },
            }],
        });

        await openFilters(wrapper);
        await Promise.resolve();
        await Promise.resolve();

        // The fetched page holds Design only; the applied Platform is still listed,
        // so a reader reopening the filters can see which one is chosen.
        expect(document.body.querySelector('[data-oriel-filter-option="1"]')).not.toBeNull();
        expect(document.body.querySelector('[data-oriel-filter-option="4"]')).not.toBeNull();
    });

    it("shows the loading copy while a lazy filter's opening request is in flight, not the search prompt", async () => {
        let settle: (pairs: unknown) => void = () => {};
        hoisted.httpGet.mockImplementation(() => new Promise((resolve) => { settle = resolve; }));

        const wrapper = mountTable({
            ...FILTERED_TABLE,
            filters: [{ name: "team", label: "Team", searchable: true, optionsUrl: "/teams/options", options: [], lazyOptions: true }],
        });

        await openFilters(wrapper);
        await Promise.resolve();

        // The defect this asserts against: an empty lazy list reads as "start
        // typing" while it is in fact waiting for its own first page.
        expect(document.body.querySelector("[data-oriel-filter-loading]")).not.toBeNull();
        expect(document.body.querySelector("[data-oriel-filter-search-prompt]")).toBeNull();

        settle([{ value: "1", label: "Platform" }]);
        await new Promise((resolve) => setTimeout(resolve, 0));
        await nextTick();

        expect(document.body.querySelector('[data-oriel-filter-option="1"]')).not.toBeNull();
        expect(document.body.querySelector("[data-oriel-filter-loading]")).toBeNull();
    });
});

/**
 * ADR-0094, family (a) at the renderer. The label needs no assertion of its own
 * here — it replaces its translation key in place, so the shipped
 * `translations` path already carries it — and what is new is the icon, which
 * has FOUR draw sites and would otherwise be half-ported.
 */
describe("the filters trigger chrome (ADR-0094)", () => {
    it("draws the wire's glyph on the trigger, and its own default without one", () => {
        const base = {
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            rows: [{ _key: "1", name: "Ada" }],
            filters: [{ name: "role", label: "Role", options: [{ value: "admin", label: "Admin" }] }],
            pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
            translations: { filters: "Narrow this down" },
        };

        const custom = mount(OrielNodeRenderer, {
            props: { node: { type: "table", props: { ...base, filtersTriggerIcon: "funnel" } } as OrielNode },
        });
        const fallback = mount(OrielNodeRenderer, {
            props: { node: { type: "table", props: base } as OrielNode },
        });

        // The two draw DIFFERENT glyphs, which is the whole claim; comparing the
        // rendered markup is what makes this independent of lucide's internals.
        const customSvg = custom.get('[data-slot="table-filters-trigger"]').find("svg").html();
        const fallbackSvg = fallback.get('[data-slot="table-filters-trigger"]').find("svg").html();

        expect(customSvg).not.toBe(fallbackSvg);

        // And the replaced label rides the translations block, not a new key.
        expect(custom.get('[data-slot="table-filters-trigger"]').attributes("aria-label")).toBe("Narrow this down");
    });
});
