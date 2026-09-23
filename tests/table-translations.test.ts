import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const BASE_TABLE = {
    id: "members",
    columns: [
        { key: "name", label: "Name", searchable: true },
        { key: "role", label: "Role" },
    ],
    rows: [{ _key: "1", name: "Ada", role: "admin" }],
    search: { enabled: true },
    filters: [{ name: "role", label: "Role", options: [{ value: "admin", label: "Admin" }], value: { value: "admin" }, indicators: [{ label: "Role: Admin" }] }],
    recordActions: [{ type: "action", props: { label: "View", url: "/members/{key}" } }],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
};

const DE_TRANSLATIONS = {
    perPage: "Zeilen pro Seite",
    search: "Suchen",
    filters: "Filter",
    filterAny: "Beliebig",
    filtersReset: "Filter zurücksetzen",
    clearFilters: "Alle entfernen",
    removeFilter: ":label entfernen",
    actions: "Aktionen",
};

function renderTable(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode } });
}

describe("OrielTable strings from the wire", () => {
    it("renders the chrome strings supplied on the translations bag", () => {
        const wrapper = renderTable({ ...BASE_TABLE, translations: DE_TRANSLATIONS });

        expect(wrapper.find('[data-slot="table-search"] input').attributes("placeholder")).toBe("Suchen");
        // The filter trigger is icon-only (ADR-0020): its label rides aria-label, not visible text.
        expect(wrapper.find('[data-slot="table-filters-trigger"]').attributes("aria-label")).toBe("Filter");
        expect(wrapper.find('[data-slot="table-clear-filters"]').text()).toBe("Alle entfernen");
        expect(wrapper.text()).toContain("Zeilen pro Seite");
    });

    it("interpolates the remove-filter template supplied on the wire", () => {
        const wrapper = renderTable({ ...BASE_TABLE, translations: DE_TRANSLATIONS });

        expect(wrapper.find('[data-slot="table-filter-chip-remove"]').attributes("aria-label")).toBe(
            "Role: Admin entfernen",
        );
    });

    it("falls back to the English literals when no translations bag is present", () => {
        const wrapper = renderTable(BASE_TABLE);

        expect(wrapper.find('[data-slot="table-search"] input').attributes("placeholder")).toBe("Search");
        expect(wrapper.find('[data-slot="table-filters-trigger"]').attributes("aria-label")).toBe("Filters");
        expect(wrapper.find('[data-slot="table-clear-filters"]').text()).toBe("Clear filters");
        expect(wrapper.text()).toContain("Rows per page");
    });

    it("renders the filtered-empty copy from the wire", () => {
        const wrapper = renderTable({
            ...BASE_TABLE,
            rows: undefined,
            pagination: { page: 1, perPage: 10, total: 0, lastPage: 1, pageOptions: [10, 25, 50] },
            translations: { ...DE_TRANSLATIONS, filteredEmptyHeading: "Keine Treffer", filteredEmptyReset: "Zurücksetzen" },
        });

        expect(wrapper.text()).toContain("Keine Treffer");
        expect(wrapper.find('[data-slot="table-reset-filters"]').text()).toBe("Zurücksetzen");
    });
});
