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
    filters: [{ ...ROLE_FILTER, value: { value: "admin" }, indicators: [{ label: "Role: Admin" }] }],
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
    it("renders the server's chip label as it arrives", () => {
        const wrapper = renderTable(ACTIVE_TABLE);
        const chips = wrapper.findAll('[data-slot="table-filter-chip"]');

        expect(chips).toHaveLength(1);
        expect(chips[0]!.text()).toBe("Role: Admin");
    });

    it("hides the chip row when no filter carries a chip, even an applied one", () => {
        expect(renderTable({ ...ACTIVE_TABLE, filters: [ROLE_FILTER] }).find('[data-slot="table-active-filters"]').exists()).toBe(false);
        // ADR-0097 D2: the row derives nothing, so an applied filter the server
        // gave no chip draws none.
        expect(renderTable({ ...ACTIVE_TABLE, filters: [{ ...ROLE_FILTER, value: { value: "admin" } }] }).find('[data-slot="table-active-filters"]').exists()).toBe(false);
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
                { name: "role", label: "Role", options: [{ value: "admin", label: "Admin" }], value: { value: "admin" }, indicators: [{ label: "Role: Admin" }] },
                { name: "status", label: "Status", options: [{ value: "active", label: "Active" }], value: { value: "active" }, indicators: [{ label: "Status: Active" }] },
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

// ADR-0097 D2: the server writes every chip, and the row acts on what the
// chip says: which field its removal clears, whether it can be removed at all,
// and its colour. Each removal is asserted as the URL the client writes.
describe("server-authored chips (ADR-0097)", () => {
    const SCHEMA_FILTER = {
        name: "registered",
        label: "Registered",
        type: "base",
        schema: [{ type: "date-picker", props: { name: "from" } }, { type: "date-picker", props: { name: "until" } }],
        value: { from: "2026-01-01", until: "2026-02-01" },
        indicators: [
            { label: "From 2026-01-01", removeField: "from" },
            { label: "Until 2026-02-01", removeField: "until" },
        ],
    };

    it("drops only the field a chip names, and keeps its sibling applied", async () => {
        const wrapper = renderTable({ ...ACTIVE_TABLE, filters: [SCHEMA_FILTER] });

        expect(wrapper.findAll('[data-slot="table-filter-chip"]').map((chip) => chip.text())).toEqual(["From 2026-01-01", "Until 2026-02-01"]);

        await wrapper.findAll('[data-slot="table-filter-chip-remove"]')[0]!.trigger("click");

        expect(lastVisitUrl()).toContain("filter[registered][until]=2026-02-01");
        expect(lastVisitUrl()).not.toContain("filter[registered][from]");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it("splices the one top-level rule a query builder's chip names", async () => {
        const wrapper = renderTable({
            ...ACTIVE_TABLE,
            filters: [{
                name: "queryBuilder",
                label: "Query builder",
                type: "query-builder",
                schema: [{ type: "rule-builder", props: { name: "rules", constraints: [] } }],
                value: { rules: [
                    { type: "name", operator: "contains", settings: { text: "api" } },
                    { type: "status", operator: "is", settings: { value: "planned" } },
                ] },
                indicators: [{ label: "Name contains api", removeField: "0" }, { label: "Status is Planned", removeField: "1" }],
            }],
        });

        expect(wrapper.findAll('[data-slot="table-filter-chip"]').map((chip) => chip.attributes("data-filter-chip"))).toEqual(["queryBuilder:0", "queryBuilder:1"]);

        await wrapper.findAll('[data-slot="table-filter-chip-remove"]')[0]!.trigger("click");

        // The remaining rule moves up to index 0; the removed one is gone.
        expect(lastVisitUrl()).toContain("filter[queryBuilder][rules][0][type]=status");
        expect(lastVisitUrl()).not.toContain("=name");
    });

    it("draws no remove control on a chip that cannot be removed, and clear-all leaves its filter", async () => {
        window.history.replaceState({}, "", "/members?filter%5Brole%5D%5Bvalue%5D=admin&filter%5Bstatus%5D%5Bvalue%5D=active");
        const wrapper = renderTable({
            ...ACTIVE_TABLE,
            filters: [
                { ...ROLE_FILTER, value: { value: "admin" }, indicators: [{ label: "Role: Admin", removable: false }] },
                { name: "status", label: "Status", options: [{ value: "active", label: "Active" }], value: { value: "active" }, indicators: [{ label: "Status: Active" }] },
            ],
        });

        // One remove control, on the removable chip only.
        expect(wrapper.findAll('[data-slot="table-filter-chip-remove"]')).toHaveLength(1);

        await wrapper.find('[data-slot="table-clear-filters"]').trigger("click");

        expect(lastVisitUrl()).toContain("filter[role][value]=admin");
        expect(lastVisitUrl()).not.toContain("filter[status]");
    });

    it("hides clear-all when no chip can be removed", () => {
        const locked = renderTable({ ...ACTIVE_TABLE, filters: [{ ...ROLE_FILTER, value: { value: "admin" }, indicators: [{ label: "Role: Admin", removable: false }] }] });

        expect(locked.find('[data-slot="table-clear-filters"]').exists()).toBe(false);
        // POSITIVE CONTROL: a removable chip brings it back.
        expect(renderTable(ACTIVE_TABLE).find('[data-slot="table-clear-filters"]').exists()).toBe(true);
    });

    it("paints a chip in the colour the server named, and neutral otherwise", () => {
        const wrapper = renderTable({
            ...ACTIVE_TABLE,
            filters: [
                { ...ROLE_FILTER, value: { value: "admin" }, indicators: [{ label: "Role: Admin", color: "success" }] },
                { name: "status", label: "Status", options: [], value: { value: "active" }, indicators: [{ label: "Status: Active" }] },
            ],
        });
        const [coloured, neutral] = wrapper.findAll('[data-slot="table-filter-chip"]');

        expect(coloured!.classes()).toContain("bg-success");
        expect(neutral!.classes()).not.toContain("bg-success");
        expect(neutral!.attributes("data-variant")).toBe("secondary");
    });
});

// ADR-0097 D2 round 2: the badge counts the v5 way, each filter's own count.
describe("the trigger's badge (ADR-0097)", () => {
    function badge(filters: unknown[]): string | null {
        const count = renderTable({ ...ACTIVE_TABLE, filters }).find('[data-slot="table-filters-count"]');

        return count.exists() ? count.text() : null;
    }

    it("counts a chipless schema filter as nothing, and one per chip otherwise", () => {
        expect(badge([{ name: "registered", label: "Registered", type: "base", schema: [], value: { from: "2026-01-01" } }])).toBeNull();
        expect(badge([{ name: "registered", label: "Registered", type: "base", schema: [], value: { from: "2026-01-01", until: "2026-02-01" }, indicators: [{ label: "From" }, { label: "Until" }] }])).toBe("2");
    });

    it("counts a select once whether or not the server could name it", () => {
        expect(badge([{ ...ROLE_FILTER, value: { value: "unlisted" } }])).toBe("1");
    });

    // v5's TernaryFilter extends SelectFilter, so it counts once when filled
    // however many chips an author's indicateUsing() wrote (review, 2026-09-23).
    it("counts a ternary once, even with two chips", () => {
        expect(badge([{ name: "verified", label: "Verified", type: "ternary", value: { value: "1" }, indicators: [{ label: "Verified" }, { label: "Recently" }] }])).toBe("1");
    });

    it("counts a query builder once per leaf rule", () => {
        expect(badge([{
            name: "queryBuilder",
            label: "Query builder",
            type: "query-builder",
            value: { rules: [
                { type: "name", operator: "contains", settings: { text: "api" } },
                { type: "or", groups: [{ rules: [{ type: "a", operator: "x" }] }, { rules: [{ type: "b", operator: "y" }, { type: "c", operator: "z" }] }] },
            ] },
            indicators: [{ label: "one", removeField: "0" }, { label: "two", removeField: "1" }],
        }])).toBe("4");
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
