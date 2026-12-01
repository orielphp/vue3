import { router as coreRouter } from "@inertiajs/core";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, provide, ref } from "vue";
import { orielRegionsKey } from "@/composables/orielPage";
import { OrielRenderer, type OrielEnvelope, type OrielNode } from "@/index";
import { loadFixture } from "./fixtures";

// The real WhenVisible; usePage stands in for an app's page, which a hermetic mount has none of.
vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => ({ props: {} }),
}));

/**
 * v5's lazy widgets load when they scroll into view (Livewire's lazy placeholder carries
 * `x-intersect`), and a band of them is one request, as v5's stats overview is one widget. The
 * band's first region watches the viewport through Inertia's real WhenVisible and asks for every
 * region of the band; the observer is mocked, the reload recorded.
 */
type Observed = { callback: IntersectionObserverCallback; element: Element };

let observed: Observed[] = [];

class FakeObserver {
    private readonly callback: IntersectionObserverCallback;

    constructor(callback: IntersectionObserverCallback) {
        this.callback = callback;
    }

    observe(element: Element): void {
        observed.push({ callback: this.callback, element });
    }

    disconnect(): void {
        observed = observed.filter((entry) => entry.callback !== this.callback);
    }

    unobserve(): void {}

    takeRecords(): IntersectionObserverEntry[] {
        return [];
    }
}

function intersect(entry: Observed, isIntersecting = true): void {
    entry.callback([{ isIntersecting, target: entry.element } as IntersectionObserverEntry], {} as IntersectionObserver);
}

enableAutoUnmount(afterEach);

const regions = ref<Record<string, OrielNode[]>>({});
let reload: ReturnType<typeof vi.spyOn>;

function mountBand() {
    return mount(OrielRenderer, {
        props: { envelope: loadFixture<OrielEnvelope>("pages/page-with-lazy-widgets.json") },
        global: { provide: { [orielRegionsKey as symbol]: computed(() => regions.value) } },
    });
}

beforeEach(() => {
    observed = [];
    regions.value = {};
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    reload = vi.spyOn(coreRouter, "reload").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.unstubAllGlobals();
    reload.mockRestore();
});

describe("a lazy widget band", () => {
    it("asks for nothing at paint, and for the whole band in one request when it comes into view", async () => {
        const wrapper = mountBand();
        await flushPromises();

        // One observer, on the band's first region; the band's placeholders all draw.
        expect(observed).toHaveLength(1);
        expect(wrapper.findAll('[data-slot="region-skeleton"]')).toHaveLength(3);

        intersect(observed[0]!, false);
        expect(reload).not.toHaveBeenCalled();

        intersect(observed[0]!);

        expect(reload).toHaveBeenCalledTimes(1);
        expect(reload.mock.calls[0]?.[0]).toMatchObject({
            only: ["regions.widgets-header-0", "regions.widgets-header-1", "regions.widgets-header-2"],
            headers: { "X-Oriel-Background": "1" },
        });
    });

    it("loads a band already in view at paint at once, which the observer reports on observe", async () => {
        vi.stubGlobal(
            "IntersectionObserver",
            class extends FakeObserver {
                override observe(element: Element): void {
                    super.observe(element);
                    intersect(observed.at(-1)!);
                }
            },
        );

        mountBand();
        await flushPromises();

        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("draws every widget from the band's one answer and asks no more", async () => {
        const wrapper = mountBand();
        await flushPromises();
        intersect(observed[0]!);

        regions.value = {
            "widgets-header-0": [{ type: "text", props: { content: "Revenue" } }],
            "widgets-header-1": [{ type: "text", props: { content: "Orders" } }],
            "widgets-header-2": [{ type: "text", props: { content: "Recent" } }],
        };
        await flushPromises();

        expect(wrapper.findAll('[data-slot="region-skeleton"]')).toHaveLength(0);
        expect(wrapper.text()).toContain("Revenue");
        expect(wrapper.text()).toContain("Recent");
        expect(observed).toHaveLength(0);
        expect(reload).toHaveBeenCalledTimes(1);
    });
});

describe("a lazy widget band on the next page", () => {
    // Each page provides its own regions, as OrielPage does; the key swap is Inertia's on a visit.
    const Page = defineComponent({
        setup() {
            provide(orielRegionsKey, computed(() => ({})));

            return () => h(OrielRenderer, { envelope: loadFixture<OrielEnvelope>("pages/page-with-lazy-widgets.json") });
        },
    });

    it("asks for its band when the page it replaced had a band of the same name", async () => {
        const visit = ref(1);
        const wrapper = mount(defineComponent({ setup: () => () => h(Page, { key: visit.value }) }));
        await flushPromises();
        intersect(observed[0]!);
        reload.mockClear();

        visit.value = 2;
        await flushPromises();

        expect(observed).toHaveLength(1);
        intersect(observed[0]!);

        expect(reload).toHaveBeenCalledTimes(1);
        expect(reload.mock.calls[0]?.[0]).toMatchObject({
            only: ["regions.widgets-header-0", "regions.widgets-header-1", "regions.widgets-header-2"],
        });
        expect(wrapper.findAll('[data-slot="region-skeleton"]')).toHaveLength(3);
    });
});
