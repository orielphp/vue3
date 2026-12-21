import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();
    const { defineComponent, h } = await import("vue");

    return {
        ...actual,
        router: { get: vi.fn(), visit: vi.fn() },
        usePage: () => ({ props: {} }),
        Link: defineComponent({ props: { href: String }, setup: (props, { slots, attrs }) => () => h("a", { ...attrs, href: props.href }, slots.default?.()) }),
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

const text = (content: string) => ({ type: "text", props: { content } });
const filled = (names: string[]) => Object.fromEntries(names.map((name) => [name, [text(name)]]));
const ITEMS = [
    { label: "View", url: "/posts/1" },
    { label: "Edit", url: "/posts/1/edit", active: true },
];
const SUB_SLOTS = ["before", "after", "sidebar-before", "sidebar-after", "mobile-before", "mobile-after"];

function subNavigation(position: string | undefined, slots: string[] = SUB_SLOTS) {
    return mount(OrielNodeRenderer, {
        props: {
            node: {
                type: "sub-navigation",
                props: { items: ITEMS, label: "Record pages", ...(position === undefined ? {} : { position }) },
                children: [text("content")],
                slots: filled(slots),
            } as OrielNode,
        },
    });
}

const follows = (later: Element, earlier: Element) => (earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe("the sub navigation hook slots", () => {
    it.each([undefined, "end", "top"])("draws before and after outside the nav landmark, around it, at %s", (position) => {
        const wrapper = subNavigation(position);
        const nav = wrapper.get("nav").element;
        const region = (name: string) => wrapper.get(`[data-region="${name}"]`).element;

        expect(nav.contains(region("before"))).toBe(false);
        expect(nav.contains(region("after"))).toBe(false);
        expect(follows(nav, region("before"))).toBe(true);
        expect(follows(region("after"), nav)).toBe(true);
        expect(region("before").closest('[data-slot="sub-navigation-aside"]')).not.toBeNull();
    });

    it("keeps the column's width and order on the aside holding the nav and its hooks", () => {
        const end = subNavigation("end");

        expect(end.get('[data-slot="sub-navigation-aside"]').classes()).toEqual(expect.arrayContaining(["md:order-last", "md:w-56"]));
        expect(end.get("nav").classes()).not.toContain("md:w-56");
    });

    it("draws the sidebar hooks inside the nav, around the list", () => {
        const wrapper = subNavigation(undefined);
        const nav = wrapper.get("nav").element;
        const list = wrapper.get("ul").element;
        const region = (name: string) => wrapper.get(`[data-region="${name}"]`).element;

        expect(nav.contains(region("sidebar-before"))).toBe(true);
        expect(follows(list, region("sidebar-before"))).toBe(true);
        expect(follows(region("sidebar-after"), list)).toBe(true);
    });

    it("draws the phone menu hooks below md only, ahead of everything", () => {
        const wrapper = subNavigation("top");
        const phone = wrapper.get('[data-region="mobile"]');

        expect(phone.classes()).toContain("md:hidden");
        expect(phone.get('[data-region="mobile-before"]').text()).toBe("mobile-before");
        expect(phone.get('[data-region="mobile-after"]').text()).toBe("mobile-after");
        expect(follows(wrapper.get('[data-slot="sub-navigation-aside"]').element, phone.element)).toBe(true);
    });

    it("draws no hook region and keeps one nav and its links when no slot is filled", () => {
        const wrapper = subNavigation(undefined, []);

        expect(wrapper.findAll("[data-region]").map((node) => node.attributes("data-region"))).toEqual(["mobile"]);
        expect(wrapper.findAll("nav")).toHaveLength(1);
        expect(wrapper.findAll('[data-slot="sub-navigation-item"]')).toHaveLength(2);
    });
});

describe("the list tab hook slots", () => {
    const table = (slots: string[]) =>
        mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: {
                node: {
                    type: "table",
                    props: {
                        id: "orders",
                        columns: [{ key: "number", label: "Order" }],
                        rows: [{ _key: "1", number: "N1" }],
                        tabs: [{ key: "", label: "All", active: true }, { key: "new", label: "New" }],
                        translations: { tabsLabel: "Filter records" },
                    },
                    slots: filled(slots),
                } as OrielNode,
            },
        });

    it("draws tabs-start before the first tab and tabs-end after the last, inside the strip", () => {
        const wrapper = table(["tabs-start", "tabs-end"]);
        const strip = wrapper.get('[data-slot="table-tabs"]');
        const tabs = wrapper.findAll('[data-slot="table-tab"]');

        expect(strip.element.contains(wrapper.get('[data-region="tabs-start"]').element)).toBe(true);
        expect(follows(tabs[0]!.element, wrapper.get('[data-region="tabs-start"]').element)).toBe(true);
        expect(follows(wrapper.get('[data-region="tabs-end"]').element, tabs[1]!.element)).toBe(true);
    });

    it("draws neither region when neither slot is filled", () => {
        expect(table([]).findAll('[data-region^="tabs-"]')).toHaveLength(0);
    });
});
