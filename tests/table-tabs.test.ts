import { flushPromises, mount } from "@vue/test-utils";
import { nextTick, reactive } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    router: { get: hoisted.get },
    usePage: () => ({ props: {} }),
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { useOrielSelection } from "@/composables/orielSelection";
import { settle, stubXhr } from "./xhr-stub";

/**
 * ADR-0157: the list tab strip, a labelled navigation of links drawn from the table's `tabs`. A
 * plain click is the table's state visit with `tab` and no `page`; a lazy badge is one GET to
 * `tabBadgesUrl` once the strip has drawn.
 */
const TABS = [
    { key: "", label: "All", badge: { label: "10" }, active: true },
    { key: "new", label: "New", icon: "circle-check", badge: { label: "7", color: "info" } },
    { key: "cancelled", label: "Cancelled", badgeLazy: true },
];

function mountTable(extra: Record<string, unknown> = {}) {
    return mount(OrielNodeRenderer, {
        attachTo: document.body,
        props: {
            node: {
                type: "table",
                props: {
                    id: "orders",
                    columns: [{ key: "number", label: "Order" }],
                    rows: [{ _key: "1", number: "N1" }],
                    tabs: TABS,
                    translations: { tabsLabel: "Filter records" },
                    ...extra,
                },
            } as OrielNode,
        },
    });
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/orders?sort=number&page=3&as=admin");
});

describe("the list tab strip", () => {
    it("draws a badge icon after the badge label when its position is after", async () => {
        const wrapper = mountTable({ tabs: [{ key: "", label: "All", active: true, badge: { label: "10", icon: "circle-check", iconPosition: "after" } }, { key: "new", label: "New", badge: { label: "7", icon: "circle-check" } }] });
        await nextTick();
        const badges = wrapper.findAll('[data-slot="table-tab-badge"]');

        expect(badges[0]!.html().indexOf("<svg")).toBeGreaterThan(badges[0]!.html().indexOf("10"));
        expect(badges[1]!.html().indexOf("<svg")).toBeLessThan(badges[1]!.html().indexOf("7"));
    });

    it("draws a badge tooltip around the badge and reads it after the badge text", async () => {
        const wrapper = mountTable({ tabs: [{ key: "", label: "All", active: true, badge: { label: "10", tooltip: "Every order" } }, { key: "new", label: "New", badge: { label: "7" } }] });
        await nextTick();
        const tabs = wrapper.findAll('a[data-slot="table-tab"]');

        expect(tabs[0]!.find('[data-slot="tab-badge-tooltip"]').exists()).toBe(true);
        expect(tabs[0]!.find('[data-slot="table-tab-badge"]').text()).toBe("10 (Every order)");
        expect(tabs[1]!.find('[data-slot="tab-badge-tooltip"]').exists()).toBe(false);
    });

    it("draws a labelled navigation of links in declaration order, before the table, the active one current", async () => {
        const wrapper = mountTable();
        await nextTick();
        const strip = wrapper.find('nav[data-slot="table-tabs"]');
        const links = strip.findAll('a[data-slot="table-tab"]');

        expect(strip.attributes("aria-label")).toBe("Filter records");
        expect(links.map((link) => link.text().replace(/\s+/g, " ").trim())).toEqual(["All 10", "New 7", "Cancelled"]);
        expect(links.map((link) => link.attributes("aria-current"))).toEqual(["true", undefined, undefined]);
        expect(links[1]!.find('[data-slot="badge"]').text()).toBe("7");
        expect(links[1]!.find("svg").exists()).toBe(true);
        // Ahead of the records in document order.
        expect(wrapper.html().indexOf('data-slot="table-tabs"')).toBeLessThan(wrapper.html().indexOf("N1"));
    });

    it("links each tab to its address, the page dropped and every other parameter kept, the empty key written", async () => {
        const wrapper = mountTable();
        await nextTick();

        expect(wrapper.findAll('[data-slot="table-tab"]').map((link) => decodeURIComponent(link.attributes("href")!))).toEqual([
            "/orders?sort=number&as=admin&tab=",
            "/orders?sort=number&as=admin&tab=new",
            "/orders?sort=number&as=admin&tab=cancelled",
        ]);
    });

    it("namespaces the parameter under the query string identifier", async () => {
        window.history.replaceState({}, "", "/orders?orders[page]=2");
        const wrapper = mountTable({ queryStringIdentifier: "orders" });
        await nextTick();

        expect(decodeURIComponent(wrapper.findAll('[data-slot="table-tab"]')[1]!.attributes("href")!)).toBe("/orders?orders[tab]=new");
    });

    it("changes tab on a plain click through the table's state visit, with the page reset", async () => {
        await mountTable().findAll('[data-slot="table-tab"]')[2]!.trigger("click", { button: 0 });

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(decodeURIComponent(hoisted.get.mock.calls[0]![0] as string)).toBe("/orders?sort=number&as=admin&tab=cancelled");
        expect(hoisted.get.mock.calls[0]![2]).toMatchObject({ preserveState: true, preserveScroll: true });
    });

    it("leaves a modified click to the browser, for a new tab", async () => {
        await mountTable().findAll('[data-slot="table-tab"]')[1]!.trigger("click", { button: 0, ctrlKey: true });

        expect(hoisted.get).not.toHaveBeenCalled();
    });

    it("keeps each tab a focusable link in the document's tab order, with no roving tabindex", async () => {
        const wrapper = mountTable();
        await nextTick();

        for (const link of wrapper.findAll('[data-slot="table-tab"]')) {
            expect(link.element.tagName).toBe("A");
            expect(link.attributes("tabindex")).toBeUndefined();
            expect(link.attributes("role")).toBeUndefined();
        }
    });

    it("draws nothing for a table without tabs, which the cases above show it otherwise does", () => {
        expect(mountTable({ tabs: undefined }).find('[data-slot="table-tabs"]').exists()).toBe(false);
    });
});

describe("the lazy tab badges", () => {
    it("asks the endpoint once after the strip draws, shows a placeholder until it answers, then draws the badges", async () => {
        const captured = stubXhr();
        const wrapper = mountTable({ tabBadgesUrl: "/orders/_oriel/tab-badges/orders" });
        await settle();

        expect(captured).toHaveLength(1);
        expect(captured[0]!.method.toUpperCase()).toBe("GET");
        expect(captured[0]!.url).toContain("/orders/_oriel/tab-badges/orders");
        const cancelled = () => wrapper.findAll('[data-slot="table-tab"]')[2]!;
        expect(cancelled().find('[data-slot="table-tab-badge-placeholder"]').attributes("aria-hidden")).toBe("true");

        captured[0]!.respond(200, { cancelled: { label: "2", color: "danger" } });
        await flushPromises();

        expect(cancelled().find('[data-slot="table-tab-badge-placeholder"]').exists()).toBe(false);
        expect(cancelled().find('[data-slot="badge"]').text()).toBe("2");
        // The eager badges stay as sent.
        expect(wrapper.findAll('[data-slot="table-tab"]')[1]!.find('[data-slot="badge"]').text()).toBe("7");

        // A partial reload of the rows asks nothing again.
        await wrapper.setProps({ node: { type: "table", props: { id: "orders", columns: [{ key: "number", label: "Order" }], rows: [], tabs: TABS, tabBadgesUrl: "/orders/_oriel/tab-badges/orders" } } as OrielNode });
        await settle();
        expect(captured).toHaveLength(1);
    });

    it("asks nothing when no badge is lazy", async () => {
        const captured = stubXhr();
        mountTable();
        await settle();

        expect(captured).toHaveLength(0);
    });

    it("drops the placeholder when the request fails, leaving the tab usable", async () => {
        const captured = stubXhr();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const wrapper = mountTable({ tabBadgesUrl: "/orders/_oriel/tab-badges/orders" });
        await settle();

        captured[0]!.respond(500, {});
        await flushPromises();

        expect(wrapper.find('[data-slot="table-tab-badge-placeholder"]').exists()).toBe(false);
        expect(wrapper.findAll('[data-slot="table-tab"]')).toHaveLength(3);
        warn.mockRestore();
    });
});

describe("a wrong shaped lazy tab badges answer", () => {
    async function answered(body: unknown) {
        const captured = stubXhr();
        const wrapper = mountTable({ tabBadgesUrl: "/orders/_oriel/tab-badges/orders" });
        await settle();

        captured[0]!.respond(200, body);
        await flushPromises();

        return wrapper;
    }

    const cancelled = (wrapper: Awaited<ReturnType<typeof answered>>) => wrapper.findAll('[data-slot="table-tab"]')[2]!;

    it("draws the badge of a well formed answer (positive control)", async () => {
        const wrapper = await answered({ cancelled: { label: "2", color: "danger", icon: "circle-check" } });

        expect(cancelled(wrapper).find('[data-slot="badge"]').text()).toBe("2");
    });

    it.each([
        ["an array", [{ label: "2" }]],
        ["a string", "2"],
        ["a number", 2],
        ["null", null],
        ["a badge that is a string", { cancelled: "2" }],
        ["a badge that is a list", { cancelled: [{ label: "2" }] }],
        ["a badge whose label is a number", { cancelled: { label: 2 } }],
        ["a badge whose label is an object", { cancelled: { label: { text: "2" } } }],
        ["a badge whose colour is not text", { cancelled: { label: "2", color: { name: "danger" } } }],
        ["a badge without a label", { cancelled: { color: "danger" } }],
    ])("draws no badge and leaves the strip usable when the answer is %s", async (_shape, body) => {
        const wrapper = await answered(body);

        expect(wrapper.findAll('[data-slot="table-tab"]')).toHaveLength(3);
        expect(cancelled(wrapper).find('[data-slot="table-tab-badge"]').exists()).toBe(false);
        expect(cancelled(wrapper).find('[data-slot="table-tab-badge-placeholder"]').exists()).toBe(false);
        expect(wrapper.text()).not.toContain("[object Object]");
        // The eager badges stay as sent, and a tab still selects.
        expect(wrapper.findAll('[data-slot="table-tab"]')[1]!.find('[data-slot="badge"]').text()).toBe("7");
    });

    it("keeps a well formed badge beside a malformed one", async () => {
        const wrapper = await answered({ cancelled: { label: "2" }, other: "x" });

        expect(cancelled(wrapper).find('[data-slot="badge"]').text()).toBe("2");
    });
});

describe("the selection across a tab change", () => {
    it("drops the selection when the active tab changes, as a filter change does", async () => {
        const props = reactive({ pagination: { total: 3 }, tabs: [{ key: "", label: "All", active: true as const }, { key: "new", label: "New" }] as { key: string; label: string; active?: true }[] });
        const selection = useOrielSelection(props);

        selection.toggle("1");
        expect(selection.isSelected("1")).toBe(true);

        props.tabs = [{ key: "", label: "All" }, { key: "new", label: "New", active: true }];
        await nextTick();

        expect(selection.isSelected("1")).toBe(false);
    });
});
