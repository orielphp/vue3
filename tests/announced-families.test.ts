import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

// The first response names the families its tree carries in `<meta name="oriel-families">` (core's
// PreloadFamilies, ADR-0175 amendment, 2026-12-11). The registry reads it when it first evaluates,
// before the application has booted, so the import resolves while the app mounts and the page's
// first render finds its chunk ready, in the same paint as the shell. The family modules are stubs
// that count their requests.
vi.mock("@inertiajs/vue3", () => ({
    Head: { name: "Head", props: ["title"], setup: () => () => null },
    router: { get: vi.fn(), on: vi.fn(() => () => undefined), reload: vi.fn() },
    usePage: () => ({ props: {}, rescuedProps: [] }),
    WhenVisible: defineComponent({ name: "WhenVisible", setup: () => () => null }),
}));

const stub = defineComponent({ name: "OrielStub", setup: () => () => h("div", { "data-stub": "family" }) });
const FORM_MEMBERS = [
    "OrielBuilder", "OrielBuilderItem", "OrielCheckbox", "OrielCheckboxList", "OrielCurrency", "OrielFileUpload", "OrielForm",
    "OrielFusedGroup", "OrielHidden", "OrielKeyValue", "OrielMarkdownEditor", "OrielPhone", "OrielRadio", "OrielRepeater",
    "OrielRepeaterItem", "OrielSelect", "OrielSlider", "OrielTagsInput", "OrielTextarea", "OrielTextInput", "OrielToggle",
    "OrielToggleButtons", "OrielWizard",
];

async function boot(announced: string | null) {
    vi.resetModules();
    document.head.innerHTML = announced === null ? "" : `<meta name="oriel-families" content="${announced}">`;

    const requested = { form: 0, table: 0 };

    vi.doMock("@/families/form", () => {
        requested.form += 1;

        return Object.fromEntries(FORM_MEMBERS.map((name) => [name, stub]));
    });
    vi.doMock("@/families/table", () => {
        requested.table += 1;

        return { OrielTable: stub };
    });

    const { createDefaultRegistry } = await import("@/registry");
    const { default: OrielPage } = await import("@/components/OrielPage");
    const registry = createDefaultRegistry();

    await vi.dynamicImportSettled();

    return {
        requested,
        mountPage: () => mount(OrielPage, { props: { envelope: { protocol: 1, schema: { type: "table", props: { id: "t", columns: [], rows: [] } } } as never, registry } }),
    };
}

afterEach(() => {
    document.head.innerHTML = "";
    vi.doUnmock("@/families/form");
    vi.doUnmock("@/families/table");
});

describe("the families the first response announces", () => {
    it("starts only the table family when the response names the table", async () => {
        expect((await boot("table")).requested).toEqual({ form: 0, table: 1 });
    });

    it("starts only the form family when the response names the form", async () => {
        expect((await boot("form")).requested).toEqual({ form: 1, table: 0 });
    });

    it("starts both, each once, when it names both", async () => {
        expect((await boot("table form")).requested).toEqual({ form: 1, table: 1 });
    });

    it("starts nothing when nothing is announced, which keeps loading on demand", async () => {
        expect((await boot(null)).requested).toEqual({ form: 0, table: 0 });
    });

    it("ignores a name that is not a family", async () => {
        expect((await boot("chart")).requested).toEqual({ form: 0, table: 0 });
    });

    it("draws the page's content in its first render when the chunk was announced and has arrived, and holds without it", async () => {
        const announced = await boot("table");

        await flushPromises();
        expect(announced.mountPage().find('[data-stub="family"]').exists()).toBe(true);

        const unannounced = await boot(null);

        await flushPromises();
        expect(unannounced.mountPage().find('[data-stub="family"]').exists()).toBe(false);
    });
});
