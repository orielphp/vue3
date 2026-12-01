import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrielTable from "@/components/OrielTable.vue";
import { resetUnknownContainerWarnings } from "@/lib/layoutColumns";
import { isInteractiveDescendant } from "@/lib/rowNavigation";
import { installConsoleGuard } from "./console-guard";

/**
 * Columns-layout mode as a second rendering mode at the table level, and the three features that
 * switch off with it.
 */

const ROWS = [
    { _key: "1", avatar: { value: "/a1.png", alt: "A" }, title: "Backup finished", body: "All volumes.", when: "2h" },
    { _key: "2", avatar: { value: "/a2.png", alt: "B" }, title: "Deploy failed", body: "Rolled back.", when: "1d" },
];

function layoutProps(overrides: Record<string, unknown> = {}) {
    return {
        id: "inbox",
        columnsLayout: true,
        columns: [
            {
                type: "split",
                from: "md",
                children: [
                    { key: "avatar", type: "image", grow: false },
                    { type: "stack", space: 1, children: [{ key: "title" }, { key: "body" }] },
                    { type: "stack", align: "end", space: 2, grow: false, children: [{ key: "when" }] },
                ],
            },
        ],
        rows: ROWS,
        pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] },
        ...overrides,
    };
}

beforeEach(() => resetUnknownContainerWarnings());

describe("the mode switch", () => {
    installConsoleGuard();

    it("renders a record list and no table element at all", () => {
        const wrapper = mount(OrielTable, { props: layoutProps() });

        // The load-bearing difference from "a headed table missing its thead":
        // v5 leaves the table element entirely, and so does this.
        expect(wrapper.find("table").exists()).toBe(false);
        expect(wrapper.find("thead").exists()).toBe(false);
        expect(wrapper.find("th").exists()).toBe(false);
        expect(wrapper.find("td").exists()).toBe(false);

        expect(wrapper.find('[role="list"]').exists()).toBe(true);
        expect(wrapper.findAll('[role="listitem"]').length).toBe(2);
    });

    it("still renders a headed table when the flag is absent", () => {
        const wrapper = mount(OrielTable, {
            props: { id: "plain", columns: [{ key: "title" }], rows: ROWS, pagination: layoutProps().pagination },
        });

        expect(wrapper.find("table").exists()).toBe(true);
        expect(wrapper.find("thead").exists()).toBe(true);
        expect(wrapper.find('[role="list"]').exists()).toBe(false);
    });

    it("keeps the chrome that lives outside the body", () => {
        const wrapper = mount(OrielTable, {
            props: layoutProps({
                search: { enabled: true },
                pagination: { page: 1, perPage: 1, total: 2, lastPage: 2, pageOptions: [1, 10] },
            }),
        });

        // Toolbar, search, and pagination all survive, exactly as they do in
        // v5, where they sit outside the branch the mode switches.
        expect(wrapper.find('[data-slot="table-search"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(true);
    });
});

describe("the layout row's text size", () => {
    installConsoleGuard();

    // v5's TextColumn defaults to TextSize::Small, so a layout row's cells read at text-sm, as a table's do.
    it("draws its cells at the table's text-sm, in a list and as cards", () => {
        for (const card of [false, true]) {
            const wrapper = mount(OrielTable, { props: layoutProps(card ? { contentGrid: { md: 2 } } : {}) });

            expect(wrapper.find('[data-slot="table-layout-row"]').classes()).toContain("text-sm");
            wrapper.unmount();
        }
    });
});

describe("the author's row class", () => {
    installConsoleGuard();

    it("rides the layout row the record renders as, and only that one", () => {
        const wrapper = mount(OrielTable, { props: layoutProps({ rows: [{ ...ROWS[0], _class: "bg-amber-50" }, ROWS[1]] }) });
        const rows = wrapper.findAll('[data-slot="table-layout-row"]');

        expect(rows[0]!.classes()).toContain("bg-amber-50");
        expect(rows[1]!.classes()).not.toContain("bg-amber-50");
    });
});

describe("the column manager, suppressed", () => {
    installConsoleGuard();

    // Asserted rather than omitted: "the chrome happens not to render" and "the chrome cannot
    // render" are different guarantees. The server refuses toggleable() in this mode, so this
    // covers a hand-written envelope that carries one.
    const withToggleable = layoutProps({
        columns: [
            {
                type: "split",
                children: [{ key: "title" }, { key: "when", toggleable: true }],
            },
        ],
        reorderableColumns: true,
        translations: { columnManager: "Columns", toggleColumn: "Toggle :label" },
    });

    it("renders no manager trigger even when a column claims to be toggleable", () => {
        const wrapper = mount(OrielTable, { props: withToggleable });

        expect(wrapper.find('[data-slot="table-column-manager-trigger"]').exists()).toBe(false);
        expect(wrapper.text()).not.toContain("Columns");
    });

    it("renders no reorder grip even when the table claims to be reorderable", () => {
        const wrapper = mount(OrielTable, { props: withToggleable });

        expect(wrapper.find("[data-oriel-reorder-handle]").exists()).toBe(false);
        expect(wrapper.find("[data-oriel-reorderable]").exists()).toBe(false);
    });

    it("renders the manager in the headed mode from the same column definition", () => {
        // The control: same toggleable column, no layout flag, manager appears.
        // Without this the suppression assertions could pass for the wrong
        // reason (a broken manager rather than a suppressed one).
        const wrapper = mount(OrielTable, {
            props: { ...withToggleable, columnsLayout: undefined, columns: [{ key: "title" }, { key: "when", toggleable: true }] },
        });

        expect(wrapper.find('[data-slot="table-column-manager-trigger"]').exists()).toBe(true);
    });
});

describe("the sort control", () => {
    installConsoleGuard();

    it("renders the select pair when a column in the tree is sortable", () => {
        const wrapper = mount(OrielTable, {
            props: layoutProps({
                columns: [{ type: "split", children: [{ key: "title" }, { key: "when", label: "Received", sortable: true }] }],
                translations: { sortBy: "Sort by" },
            }),
        });

        expect(wrapper.find('[data-slot="table-sort-control"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-sort-column"]').exists()).toBe(true);
    });

    it("offers no sort control when nothing in the tree is sortable", () => {
        const wrapper = mount(OrielTable, { props: layoutProps() });

        expect(wrapper.find('[data-slot="table-sort-control"]').exists()).toBe(false);
    });

    it("hides the direction select until a column is chosen", () => {
        const unsorted = mount(OrielTable, {
            props: layoutProps({
                columns: [{ type: "split", children: [{ key: "when", sortable: true }] }],
            }),
        });

        expect(unsorted.find('[data-slot="table-sort-direction"]').exists()).toBe(false);

        const sorted = mount(OrielTable, {
            props: layoutProps({
                columns: [{ type: "split", children: [{ key: "when", sortable: true }] }],
                sort: { column: "when", direction: "desc" },
            }),
        });

        expect(sorted.find('[data-slot="table-sort-direction"]').exists()).toBe(true);
    });
});

describe("selection and actions", () => {
    installConsoleGuard();

    const withBulk = layoutProps({
        toolbarActions: [{ type: "bulk-action", props: { label: "Mark read", action: "/read" } }],
    });

    it("places the row checkbox as a sibling of the content, never inside it", () => {
        const wrapper = mount(OrielTable, { props: withBulk });

        const row = wrapper.findAll('[data-slot="table-layout-row"]')[0]!;

        expect(row.find('[data-slot="table-select-row"]').exists()).toBe(true);
        // Not inside the content region: a checkbox there would sit inside
        // whatever anchor the descent chose.
        expect(row.find('[data-slot="table-layout-content"] [data-slot="table-select-row"]').exists()).toBe(false);
    });

    it("gives select-all-on-page a home now that there is no header row", () => {
        const wrapper = mount(OrielTable, { props: withBulk });

        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);
    });

    it("places record actions as a sibling after the content", () => {
        const wrapper = mount(OrielTable, {
            props: layoutProps({ recordActions: [{ type: "action", props: { label: "Open", url: "/x/{key}" } }] }),
        });

        const row = wrapper.findAll('[data-slot="table-layout-row"]')[0]!;

        expect(row.text()).toContain("Open");
        expect(row.find('[data-slot="table-layout-content"]').text()).not.toContain("Open");
    });
});

describe("the anchor, descended", () => {
    installConsoleGuard();

    it("anchors the first eligible text descendant and nests nothing inside it", () => {
        const wrapper = mount(OrielTable, {
            props: layoutProps({ rows: ROWS.map((row) => ({ ...row, _url: `/inbox/${row._key}` })) }),
        });

        const anchor = wrapper.find('a[data-slot="table-row-link"]');

        expect(anchor.exists()).toBe(true);
        expect(anchor.attributes("href")).toBe("/inbox/1");
        // The image came first in document order and was skipped in favour of
        // the first TEXT column, which is one container deeper.
        expect(anchor.text()).toBe("Backup finished");

        // The DOM walk: no anchor anywhere in the row contains another.
        for (const row of wrapper.findAll('[data-slot="table-layout-row"]')) {
            for (const link of row.findAll("a")) {
                expect(link.findAll("a").length).toBe(0);
            }
        }
    });

    it("renders no row anchor at all when every column in the tree is interactive", () => {
        const wrapper = mount(OrielTable, {
            props: layoutProps({
                columns: [
                    {
                        type: "split",
                        children: [
                            { key: "title", url: "/t/{key}" },
                            { key: "when", type: "toggle" },
                        ],
                    },
                ],
                rows: ROWS.map((row) => ({ ...row, _url: `/inbox/${row._key}` })),
            }),
        });

        expect(wrapper.find('a[data-slot="table-row-link"]').exists()).toBe(false);
        // The cell's own link is untouched; only the ROW anchor stood down.
        expect(wrapper.find('a[data-slot="table-cell-link"]').exists()).toBe(true);
    });
});

describe("editable children and tolerance", () => {
    it("excludes an editable child from row navigation, as a headed table excludes its cell", () => {
        const wrapper = mount(OrielTable, {
            props: layoutProps({
                columns: [
                    {
                        type: "split",
                        children: [
                            { key: "title" },
                            { key: "pinned", type: "toggle", editable: { url: "/pin/{key}" } },
                        ],
                    },
                ],
                rows: [{ _key: "1", _url: "/inbox/1", title: "Backup finished", pinned: true }],
            }),
        });

        expect(isInteractiveDescendant(wrapper.get('[data-oriel-col-key="pinned"]').element)).toBe(true);
        expect(isInteractiveDescendant(wrapper.get('[data-oriel-col-key="title"]').element)).toBe(false);
    });

    it("excludes an editable column that sits directly in the row, outside any container", () => {
        const wrapper = mount(OrielTable, {
            props: layoutProps({
                columns: [{ key: "title" }, { key: "pinned", type: "toggle", editable: { url: "/pin/{key}" } }],
                rows: [{ _key: "1", _url: "/inbox/1", title: "Backup finished", pinned: true }],
            }),
        });

        expect(isInteractiveDescendant(wrapper.get('[data-oriel-col-key="pinned"]').element)).toBe(true);
        expect(isInteractiveDescendant(wrapper.get('[data-oriel-col-key="title"]').element)).toBe(false);
    });

    it("excludes a headed table's editable cell whole, padding included", () => {
        const wrapper = mount(OrielTable, {
            props: {
                id: "plain",
                columns: [{ key: "title" }, { key: "pinned", type: "toggle", editable: { url: "/pin/{key}" } }],
                rows: [{ _key: "1", _url: "/inbox/1", title: "Backup finished", pinned: true }],
                pagination: layoutProps().pagination,
            },
        });
        const cells = wrapper.findAll('[data-slot="table-body"] td');

        expect(cells).toHaveLength(2);
        expect(isInteractiveDescendant(cells[1]!.element)).toBe(true);
        expect(isInteractiveDescendant(cells[0]!.element)).toBe(false);
    });

    it("renders an editable column from inside a container", () => {
        const wrapper = mount(OrielTable, {
            props: layoutProps({
                columns: [
                    {
                        type: "split",
                        children: [
                            { key: "title" },
                            { key: "pinned", type: "toggle", editable: { url: "/pin/{key}" } },
                        ],
                    },
                ],
                rows: [{ _key: "1", title: "Backup finished", pinned: true }],
            }),
        });

        expect(wrapper.find('[data-slot="table-layout-content"] button[role="switch"]').exists()).toBe(true);
    });

    it("skips an unknown container, warns once, and keeps drawing its siblings", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        const wrapper = mount(OrielTable, {
            props: layoutProps({
                columns: [
                    { type: "split", children: [{ key: "title" }] },
                    { type: "carousel", children: [{ key: "body" }] },
                ],
            }),
        });

        expect(wrapper.text()).toContain("Backup finished");
        expect(wrapper.text()).not.toContain("All volumes.");
        expect(wrapper.find('[data-oriel-container="carousel"]').exists()).toBe(false);
        expect(warn.mock.calls.some((call) => String(call[0]).includes("carousel"))).toBe(true);

        warn.mockRestore();
    });
});

describe("the collapsible container", () => {
    installConsoleGuard();

    const withPanel = layoutProps({
        columns: [
            { type: "split", children: [{ key: "title" }] },
            { type: "panel", collapsible: true, collapsed: true, children: [{ key: "body" }] },
        ],
        translations: { toggleRowDetails: "Details" },
    });

    it("renders a real disclosure button wired to the region it controls", () => {
        const wrapper = mount(OrielTable, { props: withPanel });

        const toggle = wrapper.find('[data-slot="table-row-details-toggle"]');

        expect(toggle.exists()).toBe(true);
        expect(toggle.attributes("aria-expanded")).toBe("false");
        expect(toggle.attributes("aria-controls")).toBeTruthy();

        // The region exists in the DOM while collapsed, so aria-controls
        // resolves; only its visibility is toggled.
        const region = wrapper.find(`#${CSS.escape(toggle.attributes("aria-controls")!)}`);
        expect(region.exists()).toBe(true);
    });

    it("opens on click and reports the new state", async () => {
        const wrapper = mount(OrielTable, { props: withPanel });
        const toggle = wrapper.find('[data-slot="table-row-details-toggle"]');

        await toggle.trigger("click");

        expect(toggle.attributes("aria-expanded")).toBe("true");
    });

    it("starts open when the container is collapsible but not collapsed", () => {
        const wrapper = mount(OrielTable, {
            props: layoutProps({
                columns: [
                    { type: "split", children: [{ key: "title" }] },
                    { type: "panel", collapsible: true, children: [{ key: "body" }] },
                ],
            }),
        });

        expect(wrapper.find('[data-slot="table-row-details-toggle"]').attributes("aria-expanded")).toBe("true");
    });

    it("renders no disclosure at all when no container is collapsible", () => {
        const wrapper = mount(OrielTable, { props: layoutProps() });

        expect(wrapper.find('[data-slot="table-row-details-toggle"]').exists()).toBe(false);
    });
});
