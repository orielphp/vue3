import { enableAutoUnmount, mount } from "@vue/test-utils";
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

        // Name is off the screen at 1280, so the anchor rides the next text column rather than a cell
        // that paints 0 by 0. A presence assertion would pass the stranded version too.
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
