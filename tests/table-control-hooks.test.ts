import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn(), visit: vi.fn() }, usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

const SLOTS = [
    "header-before",
    "header-after",
    "toolbar-before",
    "toolbar-after",
    "search-before",
    "search-after",
    "reorder-before",
    "reorder-after",
    "grouping-before",
    "grouping-after",
    "column-manager-before",
    "column-manager-after",
    "selection-actions-before",
    "selection-actions-after",
] as const;

function hooked(props: Record<string, unknown> = {}, names: readonly string[] = SLOTS): OrielNode {
    return {
        type: "table",
        props: {
            id: "posts",
            columns: [{ key: "title", label: "Title" }],
            rows: [{ _key: "1", title: "One" }],
            heading: "Posts",
            search: { enabled: true, term: "" },
            reorder: { url: "/posts/reorder", method: "patch" },
            groupOptions: [{ value: "title", label: "Title" }],
            toolbarActions: [{ type: "bulk-action", props: { label: "Archive", action: "/archive" } }],
            pagination: { page: 1, perPage: 5, total: 1, lastPage: 1 },
            ...props,
        },
        slots: Object.fromEntries(names.map((name) => [name, [{ type: "text", props: { content: name } }]])),
    } as OrielNode;
}

const mountTable = (node: OrielNode) => mount(OrielNodeRenderer, { attachTo: document.body, props: { node } });
const region = (wrapper: ReturnType<typeof mountTable>, name: string) => wrapper.find(`[data-region="${name}"]`);
const follows = (later: Element, earlier: Element) => (earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe("the table control hook slots", () => {
    it("draws each slot beside its control, before or after it", async () => {
        const wrapper = mountTable(hooked());

        await wrapper.get('[data-slot="table-select-row"]').trigger("click");

        const at = (selector: string) => wrapper.get(selector).element;
        const pairs: [string, string][] = [
            ["header", '[data-slot="table-header-region"]'],
            ["toolbar", '[data-slot="table-toolbar"]'],
            ["search", '[data-slot="table-search"]'],
            ["reorder", '[data-slot="table-reorder-toggle"]'],
            ["grouping", '[data-slot="table-group-control"]'],
        ];

        for (const [name, control] of pairs) {
            expect(follows(at(control), at(`[data-region="${name}-before"]`)), `${name}-before`).toBe(true);
            expect(follows(at(`[data-region="${name}-after"]`), at(control)), `${name}-after`).toBe(true);
        }

        expect(region(wrapper, "toolbar-before").element.closest('[data-slot="table-toolbar"]')).toBeNull();
        expect(region(wrapper, "search-before").element.closest('[data-slot="table-toolbar-actions"]')).not.toBeNull();
        expect(wrapper.text()).not.toContain("column-manager-before");
        expect(follows(at('[data-region="selection-actions-after"]'), at('[data-slot="table-clear-selection"]'))).toBe(true);
        expect(follows(at('[data-slot="table-select-all-matching"], [data-slot="table-clear-selection"]'), at('[data-region="selection-actions-before"]'))).toBe(true);
    });

    it("draws the selection slots only with the selection banner", async () => {
        const wrapper = mountTable(hooked());

        expect(region(wrapper, "selection-actions-before").exists()).toBe(false);
        expect(region(wrapper, "selection-actions-after").exists()).toBe(false);

        await wrapper.get('[data-slot="table-select-row"]').trigger("click");

        expect(region(wrapper, "selection-actions-before").exists()).toBe(true);
    });

    it("draws the search slots with the search box, a filters trigger or the column manager, as v5 does", () => {
        const bare = mountTable(hooked({ search: undefined, reorder: undefined, toolbarActions: [], groupOptions: undefined }));
        const filtered = mountTable(hooked({ search: undefined, filters: [{ name: "recent", label: "Recent", type: "base" }] }));

        expect(region(bare, "search-before").exists()).toBe(false);
        expect(region(bare, "column-manager-before").exists()).toBe(false);
        expect(region(filtered, "search-before").exists()).toBe(true);
        expect(region(filtered, "column-manager-before").exists()).toBe(true);
    });

    it("draws the reorder and grouping slots whenever the toolbar draws, even without the control", () => {
        const wrapper = mountTable(hooked({ search: undefined, reorder: undefined, groupOptions: undefined, toolbarActions: [] }, ["reorder-before", "grouping-after"]));

        expect(wrapper.find('[data-slot="table-reorder-toggle"]').exists()).toBe(false);
        expect(region(wrapper, "reorder-before").exists()).toBe(true);
        expect(region(wrapper, "grouping-after").exists()).toBe(true);
    });

    it("draws no region and no wrapper when no slot is filled", () => {
        const wrapper = mountTable(hooked({}, []));

        expect(wrapper.findAll('[data-slot="table-region"]')).toHaveLength(0);
    });
});
