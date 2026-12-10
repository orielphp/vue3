import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, reactive } from "vue";

// A deferred region keeps its drawn content while a visit to the same page reloads it. When the
// request that should have delivered the region's prop ends without delivering it, Inertia says so
// through its `finish` event (a dropped network, an error page and a cancelled request all end
// there, the last flagged `cancelled` or `interrupted`) and changes no prop. The region must then
// stop showing the kept content as current (ADR-0070 amendment, 2026-12-10).
const page = reactive<{ component: string; url: string; props: Record<string, unknown>; rescuedProps: string[] }>({
    component: "Roster",
    url: "/roster?status=open",
    props: {},
    rescuedProps: [],
});

const hoisted = vi.hoisted(() => ({ listeners: {} as Record<string, Array<(event: { detail: { visit: Record<string, unknown> } }) => void>> }));

vi.mock("@inertiajs/vue3", () => ({
    router: {
        get: vi.fn(),
        reload: vi.fn(),
        on: (name: string, callback: (event: { detail: { visit: Record<string, unknown> } }) => void) => {
            (hoisted.listeners[name] ??= []).push(callback);

            return () => {
                hoisted.listeners[name] = (hoisted.listeners[name] ?? []).filter((entry) => entry !== callback);
            };
        },
    },
    usePage: () => page,
    WhenVisible: defineComponent({
        name: "WhenVisible",
        props: { data: { type: [String, Array], required: true }, params: { type: Object, default: undefined } },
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

const arrive = (content: string) => {
    page.props = { regions: { roster: [text(content)] } };
};

/** A full visit's answer: the page's props replaced, the deferred ones omitted. */
const respond = (url: string) => {
    page.url = url;
    page.props = {};
};

/** Inertia's events, as the router fires them for a visit. */
const fire = (name: "start" | "finish", visit: Record<string, unknown>) => {
    for (const listener of hoisted.listeners[name] ?? []) {
        listener({ detail: { visit: { only: [], cancelled: false, interrupted: false, ...visit } } });
    }
};

const group = { only: ["regions.roster"] };

beforeEach(() => {
    hoisted.listeners = {};
    page.component = "Roster";
    page.url = "/roster?status=open";
    page.props = {};
    page.rescuedProps = [];
});

describe.each(["load", "visible"] as const)("a %s region whose reload ended without its prop", (mode) => {
    it("shows the failure, not the kept content, when the group's request ends without delivering (a dropped network, an error page)", async () => {
        arrive("Open items");

        const wrapper = mountRegion(mode);

        respond("/roster?status=closed");
        await wrapper.vm.$nextTick();
        expect(wrapper.text()).toContain("Open items");

        fire("finish", group);
        await wrapper.vm.$nextTick();

        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(true);
        expect(wrapper.text()).not.toContain("Open items");
        expect(wrapper.find("[data-slot=region-stale]").exists()).toBe(false);
    });

    it("keeps the content while a newer visit cancels the request, and swaps when the newer group lands", async () => {
        arrive("Open items");

        const wrapper = mountRegion(mode);

        respond("/roster?status=closed");
        fire("finish", { ...group, cancelled: true });
        fire("finish", { ...group, interrupted: true });
        await wrapper.vm.$nextTick();

        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(false);
        expect(wrapper.text()).toContain("Open items");
        expect(wrapper.find("[data-slot=region-stale][aria-busy=true]").exists()).toBe(true);

        respond("/roster?status=done");
        arrive("Done items");
        fire("finish", group);
        await wrapper.vm.$nextTick();

        expect(wrapper.text()).toContain("Done items");
        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(false);
    });

    it("ignores the end of a request that does not ask for the region, such as the page visit itself", async () => {
        arrive("Open items");

        const wrapper = mountRegion(mode);

        respond("/roster?status=closed");
        fire("finish", {});
        fire("finish", { only: ["regions.other"] });
        await wrapper.vm.$nextTick();

        expect(wrapper.text()).toContain("Open items");
        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(false);
    });

    it("draws the skeleton while a new visit loads after a failure, and the failure again if that ends empty too", async () => {
        arrive("Open items");

        const wrapper = mountRegion(mode);

        respond("/roster?status=closed");
        fire("finish", group);
        await wrapper.vm.$nextTick();
        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(true);

        respond("/roster?status=done");
        fire("start", {});
        await wrapper.vm.$nextTick();

        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(false);
        expect(wrapper.find("[data-slot=region-skeleton]").exists()).toBe(true);

        fire("finish", group);
        await wrapper.vm.$nextTick();

        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(true);
    });

    it("recovers when a retry delivers the content", async () => {
        arrive("Open items");

        const wrapper = mountRegion(mode);

        respond("/roster?status=closed");
        fire("finish", group);
        await wrapper.vm.$nextTick();

        arrive("Closed items");
        await wrapper.vm.$nextTick();

        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(false);
        expect(wrapper.text()).toContain("Closed items");
    });
});

describe("a region that never drew content", () => {
    it("keeps its skeleton when a request ends empty, as before", async () => {
        const wrapper = mountRegion("load");

        fire("finish", group);
        await wrapper.vm.$nextTick();

        expect(wrapper.find("[data-slot=region-skeleton]").exists()).toBe(true);
        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(false);
    });
});
