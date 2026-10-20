import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import OrielTableFilters from "@/components/table/OrielTableFilters.vue";
import type { TableFilterState } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";
import { installConsoleGuard } from "./console-guard";

// A filter's cell in the filters form grid: v5's columnSpan(), sent only when it differs from the
// type's default (one cell, or the whole row for a query builder).
installConsoleGuard();

const tr: TableTr = (_key, fallback) => fallback;

function cellClasses(filters: TableFilterState[]): Record<string, string[]> {
    const wrapper = mount(OrielTableFilters, {
        props: { filters, pending: {}, setPending: vi.fn(), liveFilters: true, appliedFilterCount: 0, onApply: vi.fn(), onReset: vi.fn(), tr, columns: 3 },
    });

    return Object.fromEntries(filters.map((filter) => [filter.name, wrapper.get(`[data-slot="table-filter-${filter.name}"]`).classes()]));
}

describe("filter column span", () => {
    it("spans a filter the server sized, and leaves an unsized one in a single cell", () => {
        const classes = cellClasses([
            { name: "recent", label: "Recent", type: "base", columnSpan: 2 },
            { name: "wide", label: "Wide", type: "base", columnSpan: { default: "full" } },
            { name: "plain", label: "Plain", type: "base" },
        ]);

        expect(classes.recent).toContain("lg:col-span-2");
        expect(classes.wide).toContain("col-span-full");
        expect(classes.plain!.some((name) => name.includes("col-span"))).toBe(false);
    });

    it("gives a query builder the whole row unless the server sized it", () => {
        const classes = cellClasses([
            { name: "queryBuilder", label: "Query builder", type: "query-builder" },
            { name: "narrow", label: "Narrow", type: "query-builder", columnSpan: 1 },
        ]);

        expect(classes.queryBuilder).toContain("col-span-full");
        expect(classes.narrow!.some((name) => name.includes("col-span"))).toBe(false);
    });
});
