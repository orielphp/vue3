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
        pagination: { page, perPage: 10, total: 57, lastPage: 6, perPageOptions: [10, 25, 50] },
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
