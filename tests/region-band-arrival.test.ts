import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, reactive } from "vue";

// A lazily revealed band's first member watches the viewport through WhenVisible and the others
// wait for its answer. When the band's content arrives over kept content, every member must patch
// its kept content in place, not remount it (ADR-0070 amendment, 2026-12-10).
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
        props: { data: { type: [String, Array], required: true }, params: { type: Object, default: undefined } },
        setup(_, { slots }) {
            const arrived = () => Object.keys((page.props.regions as Record<string, unknown> | undefined) ?? {}).length > 0;

            return () => (arrived() ? slots.default?.() : slots.fallback?.());
        },
    }),
}));

import { orielRegionsKey } from "@/composables/orielPage";
import OrielRegion from "@/components/OrielRegion";
import type { OrielNode } from "@/index";

const text = (content: string): OrielNode => ({ type: "text", props: { content }, key: "row" });

const band = defineComponent({
    setup: () => () => ["first", "second", "third"].map((name) => h(OrielRegion, { name, deferred: "visible", band: "stats", skeleton: { height: "6rem" } })),
});

function mountBand() {
    return mount(band, { global: { provide: { [orielRegionsKey as symbol]: computed(() => (page.props.regions ?? {}) as Record<string, OrielNode[]>) } } });
}

/** Each text node's own span, which wraps the span holding its words. */
const spans = (wrapper: ReturnType<typeof mountBand>) => wrapper.findAll("span").filter((span) => span.element.parentElement?.tagName !== "SPAN");

const arrive = (suffix: string) => {
    page.props = { regions: Object.fromEntries(["first", "second", "third"].map((name) => [name, [text(`${name} ${suffix}`)]])) };
};

beforeEach(() => {
    page.component = "Roster";
    page.url = "/roster?status=open";
    page.props = {};
    page.rescuedProps = [];
});

describe("a visible band over kept content", () => {
    it("patches every member's kept content in place when the band's content arrives, the first member included", async () => {
        arrive("open");

        const wrapper = mountBand();
        const before = spans(wrapper).map((span) => span.element);

        expect(before).toHaveLength(3);

        page.url = "/roster?status=closed";
        page.props = {};
        await wrapper.vm.$nextTick();

        expect(wrapper.findAll("[data-slot=region-stale]")).toHaveLength(3);
        expect(spans(wrapper).map((span, index) => span.element === before[index])).toEqual([true, true, true]);

        arrive("closed");
        await wrapper.vm.$nextTick();

        expect(spans(wrapper).map((span) => span.text())).toEqual(["first closed", "second closed", "third closed"]);
        expect(spans(wrapper).map((span, index) => span.element === before[index])).toEqual([true, true, true]);
        expect(wrapper.findAll("[data-slot=region-stale]")).toHaveLength(0);
    });
});
