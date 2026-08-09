import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const DEFAULT_TRANSLATIONS = {
    perPage: "Rows per page",
    paginationPrevious: "Previous page",
    paginationNext: "Next page",
    paginationMore: "More pages",
    paginationSummary: "Showing :first to :last of :total results",
};

function tableNode(props: Record<string, unknown>): OrielNode {
    return {
        type: "table",
        props: {
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            rows: [{ _key: "1", name: "Ada" }],
            translations: DEFAULT_TRANSLATIONS,
            ...props,
        },
    } as OrielNode;
}

function renderTable(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: tableNode(props) } });
}

function paginated(page: number, extra: Record<string, unknown> = {}) {
    return {
        pagination: { page, perPage: 10, total: 57, lastPage: 6, pageOptions: [10, 25, 50] },
        ...extra,
    };
}

describe("OrielTable pagination bar", () => {
    it("interpolates the record summary from the live window", () => {
        const wrapper = renderTable(paginated(2));

        expect(wrapper.find('[data-slot="table-pagination-summary"]').text()).toBe("Showing 11 to 20 of 57 results");
    });

    it("clamps the summary's last index to the total on the final page", () => {
        const wrapper = renderTable(paginated(6));

        expect(wrapper.find('[data-slot="table-pagination-summary"]').text()).toBe("Showing 51 to 57 of 57 results");
    });

    it("localizes the summary template supplied on the wire", () => {
        const wrapper = renderTable(
            paginated(1, { translations: { ...DEFAULT_TRANSLATIONS, paginationSummary: "Zeige :first bis :last von :total" } }),
        );

        expect(wrapper.find('[data-slot="table-pagination-summary"]').text()).toBe("Zeige 1 bis 10 von 57");
    });

    it("names the prev and next controls from the wire, with no visible text", () => {
        const wrapper = renderTable(
            paginated(2, { translations: { ...DEFAULT_TRANSLATIONS, paginationPrevious: "Zurück", paginationNext: "Weiter" } }),
        );

        const prev = wrapper.find('[data-slot="pagination-previous"]');
        const next = wrapper.find('[data-slot="pagination-next"]');

        // Icon-only (ADR-0020): an svg icon named by a translated aria-label that
        // overrides the vendored primitive's default English name, with no visible text.
        expect(prev.find("svg").exists()).toBe(true);
        expect(prev.attributes("aria-label")).toBe("Zurück");
        expect(prev.text()).toBe("");
        expect(next.find("svg").exists()).toBe(true);
        expect(next.attributes("aria-label")).toBe("Weiter");
    });

    it("disables previous on the first page and next on the last page", () => {
        const first = renderTable(paginated(1));
        expect((first.find('[data-slot="pagination-previous"]').element as HTMLButtonElement).disabled).toBe(true);
        expect((first.find('[data-slot="pagination-next"]').element as HTMLButtonElement).disabled).toBe(false);

        const last = renderTable(paginated(6));
        expect((last.find('[data-slot="pagination-previous"]').element as HTMLButtonElement).disabled).toBe(false);
        expect((last.find('[data-slot="pagination-next"]').element as HTMLButtonElement).disabled).toBe(true);
    });

    it("renders numbered page links", () => {
        const wrapper = renderTable(paginated(1));

        const pager = wrapper.find("nav");
        expect(pager.text()).toContain("1");
        expect(pager.text()).toContain("2");
    });

    it("shows the summary but no selection banner on a table without bulk actions", () => {
        const wrapper = renderTable(paginated(1));

        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-selection"]').exists()).toBe(false);
    });
});

// ADR-0055 D2: the `'all'` page size on the bar. The wire carries the reader's
// chosen OPTION rather than a resolved row count, so these assert what the
// control shows as well as what the pager draws.
describe("the all page size", () => {
    const ALL_TRANSLATIONS = { ...DEFAULT_TRANSLATIONS, perPageAll: "All" };

    function allNode(total: number) {
        return renderTable({
            translations: ALL_TRANSLATIONS,
            pagination: { page: 1, perPage: "all", total, lastPage: 1, pageOptions: [10, 25, "all"] },
        });
    }

    it("reads the whole set as the window rather than a slice", () => {
        // A numeric branch would compute `last` from a perPage of NaN here, so
        // the summary is the assertion that "all" reached the range logic.
        expect(allNode(57).get('[data-slot="table-pagination-summary"]').text()).toBe(
            "Showing 1 to 57 of 57 results",
        );
    });

    it("keeps the per-page control so a reader can get back out", () => {
        // The positive control for the collapse below: the pager disappearing is
        // only correct if the way back is still on screen.
        expect(allNode(57).find('[data-slot="table-per-page"]').exists()).toBe(true);
    });

    it("draws no pager at all when there is only the one page", () => {
        const wrapper = allNode(57);

        // CHANGED SIDES 2026-08-09 (ADR-0055 D2, executed). This pin used to
        // assert ONE item, the page the reader is already on. That was the drift
        // rather than the contract: D2 recorded that at one page "the numbered
        // pager and the previous/next controls have nothing to draw and
        // disappear", and v5 gates the whole <ol> behind `$paginator->hasPages()`
        // (v5.7.6 packages/support/resources/views/components/pagination/index.blade.php:118).
        // A lone "1" beside a previous and a next that cannot go anywhere is
        // three controls that do nothing. The test is kept and renamed for what
        // it now guarantees rather than deleted, because it is what exposed the
        // gap.
        expect(wrapper.findAll('[data-slot="pagination-item"]')).toHaveLength(0);
        expect(wrapper.find('[data-slot="pagination-previous"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="pagination-next"]').exists()).toBe(false);
    });

    it("still draws a numbered pager when a numeric size leaves more than one page", () => {
        // The suppression assertion above needs its own positive control: the
        // pager must be something this fixture CAN draw.
        const wrapper = renderTable({
            translations: ALL_TRANSLATIONS,
            pagination: { page: 1, perPage: 10, total: 57, lastPage: 6, pageOptions: [10, 25, "all"] },
        });

        expect(wrapper.findAll('[data-slot="pagination-item"]').length).toBeGreaterThan(0);
    });

    it("draws no bar at all on an empty table, as every page size does", () => {
        // The bar mounts only when there are rows to page, so "all" over zero
        // rows is the empty state and not a zero-width window. The hazard the
        // zero total really carries (a page size of zero, which the paginator
        // divides by) is pinned server side, where the division happens.
        expect(allNode(0).find('[data-slot="table-pagination-summary"]').exists()).toBe(false);
    });
});
