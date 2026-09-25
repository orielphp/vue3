import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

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

    // A records() array keeps its pager, and its summary counts the one page it draws: the static
    // source sends the default page size with every row it holds, so a range read off perPage
    // alone would claim "1 to 10" above twelve rows.
    it("counts every row of a single page, even past the page size", () => {
        const wrapper = renderTable({
            pagination: { page: 1, perPage: 10, total: 12, lastPage: 1, pageOptions: [5, 10, 25, 50] },
        });

        expect(wrapper.find('[data-slot="table-pagination-summary"]').text()).toBe("Showing 1 to 12 of 12 results");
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

        // Icon-only: an svg named by a translated aria-label that overrides the vendored
        // primitive's English name, with no visible text.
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

// The `'all'` page size. The wire carries the reader's chosen option rather than a resolved row
// count, so these assert what the control shows as well as what the pager draws.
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

        // At one page the numbered pager and previous/next have nothing to draw and disappear, as
        // v5 gates the whole <ol> behind `$paginator->hasPages()`: a lone "1" between a previous
        // and a next that go nowhere is three controls that do nothing.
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
        // The bar mounts only when there are rows to page, so "all" over zero rows is the empty
        // state. The real zero-total hazard (a page size of zero, which the paginator divides by)
        // is pinned server side, where the division happens.
        expect(allNode(0).find('[data-slot="table-pagination-summary"]').exists()).toBe(false);
    });
});

// ---- extremePaginationLinks() ----
//
// Pager chrome, so presence and placement are under test, plus the page each control asks for: a
// first/last control that jumps to the wrong page passes any existence assertion, and the page it
// asks for is all that distinguishes it from previous/next.
describe("extremePaginationLinks (ADR-0071)", () => {
    function extreme(page: number) {
        return {
            pagination: { page, perPage: 10, total: 57, lastPage: 6, pageOptions: [10, 25, 50], extremeLinks: true },
            translations: { ...DEFAULT_TRANSLATIONS, paginationFirst: "First page", paginationLast: "Last page" },
        };
    }

    it("draws neither control by default, which is v5's default too", () => {
        const wrapper = renderTable(paginated(3));

        expect(wrapper.find('[data-slot="pagination-first"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="pagination-last"]').exists()).toBe(false);
        // The control: the pager itself is there, so the absence above is the
        // flag rather than a missing bar.
        expect(wrapper.find('[data-slot="pagination-previous"]').exists()).toBe(true);
    });

    it("draws both controls, outside the previous/next pair, when the flag is on", () => {
        const wrapper = renderTable(extreme(3));

        const slots = wrapper
            .findAll("[data-slot]")
            .map((el) => el.attributes("data-slot"))
            .filter((slot) => slot !== undefined && slot.startsWith("pagination-"));

        expect(slots.indexOf("pagination-first")).toBeLessThan(slots.indexOf("pagination-previous"));
        expect(slots.indexOf("pagination-last")).toBeGreaterThan(slots.indexOf("pagination-next"));
    });

    it("names each control, since both are icon-only", () => {
        const wrapper = renderTable(extreme(3));

        expect(wrapper.get('[data-slot="pagination-first"]').attributes("aria-label")).toBe("First page");
        expect(wrapper.get('[data-slot="pagination-last"]').attributes("aria-label")).toBe("Last page");
    });

    // The page is the server's, so a click changes nothing on screen until a response lands. What
    // distinguishes a jump-to-first from a previous is the page it asks for, so that is read.
    it("asks for page one and for the last page, which is what makes them extreme", async () => {
        hoisted.get.mockClear();
        const wrapper = renderTable(extreme(3));

        await wrapper.get('[data-slot="pagination-first"]').trigger("click");
        expect(String(hoisted.get.mock.calls.at(-1)?.[0])).toContain("page=1");

        await wrapper.get('[data-slot="pagination-last"]').trigger("click");
        expect(String(hoisted.get.mock.calls.at(-1)?.[0])).toContain("page=6");

        // The control: previous from page 3 asks for 2, so "page=1" above is
        // the jump rather than a pager that always sends the first page.
        await wrapper.get('[data-slot="pagination-previous"]').trigger("click");
        expect(String(hoisted.get.mock.calls.at(-1)?.[0])).toContain("page=2");
    });

    it("draws neither on a single-page table, inside the same gate the numbered pager is behind", () => {
        const wrapper = renderTable({
            pagination: { page: 1, perPage: 10, total: 3, lastPage: 1, pageOptions: [10, 25, 50], extremeLinks: true },
            translations: { ...DEFAULT_TRANSLATIONS, paginationFirst: "First page", paginationLast: "Last page" },
        });

        expect(wrapper.find('[data-slot="pagination-first"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="pagination-last"]').exists()).toBe(false);
        // ...and the per-page control survives, because it sits outside that
        // gate and is the only way back out of a page size a reader chose.
        expect(wrapper.find('[data-slot="table-per-page"]').exists()).toBe(true);
    });
});

// v5 draws Simple and Cursor identically: Previous and Next, each only where there is a page that
// way, and no summary or numbered items. The request each control makes is the property, since the
// server answers a page the same whichever control asked.
describe("OrielTable simple and cursor pagination", () => {
    it("draws a simple table's Previous and Next only, with no summary and no numbered items", () => {
        const wrapper = renderTable({ pagination: { page: 2, perPage: 10, pageOptions: [10, 25], hasMorePages: true } });

        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="pagination-item"]').exists()).toBe(false);
        expect(wrapper.get('[data-slot="table-pagination-previous"]').text()).toBe("Previous page");
        expect(wrapper.get('[data-slot="table-pagination-next"]').text()).toBe("Next page");
        expect(wrapper.find('[data-slot="table-per-page"]').exists()).toBe(true);
    });

    it("removes the control there is no page for, at each end", () => {
        const first = renderTable({ pagination: { page: 1, perPage: 10, pageOptions: [10], hasMorePages: true } });
        const last = renderTable({ pagination: { page: 4, perPage: 10, pageOptions: [10] } });

        expect(first.find('[data-slot="table-pagination-previous"]').exists()).toBe(false);
        expect(first.find('[data-slot="table-pagination-next"]').exists()).toBe(true);
        expect(last.find('[data-slot="table-pagination-previous"]').exists()).toBe(true);
        expect(last.find('[data-slot="table-pagination-next"]').exists()).toBe(false);
    });

    it("asks a simple table for the page either side of the one it is on", async () => {
        hoisted.get.mockClear();
        const wrapper = renderTable({ pagination: { page: 3, perPage: 10, pageOptions: [10], hasMorePages: true } });

        await wrapper.get('[data-slot="table-pagination-next"]').trigger("click");
        expect(String(hoisted.get.mock.calls.at(-1)?.[0])).toContain("page=4");

        await wrapper.get('[data-slot="table-pagination-previous"]').trigger("click");
        expect(String(hoisted.get.mock.calls.at(-1)?.[0])).toContain("page=2");
    });

    it("asks a cursor table for the token itself, on the same page key", async () => {
        hoisted.get.mockClear();
        const wrapper = renderTable({
            pagination: { perPage: 10, pageOptions: [10], previousCursor: "eyJwcmV2Ijox", nextCursor: "eyJuZXh0Ijox" },
        });

        await wrapper.get('[data-slot="table-pagination-next"]').trigger("click");
        expect(String(hoisted.get.mock.calls.at(-1)?.[0])).toContain("page=eyJuZXh0Ijox");

        await wrapper.get('[data-slot="table-pagination-previous"]').trigger("click");
        expect(String(hoisted.get.mock.calls.at(-1)?.[0])).toContain("page=eyJwcmV2Ijox");
    });

    it("keeps a selectable table's matching total off the pager, which still draws Previous and Next", () => {
        const wrapper = renderTable({ pagination: { page: 1, perPage: 10, total: 57, pageOptions: [10], hasMorePages: true } });

        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-pagination-next"]').exists()).toBe(true);
    });

    it("draws no bar on an empty page, as v5 draws none on an empty set", () => {
        const wrapper = renderTable({ rows: [], pagination: { page: 1, perPage: 10, pageOptions: [10] } });

        expect(wrapper.find('[data-slot="table-per-page"]').exists()).toBe(false);
    });
});
