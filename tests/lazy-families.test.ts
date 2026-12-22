import { flushPromises, mount, shallowMount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, nextTick, reactive, ref } from "vue";

// The table family and the form family each arrive as one chunk, and a tree that carries a member
// holds its draw until it lands (ADR-0175). Every test builds a fresh module graph, so the
// registry's families start unloaded (the setup file loads them for every other test), and the
// family modules are stubs the test releases by hand, standing in for the network.
const page = reactive({ component: "Roster", url: "/roster", props: {} as Record<string, unknown>, rescuedProps: [] as string[] });

vi.mock("@inertiajs/vue3", () => ({
    Head: { name: "Head", props: ["title"], setup: () => () => null },
    router: { get: vi.fn(), on: vi.fn(() => () => undefined), reload: vi.fn() },
    usePage: () => page,
    WhenVisible: defineComponent({
        name: "WhenVisible",
        props: { data: { type: [String, Array], default: undefined }, params: { type: Object, default: undefined } },
        setup(_, { slots }) {
            return () => ((page.props.regions as Record<string, unknown> | undefined)?.roster !== undefined ? slots.default?.() : slots.fallback?.());
        },
    }),
}));

import type { OrielNode } from "@/index";
import { consoleSpies } from "./console-guard";

const FORM_MEMBERS = [
    "OrielBuilder", "OrielBuilderItem", "OrielCheckbox", "OrielCheckboxList", "OrielCurrency", "OrielFileUpload", "OrielForm",
    "OrielFusedGroup", "OrielHidden", "OrielKeyValue", "OrielMarkdownEditor", "OrielPhone", "OrielRadio", "OrielRepeater",
    "OrielRepeaterItem", "OrielSelect", "OrielSlider", "OrielTagsInput", "OrielTextarea", "OrielTextInput", "OrielToggle",
    "OrielToggleButtons", "OrielWizard",
];

const stub = (name: string) =>
    defineComponent({ name, setup: (_, { slots }) => () => h("div", { "data-stub": name }, slots.default?.()) });

function deferred() {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => {
        release = resolve;
    });

    return { promise, release };
}

/** A fresh module graph whose two family modules the test answers by hand. */
async function world({ formFailures = 0 }: { formFailures?: number } = {}) {
    vi.resetModules();

    const requested = { form: 0, table: 0 };
    const gate = { form: deferred(), table: deferred() };
    let failures = formFailures;

    vi.doMock("@/families/form", async () => {
        requested.form += 1;

        if (failures > 0) {
            failures -= 1;

            throw new Error("offline");
        }

        await gate.form.promise;

        return Object.fromEntries(FORM_MEMBERS.map((name) => [name, stub(name)]));
    });
    vi.doMock("@/families/table", async () => {
        requested.table += 1;
        await gate.table.promise;

        return { OrielTable: stub("OrielTable") };
    });

    const { default: OrielNodeRenderer } = await import("@/components/OrielNodeRenderer");
    const { createDefaultRegistry, registryKey } = await import("@/registry");
    const lazy = await import("@/lib/lazyComponent");

    return {
        requested,
        gate,
        lazy,
        registryKey,
        OrielNodeRenderer,
        createDefaultRegistry,
        draw: (node: OrielNode) =>
            mount(OrielNodeRenderer, { props: { node }, global: { provide: { [registryKey as symbol]: ref(createDefaultRegistry()) } }, attachTo: document.body }),
    };
}

const field = (type: string, name: string): OrielNode => ({ type, props: { name, label: name } });
const page8 = (): OrielNode => ({
    type: "stack",
    children: ["text-input", "select", "checkbox", "toggle", "textarea", "radio", "tags-input", "slider"].map((type, index) => field(type, `f${index}`)),
});
const plain = (): OrielNode => ({ type: "stack", children: [{ type: "heading", props: { content: "Hello" } }, { type: "text", props: { content: "Body" } }] });
const withTable = (): OrielNode => ({ type: "stack", children: [{ type: "text", props: { content: "Intro" } }, { type: "table", props: { id: "members", columns: [{ key: "name" }], rows: [] } }] });

beforeEach(() => {
    page.props = {};
    page.rescuedProps = [];
});

afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("@/families/form");
    vi.doUnmock("@/families/table");
});

describe("the family modules", () => {
    it("export every member the registry draws from them", async () => {
        const form = await vi.importActual<Record<string, unknown>>("@/families/form");
        const table = await vi.importActual<Record<string, unknown>>("@/families/table");

        expect(Object.keys(form).sort()).toEqual([...FORM_MEMBERS].sort());
        expect(Object.keys(table)).toEqual(["OrielTable"]);
    });
});

describe("lazyFamily", () => {
    it("runs its loader once for any number of members, and makes a member nobody asked for drawable when the chunk lands", async () => {
        const { lazy } = await world();
        const load = vi.fn(() => Promise.resolve({ A: stub("A"), B: stub("B"), C: stub("C") }));
        const family = lazy.lazyFamily(load);
        const [a, b, c] = (["A", "B", "C"] as const).map((key) => family(key, () => null));

        await Promise.all([lazy.lazyState(a)!.load(), lazy.lazyState(b)!.load(), lazy.lazyState(a)!.load()]);

        expect(load).toHaveBeenCalledTimes(1);
        expect(lazy.lazyState(c)!.loaded.value).toBeDefined();
    });

    it("tries the chunk again for the next member after a failure", async () => {
        const { lazy } = await world();
        const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ A: stub("A") });
        const family = lazy.lazyFamily(load);
        const a = family("A", () => null);

        await lazy.lazyState(a)!.load();
        expect(lazy.lazyState(a)!.failed.value).toBe(true);
        expect(consoleSpies.error).toHaveBeenCalled();
        consoleSpies.error.mockClear();

        await lazy.lazyState(a)!.load();
        expect(lazy.lazyState(a)!.failed.value).toBe(false);
        expect(lazy.lazyState(a)!.loaded.value).toBeDefined();
        expect(load).toHaveBeenCalledTimes(2);
    });
});

describe("a tree and the families", () => {
    it("requests neither family when it carries no table and no form", async () => {
        const { draw, requested } = await world();
        const wrapper = draw(plain());

        await flushPromises();

        expect(requested).toEqual({ form: 0, table: 0 });
        expect(wrapper.text()).toContain("Hello");
    });

    it("requests the form family once however many fields it carries, and not the table family", async () => {
        const { draw, gate, requested } = await world();
        const wrapper = draw(page8());

        gate.form.release();
        await flushPromises();

        expect(requested).toEqual({ form: 1, table: 0 });
        expect(wrapper.findAll("[data-stub]")).toHaveLength(8);
    });

    it("requests the table family for a table, and not the form family", async () => {
        const { draw, gate, requested } = await world();
        const wrapper = draw(withTable());

        gate.table.release();
        await flushPromises();

        expect(requested).toEqual({ form: 0, table: 1 });
        expect(wrapper.find('[data-stub="OrielTable"]').exists()).toBe(true);
    });

    it("holds its first draw until the family arrives, then draws once with no placeholder", async () => {
        const { draw, gate } = await world();
        const wrapper = draw(page8());

        await flushPromises();

        expect(wrapper.html()).not.toContain("data-oriel-lazy");
        expect(wrapper.find("[data-stub]").exists()).toBe(false);

        const inserted: string[] = [];
        const watcher = new MutationObserver((records) => {
            for (const record of records) {
                record.addedNodes.forEach((node) => inserted.push((node as Element).outerHTML ?? ""));
            }
        });

        watcher.observe(wrapper.element.parentElement!, { childList: true, subtree: true });
        gate.form.release();
        await flushPromises();
        watcher.disconnect();

        expect(wrapper.findAll("[data-stub]")).toHaveLength(8);
        expect(inserted.join("")).not.toContain("data-oriel-lazy");
    });

    it("keeps drawing the old tree while a new tree's family is in flight, then swaps", async () => {
        const { draw, gate } = await world();
        const wrapper = draw(plain());

        await wrapper.setProps({ node: withTable() });

        expect(wrapper.text()).toContain("Hello");
        expect(wrapper.find('[data-slot="oriel-lazy-table"]').exists()).toBe(false);

        gate.table.release();
        await flushPromises();

        expect(wrapper.text()).toContain("Intro");
        expect(wrapper.find('[data-stub="OrielTable"]').exists()).toBe(true);
        expect(wrapper.text()).not.toContain("Hello");
    });

    it("draws the placeholders once the wait passes its bound, and swaps them when the family lands", async () => {
        vi.useFakeTimers();

        const { draw, gate, lazy } = await world();
        const wrapper = draw(withTable());

        await nextTick();
        expect(wrapper.find('[data-slot="oriel-lazy-table"]').exists()).toBe(false);

        vi.advanceTimersByTime(lazy.LAZY_HOLD_BOUND_MS);
        await nextTick();

        expect(wrapper.get('[data-slot="oriel-lazy-table"]').attributes("aria-busy")).toBe("true");
        expect(wrapper.text()).toContain("Intro");

        gate.table.release();
        await vi.runAllTimersAsync();

        expect(wrapper.find('[data-slot="oriel-lazy-table"]').exists()).toBe(false);
        expect(wrapper.find('[data-stub="OrielTable"]').exists()).toBe(true);
    });

    it("draws a form's children in its own placeholder past the bound, so the page keeps its place", async () => {
        vi.useFakeTimers();

        const { draw, lazy } = await world();
        const wrapper = draw({ type: "form", props: { action: "/x" }, children: [field("text-input", "title"), field("hidden", "token")] });

        vi.advanceTimersByTime(lazy.LAZY_HOLD_BOUND_MS);
        await nextTick();

        expect(wrapper.get('[data-slot="oriel-lazy-container"]').attributes("aria-busy")).toBe("true");
        expect(wrapper.get('[data-oriel-lazy="text-input"]').text()).toContain("title");
    });

    it("draws the failure notice when the family cannot load, keeps the rest, and recovers with the next tree", async () => {
        const { draw, gate, requested } = await world({ formFailures: 1 });
        const wrapper = draw({ type: "stack", children: [{ type: "text", props: { content: "Intro" } }, field("text-input", "title")] });

        await flushPromises();

        expect(wrapper.get('[data-slot="oriel-unloadable-node"]').attributes("role")).toBe("alert");
        expect(wrapper.text()).toContain("Intro");
        expect(consoleSpies.error).toHaveBeenCalledWith("[oriel] A component's code could not be loaded.", expect.any(Error));
        consoleSpies.error.mockClear();

        await wrapper.setProps({ node: { type: "stack", children: [{ type: "text", props: { content: "Intro" } }, field("text-input", "title")] } });
        gate.form.release();
        await flushPromises();

        expect(requested.form).toBe(2);
        expect(wrapper.find('[data-slot="oriel-unloadable-node"]').exists()).toBe(false);
        expect(wrapper.find('[data-stub="OrielTextInput"]').exists()).toBe(true);
    });
});

describe("a deferred region whose content carries a family", () => {
    it("keeps its skeleton until the family arrives, never drawing the placeholder", async () => {
        const { gate, registryKey, createDefaultRegistry } = await world();
        const { orielRegionsKey } = await import("@/composables/orielPage");
        const { default: OrielRegion } = await import("@/components/OrielRegion");

        const wrapper = mount(OrielRegion, {
            props: { name: "roster", deferred: "load", skeleton: { height: "6rem" } },
            global: {
                provide: {
                    [orielRegionsKey as symbol]: computed(() => (page.props.regions ?? {}) as Record<string, OrielNode[]>),
                    [registryKey as symbol]: ref(createDefaultRegistry()),
                },
            },
        });

        expect(wrapper.find("[data-slot=region-skeleton]").exists()).toBe(true);

        page.props = { regions: { roster: [withTable()] } };
        await flushPromises();

        expect(wrapper.find("[data-slot=region-skeleton]").exists()).toBe(true);
        expect(wrapper.find('[data-slot="oriel-lazy-table"]').exists()).toBe(false);

        gate.table.release();
        await flushPromises();

        expect(wrapper.find("[data-slot=region-skeleton]").exists()).toBe(false);
        expect(wrapper.find('[data-stub="OrielTable"]').exists()).toBe(true);
    });
});

describe("a page", () => {
    it("holds its first draw for the family its regions carry, as for its envelope", async () => {
        const { gate, registryKey, createDefaultRegistry } = await world();
        const { default: OrielPage } = await import("@/components/OrielPage");
        const registry = createDefaultRegistry();

        const wrapper = mount(OrielPage, {
            props: {
                envelope: { protocol: 1, schema: { type: "stack", children: [{ type: "text", props: { content: "Intro" } }, { type: "region", props: { name: "members" } }] } },
                regions: { members: [withTable()] },
                registry,
            },
            global: { provide: { [registryKey as symbol]: ref(registry) } },
        });

        await flushPromises();

        // The envelope needs nothing, yet nothing draws: the regions' table is in flight.
        expect(wrapper.text()).toBe("");

        gate.table.release();
        await flushPromises();

        expect(wrapper.text()).toContain("Intro");
        expect(wrapper.find('[data-stub="OrielTable"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="oriel-lazy-table"]').exists()).toBe(false);
    });
});

describe("a modal opened with content the page did not carry", () => {
    it("is drawn once the family its content needs has arrived", async () => {
        const { gate } = await world();
        const { useOrielModals } = await import("@/composables/orielModals");
        const { default: OrielModalHost } = await import("@/components/OrielModalHost.vue");
        const modals = useOrielModals();

        page.props = { oriel: { effects: [] } };
        modals.closeAll();

        const wrapper = shallowMount(OrielModalHost, { global: { stubs: { OrielModalScope: { template: "<div><slot /></div>" } } } });

        modals.open({ type: "action", props: { label: "Edit", action: "/x" }, children: [field("text-input", "title")] });
        await flushPromises();

        expect(modals.stack.value).toHaveLength(1);
        expect(wrapper.findAll("oriel-modal-stub")).toHaveLength(0);

        gate.form.release();
        await flushPromises();

        expect(wrapper.findAll("oriel-modal-stub")).toHaveLength(1);
        modals.closeAll();
    });
});
