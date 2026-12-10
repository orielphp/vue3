import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, reactive } from "vue";

// A visit to the same page with another query (a page filter) answers without a deferred region's
// prop until its group arrives. The region keeps what it drew over that gap, busy, and swaps in
// place; another page or path draws the skeleton, and a failed reload draws the failure. The stubs
// stand in for Inertia's page store and for WhenVisible, which draws its fallback until the
// region's prop exists, as the real one does.
const page = reactive<{ component: string; url: string; props: Record<string, unknown>; rescuedProps: string[] }>({
    component: "Roster",
    url: "/roster?status=open",
    props: {},
    rescuedProps: [],
});

vi.mock("@inertiajs/vue3", () => ({
    router: { get: vi.fn(), on: () => () => undefined, reload: vi.fn() },
    usePage: () => page,
    WhenVisible: defineComponent({
        name: "WhenVisible",
        props: { data: { type: String, required: true }, params: { type: Object, default: undefined } },
        setup(_, { slots }) {
            const arrived = () => (page.props.regions as Record<string, unknown> | undefined)?.roster !== undefined;

            return () => (arrived() ? slots.default?.() : slots.fallback?.());
        },
    }),
}));

import { orielRegionsKey } from "@/composables/orielPage";
import OrielRegion from "@/components/OrielRegion";
import type { OrielNode } from "@/index";

const text = (content: string): OrielNode => ({ type: "text", props: { content }, key: "row" });

function mountRegion(deferred: "load" | "visible") {
    return mount(OrielRegion, {
        props: { name: "roster", deferred, skeleton: { height: "6rem" } },
        global: { provide: { [orielRegionsKey as symbol]: computed(() => (page.props.regions ?? {}) as Record<string, OrielNode[]>) } },
    });
}

/** The group arriving, which Inertia merges into the page's props. */
function arrive(...contents: string[]): void {
    page.props = { regions: { roster: contents.map(text) } };
}

/** A full visit's response: the page's props replaced, the deferred ones omitted. */
function respond(url: string, component = "Roster"): void {
    page.component = component;
    page.url = url;
    page.props = {};
}

const skeleton = (wrapper: ReturnType<typeof mountRegion>) => wrapper.find("[data-slot=region-skeleton]");
const busy = (wrapper: ReturnType<typeof mountRegion>) => wrapper.find("[data-slot=region-stale][aria-busy=true]");

beforeEach(() => {
    page.component = "Roster";
    page.url = "/roster?status=open";
    page.props = {};
    page.rescuedProps = [];
});

describe.each(["load", "visible"] as const)("a %s triggered region on a visit to the same page", (mode) => {
    it("keeps its content marked busy, then swaps to the new content in place", async () => {
        arrive("Open items");

        const wrapper = mountRegion(mode);
        const before = wrapper.find("span").element;

        respond("/roster?status=closed");
        await wrapper.vm.$nextTick();

        expect(wrapper.text()).toContain("Open items");
        expect(skeleton(wrapper).exists()).toBe(false);
        expect(busy(wrapper).exists()).toBe(true);
        expect(wrapper.find("span").element).toBe(before);

        arrive("Open items");
        respond("/roster?status=closed");
        arrive("Closed items");
        await wrapper.vm.$nextTick();

        expect(wrapper.text()).toContain("Closed items");
        expect(wrapper.text()).not.toContain("Open items");
        expect(busy(wrapper).exists()).toBe(false);
        expect(skeleton(wrapper).exists()).toBe(false);
    });

    it("patches the kept content in place when the new content lands", async () => {
        arrive("Items");

        const wrapper = mountRegion(mode);
        const before = wrapper.find("span").element;

        respond("/roster?status=closed");
        await wrapper.vm.$nextTick();
        arrive("Items (closed)");
        await wrapper.vm.$nextTick();

        expect(wrapper.find("span").text()).toBe("Items (closed)");
        expect(wrapper.find("span").element).toBe(before);
    });

    it("draws the skeleton on the first load, where nothing is kept", () => {
        const wrapper = mountRegion(mode);

        expect(skeleton(wrapper).exists()).toBe(true);
        expect(busy(wrapper).exists()).toBe(false);
    });

    it.each([
        ["another path", "/other", "Roster"],
        ["another page component", "/roster?status=closed", "Other"],
    ])("draws the skeleton for %s, not the old page's content", async (_, url, component) => {
        arrive("Open items");

        const wrapper = mountRegion(mode);

        respond(url, component);
        await wrapper.vm.$nextTick();

        expect(skeleton(wrapper).exists()).toBe(true);
        expect(wrapper.text()).not.toContain("Open items");
        expect(busy(wrapper).exists()).toBe(false);
    });

    it("draws the failure, not the kept content, when the reload fails", async () => {
        arrive("Open items");

        const wrapper = mountRegion(mode);

        respond("/roster?status=closed");
        page.rescuedProps = ["regions.roster"];
        await wrapper.vm.$nextTick();

        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(true);
        expect(wrapper.text()).not.toContain("Open items");
        expect(busy(wrapper).exists()).toBe(false);

        // The failed content is forgotten: the next visit has nothing to keep.
        page.rescuedProps = [];
        respond("/roster?status=done");
        await wrapper.vm.$nextTick();

        expect(skeleton(wrapper).exists()).toBe(true);
        expect(wrapper.text()).not.toContain("Open items");
    });

    it("swaps a named partial reload in place without ever marking busy", async () => {
        arrive("Page 1");

        const wrapper = mountRegion(mode);
        const before = wrapper.find("span").element;

        arrive("Page 2");
        await wrapper.vm.$nextTick();

        expect(wrapper.text()).toContain("Page 2");
        expect(wrapper.find("span").element).toBe(before);
        expect(busy(wrapper).exists()).toBe(false);
        expect(skeleton(wrapper).exists()).toBe(false);
    });
});
