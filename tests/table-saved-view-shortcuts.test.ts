import { enableAutoUnmount, mount } from "@vue/test-utils";
import { createSSRApp, h, nextTick } from "vue";
import { renderToString } from "vue/server-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get }, usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();
enableAutoUnmount(afterEach);

function mountTable(savedViews: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    return mount(OrielNodeRenderer, {
        attachTo: document.body,
        props: {
            node: {
                type: "table",
                props: { id: "members", columns: [{ key: "name", label: "Name" }], rows: [{ _key: "1", name: "Ada" }], savedViews, ...extra },
            } as OrielNode,
        },
    });
}

const VIEWS = {
    items: [
        { key: "pro", label: "Pro members", shortcut: true },
        { key: "compact", label: "Compact", shortcut: true },
        { key: "everyone", label: "Everyone" },
    ],
};

beforeEach(() => {
    hoisted.get.mockReset();
    // `tab` is the table's own list tab (ADR-0157), so applying a view drops it; `as` is not.
    window.history.replaceState({}, "", "/members?sort=name&filter[plan][value]=free&tab=new&as=billing");
});

describe("the saved view shortcut bar", () => {
    it("links each shortcut view to the address that applies it, and leaves the other to the picker", async () => {
        const wrapper = mountTable(VIEWS);
        await nextTick();
        const links = wrapper.findAll('[data-slot="table-saved-view-shortcut"]');

        expect(links.map((link) => [link.text(), decodeURIComponent(link.attributes("href")!)])).toEqual([
            ["Pro members", "/members?as=billing&view=pro"],
            ["Compact", "/members?as=billing&view=compact"],
        ]);
    });

    it("draws no bar when no view is a shortcut, which the bar above shows it otherwise does", () => {
        expect(mountTable({ items: [{ key: "everyone", label: "Everyone" }] }).find('[data-slot="table-saved-view-shortcuts"]').exists()).toBe(false);
    });

    it("names itself as a navigation landmark and marks the applied view current", () => {
        const bar = mountTable({ ...VIEWS, active: "compact" }).find('nav[data-slot="table-saved-view-shortcuts"]');

        expect(bar.attributes("aria-label")).toBe("View shortcuts");
        expect(bar.findAll("a").map((link) => link.attributes("aria-current"))).toEqual([undefined, "true"]);
    });

    it("applies a view on a plain click through the table's state visit", async () => {
        await mountTable(VIEWS).find('[data-slot="table-saved-view-shortcut"]').trigger("click", { button: 0 });

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(decodeURIComponent(hoisted.get.mock.calls[0]![0] as string)).toBe("/members?as=billing&view=pro");
    });

    it("leaves a modified click to the browser, for a new tab", async () => {
        await mountTable(VIEWS).find('[data-slot="table-saved-view-shortcut"]').trigger("click", { button: 0, metaKey: true });

        expect(hoisted.get).not.toHaveBeenCalled();
    });

    it("hides the bar while the rows are being reordered, as the picker is", () => {
        window.history.replaceState({}, "", "/members?reordering=1");

        const wrapper = mountTable(VIEWS, { reorder: { url: "/members/reorder", active: true } });

        expect(wrapper.find('[data-slot="table-saved-view-shortcuts"]').exists()).toBe(false);
    });

    it("draws no address in a server render, where the live URL is unknown, and the labels all the same", async () => {
        const html = await renderToString(createSSRApp({
            render: () => h(OrielNodeRenderer, { node: { type: "table", props: { id: "members", columns: [{ key: "name", label: "Name" }], rows: [], savedViews: VIEWS } } as OrielNode }),
        }));

        expect(html).toContain("Pro members");
        expect(html).not.toContain("view=pro");
    });
});
