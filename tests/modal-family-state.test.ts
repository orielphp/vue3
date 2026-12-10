import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick } from "vue";

// A modal draws its form around the fields itself, so it meets the form family's states the way
// the node renderer does (ADR-0175): the placeholder past the hold bound, the unloadable notice
// after a failure, and a retry on the next open. Each test builds a fresh module graph, so the
// family starts unloaded, and the family module is a stub the test releases by hand.
vi.mock("vue-sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@inertiajs/vue3", () => ({ usePage: () => ({ props: {} }), useForm: () => ({}), router: { on: vi.fn(() => () => undefined) } }));

import type { OrielNode } from "@/index";
import { consoleSpies } from "./console-guard";

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };
const node: OrielNode = { type: "action", props: { label: "Edit", action: "/users/7" }, children: [{ type: "text-input", props: { name: "name", label: "Name" } }] };

const FORM_MEMBERS = [
    "OrielBuilder", "OrielBuilderItem", "OrielCheckbox", "OrielCheckboxList", "OrielCurrency", "OrielFileUpload", "OrielForm",
    "OrielFusedGroup", "OrielHidden", "OrielKeyValue", "OrielMarkdownEditor", "OrielPhone", "OrielRadio", "OrielRepeater",
    "OrielRepeaterItem", "OrielSelect", "OrielSlider", "OrielTagsInput", "OrielTextarea", "OrielTextInput", "OrielToggle",
    "OrielToggleButtons", "OrielWizard",
];
const stub = (name: string) => defineComponent({ name, props: { node: { type: Object, default: undefined } }, setup: (_, { slots }) => () => h("form", { "data-stub": name }, slots.default?.()) });

async function world({ formFailures = 0 }: { formFailures?: number } = {}) {
    vi.resetModules();

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    let failures = formFailures;
    let requested = 0;

    vi.doMock("@/families/form", async () => {
        requested += 1;

        if (failures > 0) {
            failures -= 1;

            throw new Error("offline");
        }

        await gate;

        return Object.fromEntries(FORM_MEMBERS.map((name) => [name, stub(name)]));
    });
    vi.doMock("@/families/table", () => ({ OrielTable: stub("OrielTable") }));

    const { default: OrielModal } = await import("@/components/OrielModal.vue");
    const lazy = await import("@/lib/lazyComponent");

    const { defaultRegistry } = await import("@/registry");

    // The modal host requests the chunks its content carries when it opens the modal.
    const open = () => {
        const resolve = (type: string) => defaultRegistry().resolve(type);

        lazy.preloadTree(node, resolve);
        lazy.preloadTree({ type: "form" }, resolve);

        return mount(OrielModal, { props: { node, chrome }, attachTo: document.body });
    };

    return { release, requested: () => requested, lazy, open };
}

afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("@/families/form");
    vi.doUnmock("@/families/table");
});

describe("a modal whose form family is not drawable", () => {
    it("draws the unloadable notice after a failure, and asks again on the next open", async () => {
        const { open, release, requested } = await world({ formFailures: 1 });
        const first = open();

        await flushPromises();
        await nextTick();

        expect(document.body.querySelector('[data-slot="oriel-unloadable-node"]')?.getAttribute("role")).toBe("alert");
        expect(consoleSpies.error).toHaveBeenCalledWith("[oriel] A component's code could not be loaded.", expect.any(Error));
        consoleSpies.error.mockClear();
        first.unmount();

        release();
        open();
        await flushPromises();
        await nextTick();

        expect(requested()).toBe(2);
        expect(document.body.querySelector('[data-slot="oriel-unloadable-node"]')).toBeNull();
        expect(document.body.querySelector('[data-stub="OrielForm"]')).not.toBeNull();
    });

    it("draws the form's placeholder past the hold bound, and the form when the chunk lands", async () => {
        vi.useFakeTimers();

        const { open, release, lazy } = await world();

        open();
        vi.advanceTimersByTime(lazy.LAZY_HOLD_BOUND_MS);
        await nextTick();
        await nextTick();

        const placeholder = document.body.querySelector('[data-slot="oriel-lazy-container"]');

        expect(placeholder?.getAttribute("aria-busy")).toBe("true");
        expect(document.body.querySelector('[data-oriel-lazy="text-input"]')?.textContent).toContain("Name");

        release();
        await vi.runAllTimersAsync();

        expect(document.body.querySelector('[data-slot="oriel-lazy-container"]')).toBeNull();
        expect(document.body.querySelector('[data-stub="OrielForm"]')).not.toBeNull();
    });
});
