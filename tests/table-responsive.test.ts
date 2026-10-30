import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import Sortable from "sortablejs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import OrielTable from "@/components/OrielTable.vue";
import { useColumnManager } from "@/composables/orielColumnManager";
import { drawnLayoutNodes, isOffScreen, offScreenColumnKeys, type Breakpoint } from "@/lib/breakpoints";
import type { LayoutNode } from "@/lib/layoutColumns";
import { installConsoleGuard } from "./console-guard";

/**
 * Breakpoint hiding, `hiddenFrom()` and `visibleFrom()`: a column the reader's viewport takes off
 * the screen is not drawn and is not a candidate for the row anchor, while the server's drop and
 * the reader's toggle stay what they were. The viewport is stubbed through `matchMedia`, so every
 * test names the width it draws at.
 */

enableAutoUnmount(afterEach);
installConsoleGuard();

type Listener = () => void;

const MIN_WIDTHS: Record<string, number> = { "40rem": 640, "48rem": 768, "64rem": 1024, "80rem": 1280, "96rem": 1536 };

function stubViewport(initialWidth: number): (width: number) => void {
    let width = initialWidth;
    const registered: { minWidth: number; listeners: Set<Listener>; list: { matches: boolean } }[] = [];

    vi.stubGlobal("matchMedia", (query: string) => {
        const minWidth = MIN_WIDTHS[/min-width: ([\d.]+rem)/.exec(query)![1]!]!;
        const listeners = new Set<Listener>();
        const list = {
            get matches() {
                return width >= minWidth;
            },
            addEventListener: (_event: string, listener: Listener) => listeners.add(listener),
            removeEventListener: (_event: string, listener: Listener) => listeners.delete(listener),
        };

        registered.push({ minWidth, listeners, list });

        return list;
    });

    return (next) => {
        width = next;

        for (const entry of registered) {
            for (const listener of entry.listeners) {
                listener();
            }
        }
    };
}

const reachedAt =
    (width: number) =>
    (breakpoint: Breakpoint): boolean =>
        width >= { sm: 640, md: 768, lg: 1024, xl: 1280, "2xl": 1536 }[breakpoint];

const PAGINATION = { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] };

const ROWS = [
    { _key: "1", name: "Ada Lovelace", email: "ada@example.com", plan: "Pro", _url: "/members/1" },
    { _key: "2", name: "Grace Hopper", email: "grace@example.com", plan: "Free", _url: "/members/2" },
];

function table(overrides: Record<string, unknown> = {}) {
    return mount(OrielTable, {
        props: {
            id: "members",
            columns: [{ key: "name", label: "Name" }, { key: "email", label: "Email" }, { key: "plan", label: "Plan" }],
            rows: ROWS,
            pagination: PAGINATION,
            ...overrides,
        },
    });
}

const headings = (wrapper: ReturnType<typeof table>): string[] =>
    wrapper.findAll("[data-oriel-col]").map((cell) => cell.attributes("data-oriel-col-key")!);

const bodyLinks = (wrapper: ReturnType<typeof table>) => wrapper.findAll("tbody a");

beforeEach(() => {
    window.localStorage.clear();
});

describe("isOffScreen", () => {
    it("hides a hiddenFrom column from its breakpoint up, and keeps it below", () => {
        expect(isOffScreen({ hiddenFrom: "md" }, reachedAt(767))).toBe(false);
        expect(isOffScreen({ hiddenFrom: "md" }, reachedAt(768))).toBe(true);
        expect(isOffScreen({ hiddenFrom: "md" }, reachedAt(1280))).toBe(true);
    });

    it("hides a visibleFrom column below its breakpoint, and keeps it from there up", () => {
        expect(isOffScreen({ visibleFrom: "lg" }, reachedAt(1023))).toBe(true);
        expect(isOffScreen({ visibleFrom: "lg" }, reachedAt(1024))).toBe(false);
    });

    it("takes a node off when either flag says so, and ignores a breakpoint it does not know", () => {
        expect(isOffScreen({ visibleFrom: "md", hiddenFrom: "xl" }, reachedAt(1300))).toBe(true);
        expect(isOffScreen({ visibleFrom: "md", hiddenFrom: "xl" }, reachedAt(1000))).toBe(false);
        expect(isOffScreen({ hiddenFrom: "huge" }, reachedAt(5000))).toBe(false);
        expect(isOffScreen({}, reachedAt(5000))).toBe(false);
    });
});

describe("the container tree", () => {
    const tree = [
        {
            type: "split",
            children: [
                { key: "avatar", type: "image" },
                { type: "stack", hiddenFrom: "lg", children: [{ key: "title" }, { key: "body" }] },
                { key: "when", visibleFrom: "md" },
            ],
        },
    ] as unknown as LayoutNode[];

    it("takes everything under a container with it, and a leaf by its own flag", () => {
        expect([...offScreenColumnKeys(tree, reachedAt(1280))]).toEqual(["title", "body"]);
        expect([...offScreenColumnKeys(tree, reachedAt(390))]).toEqual(["when"]);
        expect([...offScreenColumnKeys(tree, reachedAt(800))]).toEqual([]);
    });

    it("draws the tree without the nodes the viewport takes off, and drops a container left empty", () => {
        const wide = drawnLayoutNodes(tree, reachedAt(1280));
        const stackAt1280 = (wide[0] as unknown as { children: { type?: string; key?: string }[] }).children;

        expect(stackAt1280.map((node) => node.key ?? node.type)).toEqual(["avatar", "when"]);

        const emptied = drawnLayoutNodes(
            [{ type: "stack", children: [{ key: "a", hiddenFrom: "sm" }] }] as unknown as LayoutNode[],
            reachedAt(800),
        );

        expect(emptied).toEqual([]);
    });
});

describe("a headed table", () => {
    it("draws a hiddenFrom column below its breakpoint and not above", () => {
        stubViewport(390);
        const narrow = table({ columns: [{ key: "name" }, { key: "email", hiddenFrom: "md" }, { key: "plan" }] });

        expect(headings(narrow)).toEqual(["name", "email", "plan"]);
        narrow.unmount();

        stubViewport(1280);
        const wide = table({ columns: [{ key: "name" }, { key: "email", hiddenFrom: "md" }, { key: "plan" }] });

        expect(headings(wide)).toEqual(["name", "plan"]);
        expect(wide.text()).not.toContain("ada@example.com");
    });

    it("draws no editable select a viewport took off, so the cell has no control to answer with", () => {
        const columns = [
            { key: "name" },
            { key: "plan", type: "select", hiddenFrom: "md", editable: { url: "/members/{key}/cell" }, options: [{ value: "Pro", label: "Pro" }, { value: "Free", label: "Free" }] },
        ];

        stubViewport(1280);
        const wide = table({ columns });

        expect(wide.find('[data-slot="table-edit-select"]').exists()).toBe(false);
        wide.unmount();

        // The positive control: below the breakpoint the same column draws its control.
        stubViewport(390);

        expect(table({ columns }).findAll('[data-slot="table-edit-select"]')).toHaveLength(2);
    });

    it("draws a visibleFrom column from its breakpoint up and not below", () => {
        stubViewport(390);
        const narrow = table({ columns: [{ key: "name" }, { key: "plan", visibleFrom: "lg" }] });

        expect(headings(narrow)).toEqual(["name"]);
        narrow.unmount();

        stubViewport(1280);

        expect(headings(table({ columns: [{ key: "name" }, { key: "plan", visibleFrom: "lg" }] }))).toEqual(["name", "plan"]);
    });

    it("follows the viewport as it is resized, with no remount", async () => {
        const resize = stubViewport(1280);
        const wrapper = table({ columns: [{ key: "name" }, { key: "email", hiddenFrom: "md" }] });

        expect(headings(wrapper)).toEqual(["name"]);

        resize(390);
        await nextTick();

        expect(headings(wrapper)).toEqual(["name", "email"]);

        resize(1280);
        await nextTick();

        expect(headings(wrapper)).toEqual(["name"]);
    });

    it("draws the full layout when the browser cannot report a viewport", () => {
        vi.stubGlobal("matchMedia", undefined);

        expect(headings(table({ columns: [{ key: "name" }, { key: "email", hiddenFrom: "md" }, { key: "plan", visibleFrom: "xl" }] }))).toEqual([
            "name",
            "plan",
        ]);
    });

    it("keeps the row link in the accessibility tree at both widths by moving the anchor", () => {
        const columns = [{ key: "name", hiddenFrom: "md" }, { key: "email" }, { key: "plan" }];

        stubViewport(1280);
        const wide = table({ columns });

        // Name is off the screen at 1280, so the anchor rides the next text column rather than a
        // cell that paints 0 by 0. A presence assertion would pass the stranded version too.
        expect(bodyLinks(wide).length).toBe(2);
        expect(bodyLinks(wide).every((link) => link.element.closest("td") !== null)).toBe(true);
        expect(bodyLinks(wide)[0]!.text()).toBe("ada@example.com");
        wide.unmount();

        stubViewport(390);
        const narrow = table({ columns });

        expect(bodyLinks(narrow).length).toBe(2);
        expect(bodyLinks(narrow)[0]!.text()).toBe("Ada Lovelace");
    });

    it("sizes the empty state's colspan to what is drawn", () => {
        stubViewport(1280);
        const wrapper = table({
            columns: [{ key: "name" }, { key: "email", hiddenFrom: "md" }, { key: "plan", hiddenFrom: "lg" }],
            rows: [],
            pagination: { ...PAGINATION, total: 0 },
        });

        expect(wrapper.find("tbody td[colspan]").attributes("colspan")).toBe("1");
    });

    it("leaves a column the server dropped dropped, and a toggle the reader made in place", () => {
        stubViewport(1280);
        const wrapper = table({
            columns: [
                { key: "name" },
                { key: "email", toggleable: true, toggledHiddenByDefault: true },
                { key: "plan", hiddenFrom: "md" },
            ],
        });

        expect(headings(wrapper)).toEqual(["name"]);
    });

    it("takes the off-screen column's footer cell with the column", () => {
        stubViewport(1280);
        const wrapper = table({
            columns: [{ key: "name" }, { key: "plan", hiddenFrom: "md" }, { key: "email" }],
            summaries: [{ heading: "Total", values: { plan: "2", email: "x" } }],
        });

        const footer = wrapper.find("tfoot");

        expect(footer.exists()).toBe(true);
        expect(footer.text()).toContain("x");
        expect(footer.text()).not.toContain("2");
    });
});

describe("what the viewport must not leave behind", () => {
    it("binds the column drag to the header row that comes back when a stacked table widens", async () => {
        const resize = stubViewport(1024);
        const wrapper = mount(OrielTable, {
            attachTo: document.body,
            props: {
                id: "members",
                stackedOnMobile: true,
                reorderableColumns: true,
                columns: [{ key: "name" }, { key: "email" }],
                rows: ROWS,
                pagination: PAGINATION,
            },
        });

        // useSortable imports the library on a promise, so the binding lands a few ticks after
        // mount.
        await flushPromises();

        expect(Sortable.get(wrapper.find("thead tr").element as HTMLElement)).toBeTruthy();

        resize(500);
        await nextTick();
        resize(1024);
        await flushPromises();

        // A new <tr> rendered; the drag must be bound to it, or the grips paint and do nothing.
        expect(Sortable.get(wrapper.find("thead tr").element as HTMLElement)).toBeTruthy();
    });

    it("draws the input of a column search the viewport took off while it carries a term, and not while it carries none", () => {
        const columns = [{ key: "name" }, { key: "email", label: "Email", searchable: true, individuallySearchable: true, visibleFrom: "md" }];

        stubViewport(500);
        const away = table({ columns, columnSearches: { email: "ada" } });
        const input = away.find('[data-slot="table-offscreen-column-searches"] input');

        expect(input.exists()).toBe(true);
        expect((input.element as HTMLInputElement).value).toBe("ada");
        expect(input.attributes("aria-label")).toBe("Search Email");
        away.unmount();

        // No term, nothing to find: the input stays off with its column.
        const quiet = table({ columns, columnSearches: {} });

        expect(quiet.find('[data-slot="table-offscreen-column-searches"]').exists()).toBe(false);
        quiet.unmount();

        // POSITIVE CONTROL: from md the column is drawn, so its own search row holds the input and
        // the block stays away.
        stubViewport(1024);
        const wide = table({ columns, columnSearches: { email: "ada" } });

        expect(wide.find('[data-slot="table-offscreen-column-searches"]').exists()).toBe(false);
        expect(wide.find('[data-slot="table-column-search-row"] input').exists()).toBe(true);
    });
});

describe("a columns-layout table", () => {
    const layout = [
        {
            type: "split",
            children: [
                { key: "title", hiddenFrom: "lg" },
                { type: "stack", visibleFrom: "md", children: [{ key: "email" }, { key: "plan" }] },
            ],
        },
    ];

    const rows = [{ _key: "1", title: "Ada", email: "ada@example.com", plan: "Pro", _url: "/members/1" }];

    function layoutTable() {
        return table({ columnsLayout: true, columns: layout, rows, pagination: { ...PAGINATION, total: 1 } });
    }

    it("draws the tree the viewport leaves, and moves the anchor off a column that is not drawn", () => {
        stubViewport(1280);
        const wide = layoutTable();

        expect(wide.find('[data-oriel-col-key="title"]').exists()).toBe(false);
        expect(wide.find('[data-oriel-col-key="email"]').exists()).toBe(true);
        expect(wide.findAll('[role="listitem"] a')[0]!.text()).toBe("ada@example.com");
        wide.unmount();

        stubViewport(390);
        const narrow = layoutTable();

        expect(narrow.find('[data-oriel-col-key="title"]').exists()).toBe(true);
        expect(narrow.find('[data-oriel-col-key="email"]').exists()).toBe(false);
        expect(narrow.findAll('[role="listitem"] a')[0]!.text()).toBe("Ada");
    });

    it("opens a disclosure the viewport brought back as its author declared it, not as a row that never had it would", async () => {
        const resize = stubViewport(500);
        const wrapper = table({
            columnsLayout: true,
            columns: [
                { key: "title" },
                { type: "panel", collapsible: true, collapsed: true, visibleFrom: "md", children: [{ key: "email" }] },
            ],
            rows,
            pagination: { ...PAGINATION, total: 1 },
        });

        expect(wrapper.find('[data-slot="table-row-details-toggle"]').exists()).toBe(false);

        resize(1024);
        await nextTick();

        expect(wrapper.find('[data-slot="table-row-details-toggle"]').attributes("aria-expanded")).toBe("false");
    });

    it("still offers a column the viewport hid as a sort target, since the data is there", () => {
        stubViewport(1280);
        const wrapper = table({
            columnsLayout: true,
            columns: [{ type: "stack", children: [{ key: "title", sortable: true, hiddenFrom: "md" }, { key: "email" }] }],
            rows,
            pagination: { ...PAGINATION, total: 1 },
        });

        expect(wrapper.find('[data-oriel-col-key="title"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-layout-header"]').exists()).toBe(true);
    });
});

describe("the column manager", () => {
    const columns = [
        { key: "a", toggleable: true },
        { key: "b", toggleable: true },
        { key: "c", toggleable: true },
        { key: "d", toggleable: true },
    ];

    function managed(off: Set<string>) {
        const offScreen = ref(off);

        return {
            offScreen,
            manager: useColumnManager(ref(columns), (_key, fallback) => fallback, {
                tableId: "responsive",
                reorderable: true,
                offScreen: (key) => offScreen.value.has(key),
            }),
        };
    }

    it("never stores what the viewport took off, so no saved view can record it", () => {
        const { manager } = managed(new Set(["b"]));

        manager.toggle("c");

        expect(manager.isHidden("b")).toBe(false);
        expect(JSON.parse(window.localStorage.getItem("oriel:columns:responsive")!)).toEqual({ order: ["a", "b", "c", "d"], hidden: ["c"] });
        expect(manager.visibleColumns.value.map((column) => column.key)).toEqual(["a", "d"]);
        expect(manager.orderedColumns.value.map((column) => column.key)).toEqual(["a", "b", "c", "d"]);
    });

    it("lets the viewport win over a toggle the reader made, and keeps listing the column", () => {
        const { manager } = managed(new Set(["b"]));

        expect(manager.isHidden("b")).toBe(false);
        expect(manager.isOffScreen("b")).toBe(true);
        expect(manager.toggleableColumns.value.map((column) => column.key)).toEqual(["a", "b", "c", "d"]);
        expect(manager.visibleColumns.value.map((column) => column.key)).not.toContain("b");
    });

    it("keeps the manager when the viewport takes every reorderable column off, which only the viewport's width decided", () => {
        const offScreen = ref(new Set(["b", "c", "d"]));
        const manager = useColumnManager(
            ref([{ key: "a", fixed: true }, { key: "b" }, { key: "c" }, { key: "d" }]),
            (_key, fallback) => fallback,
            { tableId: "run", reorderable: true, offScreen: (key) => offScreen.value.has(key) },
        );

        // The run is empty at this width, and the table still has one to reorder and to save.
        expect(manager.reorderableColumns.value).toEqual([]);
        expect(manager.hasReorderable.value).toBe(true);
        expect(manager.isManageable.value).toBe(true);

        // POSITIVE CONTROL: a table whose only column is fixed has nothing to reorder at any width.
        const pinned = useColumnManager(ref([{ key: "a", fixed: true }]), (_key, fallback) => fallback, { tableId: "pinned", reorderable: true });

        expect(pinned.hasReorderable.value).toBe(false);
        expect(pinned.isManageable.value).toBe(false);
    });

    it("walks the reorder run over what is drawn, so a step never spends itself on a column that is not", () => {
        const { manager, offScreen } = managed(new Set(["b"]));

        expect(manager.reorderableColumns.value.map((column) => column.key)).toEqual(["a", "c", "d"]);

        manager.move("a", "c");

        // a moved to c's slot over the invisible b, which keeps its own.
        expect(manager.orderedColumns.value.map((column) => column.key)).toEqual(["c", "b", "a", "d"]);

        offScreen.value = new Set();

        expect(manager.reorderableColumns.value.map((column) => column.key)).toEqual(["c", "b", "a", "d"]);
    });
});
