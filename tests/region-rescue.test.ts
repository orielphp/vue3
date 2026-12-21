import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, reactive } from "vue";

// A visible-triggered region's prop is rescued server side as a load-triggered one is, so a
// throwing factory names its path in `rescuedProps`. WhenVisible has no rescue slot, so the region
// switches on that list itself. The stubs stand in for Inertia's components: WhenVisible draws its
// fallback until the region's content is in the props, as the real one does before its fetch.
const page = reactive<{ props: Record<string, unknown>; rescuedProps: string[] }>({ props: {}, rescuedProps: [] });
const reload = vi.fn();

vi.mock("@inertiajs/vue3", () => ({
    router: { get: vi.fn(), on: () => () => undefined, reload: (...args: unknown[]) => reload(...args) },
    usePage: () => page,
    WhenVisible: defineComponent({
        name: "WhenVisible",
        props: { data: { type: String, required: true }, params: { type: Object, default: undefined } },
        setup(_, { slots }) {
            return () => h("div", { "data-testid": "when-visible" }, slots.fallback?.());
        },
    }),
    Deferred: defineComponent({
        props: { data: { type: String, required: true } },
        setup(props, { slots }) {
            return () => (page.rescuedProps.includes(props.data) ? slots.rescue?.() : slots.fallback?.());
        },
    }),
}));

import { orielRegionsKey } from "@/composables/orielPage";
import OrielRegion from "@/components/OrielRegion";

function mountRegion(deferred: "load" | "visible") {
    return mount(OrielRegion, {
        props: { name: "cards", deferred },
        global: { provide: { [orielRegionsKey as symbol]: computed(() => ({})) } },
    });
}

beforeEach(() => {
    page.rescuedProps = [];
    reload.mockClear();
});

describe("a rescued visible-triggered region", () => {
    it("draws the region error with its retry once its path is rescued", () => {
        page.rescuedProps = ["regions.cards"];

        const wrapper = mountRegion("visible");

        expect(wrapper.find("[data-slot=region-error]").attributes("role")).toBe("alert");
        expect(wrapper.find("[data-testid=when-visible]").exists()).toBe(false);
    });

    it("keeps waiting for the viewport while its path is not rescued", () => {
        page.rescuedProps = ["regions.other"];

        const wrapper = mountRegion("visible");

        expect(wrapper.find("[data-testid=when-visible]").exists()).toBe(true);
        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(false);
    });

    it("asks its observer to load the region as a background read (rule 9)", () => {
        const observer = mountRegion("visible").findComponent({ name: "WhenVisible" });

        expect(observer.props("data")).toBe("regions.cards");
        expect(observer.props("params")).toEqual({ headers: { "X-Oriel-Background": "1", "X-Oriel-Mount": "1" } });
    });

    it("retries with the partial its observer would have sent", async () => {
        page.rescuedProps = ["regions.cards"];

        await mountRegion("visible").find("[data-slot=region-retry]").trigger("click");

        expect(reload).toHaveBeenCalledTimes(1);
        expect(reload.mock.calls[0]?.[0]).toMatchObject({ only: ["regions.cards"], headers: { "X-Oriel-Mount": "1" } });
    });

    it("goes back to its observer once a retry clears the rescue", async () => {
        page.rescuedProps = ["regions.cards"];
        const wrapper = mountRegion("visible");

        page.rescuedProps = [];
        await wrapper.vm.$nextTick();

        expect(wrapper.find("[data-testid=when-visible]").exists()).toBe(true);
        expect(wrapper.find("[data-slot=region-error]").exists()).toBe(false);
    });

    it("draws the same error a rescued load-triggered region draws", () => {
        page.rescuedProps = ["regions.cards"];

        expect(mountRegion("visible").find("[data-slot=region-error]").html())
            .toBe(mountRegion("load").find("[data-slot=region-error]").html());
    });
});
