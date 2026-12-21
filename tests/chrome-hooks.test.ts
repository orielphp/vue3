import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, reactive } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";

// The chrome render hooks: the server sends each point as a reserved `regions.hook-<point>` prop,
// the shell and the simple page draw it where v5 draws the hook, and a host with its own chrome
// draws it with OrielHookSlot. happy-dom is not Chromium: the playground browser flow re-proves a
// real visit.
const hoisted = vi.hoisted(() => ({ page: null as unknown as { url: string; component: string; props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { defineComponent: define, h: render } = await import("vue");

    return {
        usePage: () => hoisted.page,
        router: { reload: vi.fn(), visit: vi.fn(), on: vi.fn(() => () => undefined) },
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: '{"groups":[]}', headers: {} }) }) },
        Link: define({ props: { href: { type: String, required: true } }, setup: (props, { slots }) => () => render("a", { href: props.href }, slots.default?.()) }),
        Head: define({ setup: () => () => null }),
        useForm: () => ({}),
    };
});

import { OrielHookSlot, OrielShell, OrielSimplePage, useOrielHooks } from "@/index";
import type { OrielHookPoint } from "@/index";

const text = (content: string) => ({ type: "text", key: content, props: { content } });

const POINTS: OrielHookPoint[] = ["body-start", "body-end", "layout-start", "layout-end", "simple-layout-start", "simple-layout-end", "content-before", "content-after", "content-start", "content-end", "footer"];

function page(points: OrielHookPoint[], extra: Record<string, unknown> = {}) {
    hoisted.page = reactive({
        url: "/ch",
        component: "OrielPage",
        props: { regions: Object.fromEntries(points.map((point) => [`hook-${point}`, [text(`hook ${point}`)]])), ...extra },
    });

    return hoisted.page;
}

const find = (point: string) => [...document.querySelectorAll("*")].filter((el) => el.children.length === 0 && el.textContent === `hook ${point}`);
const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

afterEach(() => {
    document.body.innerHTML = "";
    document.documentElement.removeAttribute("dir");
});

function shell(topNavigation: boolean) {
    return mount(OrielShell, {
        props: { topNavigation, brandName: "Acme", homeUrl: "/" },
        slots: { default: '<p data-test="page">Page</p>' },
        attachTo: document.body,
    });
}

describe.each([["sidebar", false], ["top navigation", true]])("the shell in %s mode", (_label, topNavigation) => {
    it.each([false, true])("draws no hook box when nothing is hooked (rtl %s)", (rtl) => {
        page([]);
        if (rtl) document.documentElement.setAttribute("dir", "rtl");
        const wrapper = shell(topNavigation);

        expect(POINTS.every((point) => find(point).length === 0)).toBe(true);
        expect(wrapper.html()).not.toContain("hook-");
        expect(document.querySelector('[data-slot="hook-slot"]')).toBeNull();
    });

    it.each([false, true])("draws every shell point inside the content column, in order, never as a flex item beside it (rtl %s)", (rtl) => {
        page(POINTS.filter((point) => !point.startsWith("simple-")));
        if (rtl) document.documentElement.setAttribute("dir", "rtl");
        shell(topNavigation);

        const at = (point: string) => {
            const nodes = find(point);

            expect(nodes, point).toHaveLength(1);

            return nodes[0]!;
        };
        const root = document.querySelector('[data-slot="sidebar-wrapper"]')!;
        const inset = document.querySelector('[data-slot="sidebar-inset"]')!;
        const header = document.querySelector(topNavigation ? '[data-slot="shell-topbar"]' : '[data-slot="shell-header"]')!;
        const limit = document.querySelector('[data-slot="shell-content-limit"]')!;
        const content = document.querySelector('[data-slot="shell-content"]')!;
        const pageNode = document.querySelector('[data-test="page"]')!;
        // The column is the one flex item beside the sidebar: the inset, or the top navigation's wrapper around it.
        const column = topNavigation ? inset.parentElement! : inset;

        // None of the points is a child of the flex row, so none changes the content column's width.
        for (const point of POINTS.filter((candidate) => !candidate.startsWith("simple-"))) {
            const box = at(point).closest('[data-slot="hook-slot"], [data-slot="shell-content-limit"]') ?? at(point);

            expect(box.parentElement === root, point).toBe(false);
        }

        // Start points above the header, end points below the content, all inside the column.
        for (const point of ["body-start", "layout-start", "layout-end", "body-end", "footer"]) {
            expect(column.contains(at(point)), point).toBe(true);
        }

        expect(before(at("body-start"), at("layout-start"))).toBe(true);
        expect(before(at("layout-start"), header)).toBe(true);
        expect(before(header, at("content-before"))).toBe(true);
        expect(before(at("content-before"), content)).toBe(true);
        expect(content.contains(at("content-before")) || content.contains(at("content-after"))).toBe(false);
        expect(limit.contains(at("content-start")) && limit.contains(at("content-end"))).toBe(true);
        expect(before(at("content-start"), pageNode)).toBe(true);
        expect(before(pageNode, at("content-end"))).toBe(true);
        expect(before(content, at("content-after"))).toBe(true);
        expect(before(at("content-after"), at("footer"))).toBe(true);
        expect(before(at("footer"), at("layout-end"))).toBe(true);
        expect(before(at("layout-end"), at("body-end"))).toBe(true);
    });

    it("gives the outer points the content's horizontal padding and keeps their nodes at natural width", () => {
        page(POINTS.filter((point) => !point.startsWith("simple-")));
        shell(topNavigation);

        for (const point of ["body-start", "layout-start", "content-before", "content-after", "footer", "layout-end", "body-end"]) {
            const box = find(point)[0]!.closest('[data-slot="hook-slot"]')!;

            expect(box.className, point).toContain("px-6");
            expect(box.className, point).toContain("flex-wrap");
            expect(box.className, point).not.toContain("flex-col");
        }
    });

    it("drops the hooked nodes when the page that carried them is replaced", async () => {
        const current = page(["content-start", "footer"]);
        shell(topNavigation);

        expect(find("footer")).toHaveLength(1);

        current.props = { regions: {} };
        await flushPromises();

        expect(find("footer")).toHaveLength(0);
        expect(find("content-start")).toHaveLength(0);
        expect(document.querySelector('[data-test="page"]')).not.toBeNull();
    });
});

describe("the simple page", () => {
    // v5's simple layout draws the body hooks and the footer too, in this order: body start, simple
    // layout start, the card, footer, simple layout end, body end.
    it("draws the body, simple layout and footer points around the card, and not the shell's", () => {
        page(["body-start", "simple-layout-start", "footer", "simple-layout-end", "body-end", "layout-start", "content-start"]);
        const wrapper = mount(OrielSimplePage, { props: { envelope: { protocol: 1, schema: text("The form") } as never }, attachTo: document.body });
        const root = wrapper.get('[data-slot="simple-layout"]').element;
        const order = [...root.children].map((child) => child.textContent?.trim() ?? "");
        const card = order.findIndex((content) => content.includes("The form"));

        expect(order[0]).toBe("hook body-start");
        expect(order[1]).toBe("hook simple-layout-start");
        expect(card).toBeGreaterThan(1);
        expect(order.slice(card + 1)).toEqual(["hook footer", "hook simple-layout-end", "hook body-end"]);
        expect(find("layout-start")).toHaveLength(0);
        expect(find("content-start")).toHaveLength(0);
    });
});

describe("a host's own chrome", () => {
    it("draws a point with OrielHookSlot, and nothing around an empty one", () => {
        page(["footer"]);
        const wrapper = mount(defineComponent({ render: () => h("div", { id: "mine" }, [h(OrielHookSlot, { name: "footer" }), h(OrielHookSlot, { name: "content-end" })]) }), { attachTo: document.body });

        const mine = wrapper.get("#mine").element;

        expect(mine.textContent?.trim()).toBe("hook footer");
        expect(mine.querySelectorAll("[data-slot*='hook']")).toHaveLength(0);
        expect(mine.children).toHaveLength(1);
    });

    it("reads a point's nodes with useOrielHooks", () => {
        page(["footer"]);
        let seen: unknown;

        mount(defineComponent({
            setup() {
                const hooks = useOrielHooks();
                seen = [hooks.nodes("footer").length, hooks.nodes("content-end").length, hooks.has("footer"), hooks.has("body-end")];

                return () => null;
            },
        }));

        expect(seen).toEqual([1, 0, true, false]);
    });
});
