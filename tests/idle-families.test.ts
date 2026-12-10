import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

// After a page's first draw, when the browser is idle, the renderer requests the table and the form
// family if neither is loaded nor in flight, so a table inside a deferred region and an in app visit
// to a page that carries one find the chunk already there (ADR-0175 amendment, 2026-12-10). Each
// test builds a fresh module graph, so the families start unloaded, and the family modules are
// stubs the test releases by hand.
vi.mock("@inertiajs/vue3", () => ({
    Head: { name: "Head", props: ["title"], setup: () => () => null },
    router: { get: vi.fn(), on: vi.fn(() => () => undefined), reload: vi.fn() },
    usePage: () => ({ props: {}, rescuedProps: [] }),
    WhenVisible: defineComponent({ name: "WhenVisible", setup: () => () => null }),
}));

import type { OrielNode } from "@/index";

const stub = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h("div", { "data-stub": name }, slots.default?.()) });
const FORM_MEMBERS = [
    "OrielBuilder", "OrielBuilderItem", "OrielCheckbox", "OrielCheckboxList", "OrielCurrency", "OrielFileUpload", "OrielForm",
    "OrielFusedGroup", "OrielHidden", "OrielKeyValue", "OrielMarkdownEditor", "OrielPhone", "OrielRadio", "OrielRepeater",
    "OrielRepeaterItem", "OrielSelect", "OrielSlider", "OrielTagsInput", "OrielTextarea", "OrielTextInput", "OrielToggle",
    "OrielToggleButtons", "OrielWizard",
];

const mounted: Array<{ unmount: () => void }> = [];

async function world(rejects = false) {
    vi.resetModules();

    const requested = { form: 0, table: 0 };
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });

    vi.doMock("@/families/form", async () => {
        requested.form += 1;
        await gate;

        if (rejects) {
            throw new Error("chunk gone");
        }

        return Object.fromEntries(FORM_MEMBERS.map((name) => [name, stub(name)]));
    });
    vi.doMock("@/families/table", async () => {
        requested.table += 1;
        await gate;

        if (rejects) {
            throw new Error("chunk gone");
        }

        return { OrielTable: stub("OrielTable") };
    });

    const { default: OrielPage } = await import("@/components/OrielPage");
    const { createDefaultRegistry } = await import("@/registry");
    const registry = createDefaultRegistry();

    return {
        requested,
        release,
        registry,
        page: (schema: OrielNode) => {
            const wrapper = mount(OrielPage, { props: { envelope: { protocol: 1, schema } as never, registry }, attachTo: document.body });

            mounted.push(wrapper);

            return wrapper;
        },
    };
}

const plain: OrielNode = { type: "stack", children: [{ type: "text", props: { content: "Hello" } }] };
const withTable: OrielNode = { type: "stack", children: [{ type: "table", props: { id: "members", columns: [{ key: "name" }], rows: [] } }] };

/** A browser's frames and idle callbacks, run by the test. */
function idleQueue() {
    const queue: Array<() => void> = [];
    const frames: Array<() => void> = [];

    vi.stubGlobal("requestIdleCallback", (callback: () => void) => queue.push(callback));
    vi.stubGlobal("cancelIdleCallback", vi.fn());
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => frames.push(callback));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    return {
        queue,
        /** One frame: the callbacks asked for before its paint. */
        frame: () => frames.splice(0).forEach((callback) => callback()),
        /** Two frames, so the first paint has happened, then the idle period. */
        run: () => {
            frames.splice(0).forEach((callback) => callback());
            frames.splice(0).forEach((callback) => callback());
            queue.splice(0).forEach((callback) => callback());
        },
    };
}

afterEach(() => {
    // Unmounted while the idle globals still exist, since leaving cancels the pending request.
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.doUnmock("@/families/form");
    vi.doUnmock("@/families/table");
});

describe("the idle request for the families", () => {
    it("asks for each family once when the browser is idle after the first draw, and not before", async () => {
        const idle = idleQueue();
        const { page, requested } = await world();
        const wrapper = page(plain);

        await flushPromises();
        expect(wrapper.text()).toContain("Hello");
        expect(requested).toEqual({ form: 0, table: 0 });

        idle.run();
        idle.run();
        await flushPromises();

        expect(requested).toEqual({ form: 1, table: 1 });
    });

    it("waits for the first paint of the page: not in the frame that draws it, only after that frame has painted", async () => {
        const idle = idleQueue();
        const { page, requested } = await world();

        page(plain);
        await flushPromises();
        idle.frame();
        expect(idle.queue).toHaveLength(0);

        idle.frame();
        expect(idle.queue).toHaveLength(1);

        idle.run();
        await flushPromises();

        expect(requested).toEqual({ form: 1, table: 1 });
    });

    it("never runs before the first draw: a page that holds for its chunk schedules nothing until it draws", async () => {
        const idle = idleQueue();
        const { page, requested, release } = await world();
        const wrapper = page(withTable);

        await flushPromises();

        expect(wrapper.text()).toBe("");
        expect(idle.queue).toHaveLength(0);
        expect(requested.form).toBe(0);

        release();
        await flushPromises();
        expect(wrapper.find('[data-stub="OrielTable"]').exists()).toBe(true);

        idle.run();
        await flushPromises();

        expect(requested).toEqual({ form: 1, table: 1 });
    });

    it("does nothing when both families are already loaded or in flight", async () => {
        const idle = idleQueue();
        const { page, requested, release, registry } = await world();
        const lazy = await import("@/lib/lazyComponent");

        void lazy.lazyState(registry.resolve("table"))!.load();
        void lazy.lazyState(registry.resolve("form"))!.load();
        page(plain);
        idle.run();
        release();
        await flushPromises();
        idle.run();

        expect(requested).toEqual({ form: 1, table: 1 });
    });

    it("does nothing under the save data preference", async () => {
        const idle = idleQueue();

        vi.stubGlobal("navigator", { ...navigator, connection: { saveData: true } });

        const { page, requested } = await world();

        page(plain);
        await flushPromises();
        idle.run();
        await flushPromises();

        expect(idle.queue).toHaveLength(0);
        expect(requested).toEqual({ form: 0, table: 0 });
    });

    it("falls back to a timer where the browser has no idle callback", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("requestIdleCallback", undefined);

        const { page, requested } = await world();

        page(plain);
        await vi.advanceTimersByTimeAsync(0);
        expect(requested).toEqual({ form: 0, table: 0 });

        await vi.advanceTimersByTimeAsync(2000);

        expect(requested).toEqual({ form: 1, table: 1 });
    });

    it("stays bounded when a chunk never loads: one idle request, and no retry of a family whose load failed", async () => {
        const idle = idleQueue();
        const { page, requested, release } = await world(true);
        const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);

        page(withTable);
        release();

        for (let round = 0; round < 5; round++) {
            await flushPromises();
            idle.run();
        }

        await flushPromises();
        quiet.mockRestore();

        expect(requested).toEqual({ form: 1, table: 1 });
    });
});
