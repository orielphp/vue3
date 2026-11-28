import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[] }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        usePage: () => ({ props: {} }),
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
    };
});

import type { Component } from "vue";
import type { OrielNode, OrielRegistry } from "@/index";
import { createDefaultRegistry, OrielNodeRenderer } from "@/index";
import OrielModal from "@/components/OrielModal.vue";
import OrielSelect from "@/components/OrielSelect.vue";
import OrielTextInput from "@/components/OrielTextInput.vue";
import { lineFieldPlaceholder } from "@/components/OrielLazyPlaceholders";
import { lazyComponent, lazyState } from "@/lib/lazyComponent";
import { registryKey } from "@/registry";
import { installConsoleGuard } from "./console-guard";
import { LAZY_TYPES } from "./lazy-components";
import type { StubForm } from "./oriel-form-stub";

const consoleSpies = installConsoleGuard();
enableAutoUnmount(afterEach);

/** A chunk this test answers by hand, standing in for the network. */
function chunk(component: Component) {
    let settle: { resolve: () => void; reject: (error: Error) => void } | undefined;
    const loader = vi.fn(
        () =>
            new Promise<{ default: Component }>((resolve, reject) => {
                settle = { resolve: () => resolve({ default: component }), reject };
            }),
    );

    return { loader, resolve: () => settle!.resolve(), reject: (error: Error) => settle!.reject(error) };
}

/** The default registry with one type made lazy; the chunk answers with its real adapter. */
function lazyRegistry(type: string, loader: () => Promise<{ default: Component }>): OrielRegistry {
    const defaults = createDefaultRegistry();

    return createDefaultRegistry({ [type]: { component: lazyComponent(loader, lineFieldPlaceholder()), fieldDefault: defaults.fieldDefault(type) } });
}

function draw(node: OrielNode, registry: OrielRegistry) {
    return mount(OrielNodeRenderer, { props: { node }, global: { provide: { [registryKey as symbol]: ref(registry) } }, attachTo: document.body });
}

// A fresh node per use, as every response carries: a tree object is walked for chunks once.
const title = (): OrielNode => ({ type: "text-input", props: { name: "title", label: "Title", helperText: "Shown in lists.", bogus: "dropped" } });

beforeEach(() => {
    hoisted.forms.length = 0;
    document.body.innerHTML = "";
});

describe("an on demand component", () => {
    it("draws the field's frame around a busy box while its chunk is in flight, then the field", async () => {
        const { loader, resolve } = chunk(OrielTextInput);
        const wrapper = draw(title(), lazyRegistry("text-input", loader));

        const placeholder = wrapper.get('[data-oriel-lazy="text-input"]');
        expect(placeholder.text()).toContain("Title");
        expect(placeholder.text()).toContain("Shown in lists.");
        expect(placeholder.get('[data-slot="oriel-lazy-control"]').attributes()).toMatchObject({ "aria-hidden": "true", "aria-busy": "true" });
        expect(wrapper.find("input").exists()).toBe(false);

        resolve();
        await flushPromises();

        expect(wrapper.find('[data-oriel-lazy]').exists()).toBe(false);
        expect(wrapper.find("input").exists()).toBe(true);
        // The real component's declared props filter the wire props, so an unknown one never
        // falls through as a DOM attribute.
        expect(wrapper.html()).not.toContain("dropped");
    });

    it("draws a second use at once, with no placeholder, and loads the chunk once", async () => {
        const { loader, resolve } = chunk(OrielTextInput);
        const registry = lazyRegistry("text-input", loader);

        draw(title(), registry);
        resolve();
        await flushPromises();

        const second = draw({ type: "text-input", props: { name: "slug", label: "Slug" } }, registry);

        expect(second.find('[data-oriel-lazy]').exists()).toBe(false);
        expect(second.find("input").exists()).toBe(true);
        expect(loader).toHaveBeenCalledTimes(1);
    });

    it("requests the chunk as soon as the tree is known, for a field in a modal nobody opened", () => {
        const { loader, resolve } = chunk(OrielTextInput);
        const node: OrielNode = {
            type: "stack",
            children: [{ type: "action", props: { label: "Rename", action: "/posts/1" }, children: [title()] }],
        };

        const wrapper = draw(node, lazyRegistry("text-input", loader));

        expect(wrapper.find("input").exists()).toBe(false);
        expect(loader).toHaveBeenCalledTimes(1);

        resolve();
    });

    it("waits until it is drawn for a chunk that opts out of preloading, so a modal nobody opened costs nothing at paint", async () => {
        const { loader, resolve } = chunk(OrielTextInput);
        const defaults = createDefaultRegistry();
        const registry = createDefaultRegistry({ "text-input": { component: lazyComponent(loader, lineFieldPlaceholder(), { preload: false }), fieldDefault: defaults.fieldDefault("text-input") } });

        draw({ type: "stack", children: [{ type: "action", props: { label: "Rename", action: "/posts/1" }, children: [title()] }] }, registry);

        expect(loader).not.toHaveBeenCalled();

        // The modal opening draws the field, which asks for its chunk then.
        const drawn = draw(title(), registry);

        expect(loader).toHaveBeenCalledTimes(1);
        resolve();
        await flushPromises();
        expect(drawn.find("input").exists()).toBe(true);
    });

    it("leaves an accessible error in place of the control when the chunk fails, keeps the page, and retries with the next tree", async () => {
        const { loader, reject, resolve } = chunk(OrielTextInput);
        const registry = lazyRegistry("text-input", loader);
        const page = (field: OrielNode): OrielNode => ({ type: "stack", children: [{ type: "text", props: { content: "Intro" } }, field] });
        const wrapper = draw(page(title()), registry);

        reject(new Error("offline"));
        await flushPromises();

        expect(wrapper.get('[data-slot="oriel-unloadable-node"]').attributes("role")).toBe("alert");
        expect(wrapper.text()).toContain("Intro");
        expect(consoleSpies.error).toHaveBeenCalledWith("[oriel] A component's code could not be loaded.", expect.any(Error));
        consoleSpies.error.mockClear();

        await wrapper.setProps({ node: page(title()) });
        expect(loader).toHaveBeenCalledTimes(2);

        resolve();
        await flushPromises();

        expect(wrapper.find('[data-slot="oriel-unloadable-node"]').exists()).toBe(false);
        expect(wrapper.find("input").exists()).toBe(true);
    });

    it("seeds and submits a lazy first field's value before its chunk lands", async () => {
        const { loader, resolve } = chunk(OrielTextInput);
        const form: OrielNode = {
            type: "form",
            props: { action: "/posts" },
            children: [
                { type: "text-input", props: { name: "title", label: "Title", default: "Draft" } },
                { type: "textarea", props: { name: "body", label: "Body" } },
            ],
        };

        const wrapper = draw(form, lazyRegistry("text-input", loader));
        const stub = hoisted.forms.at(-1) as StubForm;

        expect(stub.title).toBe("Draft");

        resolve();
        await flushPromises();

        expect((wrapper.get("input").element as HTMLInputElement).value).toBe("Draft");
    });

    it("keeps what was typed into a sibling while a lazy field's chunk was in flight", async () => {
        const { loader, resolve } = chunk(OrielTextInput);
        const form: OrielNode = {
            type: "form",
            props: { action: "/posts" },
            children: [
                { type: "textarea", props: { name: "body", label: "Body" } },
                { type: "text-input", props: { name: "title", label: "Title" } },
            ],
        };

        const wrapper = draw(form, lazyRegistry("text-input", loader));
        await wrapper.get("textarea").setValue("Typed early");

        resolve();
        await flushPromises();

        expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("Typed early");
        expect((hoisted.forms.at(-1) as StubForm).body).toBe("Typed early");
        expect(wrapper.find("input").exists()).toBe(true);
    });

    it("draws a validation error that arrived while its chunk was in flight once the field lands", async () => {
        const { loader, resolve } = chunk(OrielTextInput);
        const form: OrielNode = { type: "form", props: { action: "/posts" }, children: [title()] };

        const wrapper = draw(form, lazyRegistry("text-input", loader));
        (hoisted.forms.at(-1) as StubForm).setError({ title: "The title is required." });
        await nextTick();

        resolve();
        await flushPromises();

        expect(wrapper.get("input").attributes("aria-invalid")).toBe("true");
        expect(wrapper.text()).toContain("The title is required.");
    });
});

describe("a modal whose first field is on demand", () => {
    it("waits for the field and focuses it quietly, not the field after it", async () => {
        const { loader, resolve } = chunk(OrielSelect);
        const node: OrielNode = {
            type: "action",
            props: { label: "Create", action: "/payments" },
            children: [
                { type: "select", props: { name: "method", searchable: true, options: [{ value: "card", label: "Card" }] } },
                { type: "text-input", props: { name: "amount" } },
            ],
        };
        mount(OrielModal, {
            props: { node, chrome: { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" } },
            global: { provide: { [registryKey as symbol]: ref(lazyRegistry("select", loader)) } },
            attachTo: document.body,
        });
        await flushPromises();
        await nextTick();

        // The second field is drawn while the first is pending, so focus could have landed on it.
        const amount = document.querySelectorAll('form [data-slot="field"]')[1]!.querySelector<HTMLInputElement>("input")!;
        expect(document.activeElement).not.toBe(amount);

        resolve();
        await flushPromises();
        await nextTick();

        const input = document.querySelector<HTMLInputElement>('[data-oriel-select="method"] input');

        expect(document.activeElement).toBe(input);
        expect(input?.getAttribute("aria-expanded")).toBe("false");
    });

    it("leaves focus where the reader moved it while the field was loading", async () => {
        const { loader, resolve } = chunk(OrielSelect);
        const node: OrielNode = {
            type: "action",
            props: { label: "Create", action: "/payments" },
            children: [
                { type: "select", props: { name: "method", searchable: true, options: [{ value: "card", label: "Card" }] } },
                { type: "text-input", props: { name: "amount" } },
            ],
        };
        mount(OrielModal, {
            props: { node, chrome: { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" } },
            global: { provide: { [registryKey as symbol]: ref(lazyRegistry("select", loader)) } },
            attachTo: document.body,
        });
        await flushPromises();
        await nextTick();

        const amount = document.querySelectorAll('form [data-slot="field"]')[1]!.querySelector<HTMLInputElement>("input")!;
        amount.focus();

        resolve();
        await flushPromises();
        await nextTick();

        expect(document.querySelector('[data-oriel-select="method"] input')).not.toBeNull();
        expect(document.activeElement).toBe(amount);
    });
});

describe("the default registry", () => {
    it("loads exactly the on demand types lazily, so a test mounting one waits through the shared setup", () => {
        const registry = createDefaultRegistry();

        for (const type of LAZY_TYPES) {
            expect((registry.resolve(type) as { name?: string }).name, type).toBe("OrielLazy");
        }

        expect((registry.resolve("text-input") as { name?: string }).name).not.toBe("OrielLazy");
    });

    it("exports OrielRichEditor as the registry's on demand wrapper, so the entry never imports Tiptap", async () => {
        const { OrielRichEditor } = await import("@/index");

        expect(OrielRichEditor).toBe(createDefaultRegistry().resolve("rich-editor"));
    });

    it("leaves only the rich editor, whose chunk carries Tiptap, out of the paint time preload", () => {
        const registry = createDefaultRegistry();

        expect(LAZY_TYPES.filter((type) => lazyState(registry.resolve(type))?.preload === false)).toEqual(["rich-editor"]);
    });
});

describe("the rich editor's placeholder", () => {
    // Its toolbar wraps to the same rows as the editor's at any width only if it draws the same
    // buttons and separators in the same classes.
    it.each([
        ["the default toolbar", {}],
        ["attachments and merge tags", { fileAttachmentsUrl: "/upload", mergeTags: { name: "Name" } }],
        ["an authored toolbar", { toolbarButtons: [["bold"], ["undo", "redo"]] }],
    ])("draws the editor's toolbar, button for button, with %s", async (_, extra) => {
        const node: OrielNode = { type: "rich-editor", props: { name: "body", label: "Body", ...extra } };
        const state = lazyState(createDefaultRegistry().resolve("rich-editor"))!;
        const placeholder = mount(defineComponent({ setup: () => () => state.placeholder(node) }), { attachTo: document.body });
        const editor = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        await flushPromises();

        const real = editor.get('[role="toolbar"]');
        const drawn = placeholder.get(".rounded-t-md");

        expect(drawn.classes()).toEqual(real.classes());
        expect(drawn.findAll(".size-7")).toHaveLength(real.findAll("button").length);
        expect(drawn.findAll(".bg-border")).toHaveLength(real.findAll("span.bg-border").length);
        expect(placeholder.get(".oriel-prose").classes()).toEqual(["oriel-prose", "min-h-40", "px-3", "py-2"]);
    });
});

describe("the rule builder's placeholder", () => {
    // An empty builder draws its empty note and, below it, the row of add buttons; a placeholder of
    // the note alone let the table under a filter form move down by the row when the builder landed.
    it("draws the empty note's line and the add buttons' row the empty builder draws, a gap apart", async () => {
        const node: OrielNode = { type: "rule-builder", props: { name: "rules", label: "Rules", constraints: [] } };
        const state = lazyState(createDefaultRegistry().resolve("rule-builder"))!;
        const placeholder = mount(defineComponent({ setup: () => () => state.placeholder(node) }), { attachTo: document.body });
        const builder = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        await flushPromises();

        const control = placeholder.get('[data-slot="oriel-lazy-control"]');
        const lines = control.findAll(":scope > *").map((line) => line.classes().find((name) => /^h-\d+$/.test(name)));

        expect(builder.find('[data-slot="oriel-rule-builder-empty"]').exists()).toBe(true);
        expect(builder.get('[data-slot="oriel-rule-add"]').classes()).toContain("h-7");
        expect(control.classes()).toContain("gap-2");
        expect(lines).toEqual(["h-5", "h-7"]);
    });
});
