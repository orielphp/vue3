import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { nextTick, reactive } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { orielFormKey, type OrielFormContext } from "@/composables/orielForm";
import { precognitionPatterns, routeErrorKey, submittedKeyFor, withIndex } from "@/lib/repeaterItems";
import type { OrielNode } from "@/protocol";

/**
 * ADR-0043, renderer half.
 *
 * The one behaviour this whole design exists for is in `describe("index-stable
 * error routing")`: an error the server keyed by a submitted index has to reach
 * the item that occupied that index, and keep reaching it after the reader
 * reorders. Everything above it is the machinery that makes that possible.
 */

function itemNode(index: string, defaults: Record<string, string> = {}): OrielNode {
    return {
        type: "repeater-item",
        children: [
            {
                type: "text-input",
                props: { name: `items.${index}.title`, label: "Title", ...(defaults.title !== undefined ? { default: defaults.title } : {}) },
            },
            {
                type: "text-input",
                props: { name: `items.${index}.email`, label: "Email", ...(defaults.email !== undefined ? { default: defaults.email } : {}) },
            },
        ],
    };
}

function repeaterNode(rows: Array<Record<string, string>> = [{}]): OrielNode {
    return {
        type: "repeater",
        props: {
            name: "items",
            label: "Items",
            addActionLabel: "Add item",
            reorderable: true,
            translations: { remove: "Remove item :position", add_first: "No items yet.", reorder: "Reorder item :position" },
        },
        children: rows.map((row, index) => itemNode(String(index), row)),
        slots: { template: [itemNode("*")] },
    };
}

interface StubForm extends OrielFormContext {
    state: Record<string, unknown>;
    errors: Record<string, string>;
    submit: () => void;
}

/**
 * A form context that behaves like the real one in the two ways that matter: it
 * holds flat state by key, and it runs the registered before-submit callbacks
 * when a submit leaves. `submit()` is what makes the snapshot happen, so a test
 * that reorders WITHOUT calling it is testing the wrong thing.
 */
function stubForm(): StubForm {
    const state: Record<string, unknown> = {};
    // Reactive, because Inertia's own errors object is: a field-level error that
    // arrives while nothing else changes has to invalidate the computed reading
    // it, and a plain object would let that pass only by accident of a rerender.
    const errors = reactive<Record<string, string>>({});
    const beforeSubmit: Array<() => void> = [];

    return {
        state,
        errors,
        submit: () => beforeSubmit.forEach((callback) => callback()),
        value: (name) => state[name],
        setValue: (name, value) => {
            state[name] = value;
        },
        errorFor: (name) => errors[name],
        errorsFor: (name) => {
            const result: string[] = [];

            if (errors[name] !== undefined) {
                result.push(errors[name]);
            }

            for (const [key, message] of Object.entries(errors)) {
                if (key.startsWith(`${name}.`)) {
                    result.push(message);
                }
            }

            return result;
        },
        validate: () => undefined,
        validateOnly: () => undefined,
        onBeforeSubmit: (callback) => beforeSubmit.push(callback),
    };
}

function mountRepeater(node: OrielNode = repeaterNode(), form = stubForm()) {
    return { form, wrapper: mount(OrielNodeRenderer, { props: { node }, global: { provide: { [orielFormKey as symbol]: form } } }) };
}

const items = (wrapper: ReturnType<typeof mountRepeater>["wrapper"]) =>
    wrapper.findAll('[data-slot="oriel-repeater-item"]');

const titleOf = (wrapper: ReturnType<typeof mountRepeater>["wrapper"], position: number) =>
    (items(wrapper)[position]!.findAll("input")[0]!.element as HTMLInputElement).value;

describe("the pure item helpers", () => {
    it("re-indexes every field name in a subtree without touching the original", () => {
        const source = itemNode("*");
        const rewritten = withIndex(source.children!, "items", 2);

        expect(rewritten.map((node) => node.props!.name)).toEqual(["items.2.title", "items.2.email"]);
        expect(source.children!.map((node) => node.props!.name)).toEqual(["items.*.title", "items.*.email"]);
    });

    it("re-indexes a field nested inside a layout node", () => {
        const nested: OrielNode[] = [{
            type: "grid",
            children: [{ type: "text-input", props: { name: "items.*.a" } }],
        }];

        expect(withIndex(nested, "items", 1)[0]!.children![0]!.props!.name).toBe("items.1.a");
    });

    it("derives the Precognition patterns from the template's own names", () => {
        // I1: these strings ARE the rule keys, so nothing has to be constructed.
        expect(precognitionPatterns(repeaterNode(), "items"))
            .toEqual(["items", "items.*.title", "items.*.email"]);
    });

    it("routes a submitted index through the id that occupied it", () => {
        const current = [
            { id: 7, nodes: [], collapsed: false },
            { id: 3, nodes: [], collapsed: false },
        ];

        // Submitted as [3, 7]; item 3 was index 0 and now sits at position 1.
        expect(routeErrorKey("items.0.email", "items", [3, 7], current)).toEqual({ position: 1, suffix: "email" });
        expect(routeErrorKey("items.1.email", "items", [3, 7], current)).toEqual({ position: 0, suffix: "email" });
    });

    it("places no error for an item that was deleted after submitting", () => {
        expect(routeErrorKey("items.0.email", "items", [3, 7], [{ id: 7, nodes: [], collapsed: false }]))
            .toBeUndefined();
    });

    it("maps a current field name back to the key the server used", () => {
        const current = [
            { id: 7, nodes: [], collapsed: false },
            { id: 3, nodes: [], collapsed: false },
        ];

        expect(submittedKeyFor("items.1.email", "items", [3, 7], current)).toBe("items.0.email");
    });

    it("maps nothing back for an item added after the submit", () => {
        const current = [
            { id: 3, nodes: [], collapsed: false },
            { id: 99, nodes: [], collapsed: false },
        ];

        expect(submittedKeyFor("items.1.email", "items", [3], current)).toBeUndefined();
    });
});

describe("the payload the form submits", () => {
    it("holds ONE key carrying an ordered array, never a flat items.0.title", () => {
        const { form } = mountRepeater(repeaterNode([{ title: "First" }, { title: "Second" }]));

        expect(Object.keys(form.state)).toEqual(["items"]);
        expect(form.state.items).toEqual([
            { title: "First", email: "" },
            { title: "Second", email: "" },
        ]);
    });

    it("seeds each row from the defaults the SERVER resolved, with no fetch", () => {
        const { form } = mountRepeater(repeaterNode([{ title: "T", email: "a@b.c" }]));

        expect(form.state.items).toEqual([{ title: "T", email: "a@b.c" }]);
    });

    it("writes a typed value into the right row and leaves the others alone", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        await items(wrapper)[1]!.findAll("input")[0]!.setValue("Edited");

        expect(form.state.items).toEqual([
            { title: "A", email: "" },
            { title: "Edited", email: "" },
        ]);
    });

    it("grows the array from the template when an item is added", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }]));

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");

        expect(items(wrapper)).toHaveLength(2);
        expect(form.state.items).toEqual([{ title: "A", email: "" }, { title: "", email: "" }]);

        // The added item's fields are named for its position, so the payload the
        // server sees is an ordinary list rather than a sparse map.
        expect(items(wrapper)[1]!.findAll("input")[0]!.attributes("name")).toBeUndefined();
    });

    it("shrinks the array when an item is removed, closing the gap", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }, { title: "C" }]));

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");

        expect(form.state.items).toEqual([
            { title: "A", email: "" },
            { title: "C", email: "" },
        ]);
    });

    it("reorders the array itself, not just the rendered rows", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        // The keyboard path, which is the one a test can drive and the one a
        // reader without a mouse depends on.
        await items(wrapper)[1]!.find('[aria-label="Reorder item 2"]').trigger("keydown", { key: "ArrowUp" });

        expect(titleOf(wrapper, 0)).toBe("B");
        expect(form.state.items).toEqual([
            { title: "B", email: "" },
            { title: "A", email: "" },
        ]);
    });

    it("duplicates a row's values into a new item of its own", async () => {
        const node = repeaterNode([{ title: "A" }]);
        node.props!.cloneable = true;
        node.props!.translations = { ...(node.props!.translations as object), clone: "Duplicate item :position" };

        const { form, wrapper } = mountRepeater(node);

        await wrapper.find('[aria-label="Duplicate item 1"]').trigger("click");

        expect(form.state.items).toEqual([
            { title: "A", email: "" },
            { title: "A", email: "" },
        ]);
    });
});

describe("index-stable error routing (N2)", () => {
    /** Submits, then has the server answer with a per-item error. */
    function failOn(form: StubForm, key: string, message: string): void {
        form.submit();
        form.errors[key] = message;
    }

    it("draws a returned error on the item that occupied that index", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }, { title: "C" }]));

        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        expect(items(wrapper)[1]!.text()).toContain("The email is invalid.");
        expect(items(wrapper)[0]!.text()).not.toContain("The email is invalid.");
        expect(items(wrapper)[2]!.text()).not.toContain("The email is invalid.");
    });

    it("KEEPS the error on its own item after a reorder", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }, { title: "C" }]));

        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        // B was submitted at index 1 and now moves to the top.
        await items(wrapper)[1]!.find('[aria-label="Reorder item 2"]').trigger("keydown", { key: "ArrowUp" });
        await nextTick();

        expect(titleOf(wrapper, 0)).toBe("B");
        // The message travelled with B rather than staying on the second row.
        expect(items(wrapper)[0]!.text()).toContain("The email is invalid.");
        expect(items(wrapper)[1]!.text()).not.toContain("The email is invalid.");
    });

    it("keeps it on its item after a row ABOVE it is removed", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }, { title: "C" }]));

        failOn(form, "items.2.email", "The email is invalid.");
        await nextTick();

        await items(wrapper)[0]!.find('[aria-label="Remove item 1"]').trigger("click");
        await nextTick();

        // C submitted at index 2, now at position 1.
        expect(titleOf(wrapper, 1)).toBe("C");
        expect(items(wrapper)[1]!.text()).toContain("The email is invalid.");
    });

    it("surfaces the error at FIELD level when its own item was deleted", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        // Elected fallback: an honest field-level message rather than a message
        // that silently disappears, which is what v5 does (it orphans the entry
        // in Livewire's error bag and renders nothing).
        const field = wrapper.find('[data-slot="oriel-repeater"]');

        expect(field.text()).toContain("has since been removed");
        expect(field.text()).toContain("The email is invalid.");
    });

    it("shows no per-item error on an item added after the failed submit", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }]));

        failOn(form, "items.0.email", "The email is invalid.");
        await nextTick();

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");
        await nextTick();

        expect(items(wrapper)[0]!.text()).toContain("The email is invalid.");
        expect(items(wrapper)[1]!.text()).not.toContain("The email is invalid.");
    });

    it("draws an array-level error on the field, never on an item", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }]));

        failOn(form, "items", "At least two items are required.");
        await nextTick();

        expect(wrapper.find('[data-slot="oriel-repeater"]').text()).toContain("At least two items are required.");
        expect(items(wrapper)[0]!.text()).not.toContain("At least two items are required.");
    });

    it("re-reads the routing against the NEW order after a second submit", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        failOn(form, "items.0.email", "First failure.");
        await nextTick();

        // Reorder, then submit again: the snapshot has to be retaken, or the
        // second round of errors would be read against the first round's order.
        await items(wrapper)[1]!.find('[aria-label="Reorder item 2"]').trigger("keydown", { key: "ArrowUp" });
        delete form.errors["items.0.email"];
        failOn(form, "items.0.email", "Second failure.");
        await nextTick();

        // B is now index 0 and is what index 0's error belongs to.
        expect(titleOf(wrapper, 0)).toBe("B");
        expect(items(wrapper)[0]!.text()).toContain("Second failure.");
        expect(items(wrapper)[1]!.text()).not.toContain("Second failure.");
    });
});

describe("the guards and the chrome", () => {
    it("hides the add control at maxItems and brings it back below it", async () => {
        const node = repeaterNode([{ title: "A" }, { title: "B" }]);
        node.props!.maxItems = 2;

        const { wrapper } = mountRepeater(node);

        expect(wrapper.find('[data-slot="oriel-repeater-add"]').exists()).toBe(false);

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");

        expect(wrapper.find('[data-slot="oriel-repeater-add"]').exists()).toBe(true);
    });

    it("disables removal at minItems", () => {
        const node = repeaterNode([{ title: "A" }]);
        node.props!.minItems = 1;

        const { wrapper } = mountRepeater(node);

        expect(items(wrapper)[0]!.find('[aria-label="Remove item 1"]').attributes("disabled")).toBeDefined();
    });

    it("draws the empty state when there are no items, and can still grow from it", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([]));

        expect(wrapper.find('[data-slot="oriel-repeater-empty"]').text()).toBe("No items yet.");

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");

        expect(items(wrapper)).toHaveLength(1);
        expect(form.state.items).toEqual([{ title: "", email: "" }]);
    });

    it("collapses and expands an item, keeping its fields in the DOM", async () => {
        const node = repeaterNode([{ title: "A" }]);
        node.props!.collapsible = true;
        node.props!.translations = {
            ...(node.props!.translations as object),
            collapse: "Collapse item :position",
            expand: "Expand item :position",
        };

        const { wrapper } = mountRepeater(node);
        const toggle = wrapper.find('[aria-label="Collapse item 1"]');

        expect(toggle.attributes("aria-expanded")).toBe("true");

        await toggle.trigger("click");

        // v-show, not v-if: a collapsed item's values must still submit, and an
        // error inside one must still be findable.
        expect(wrapper.find('[aria-label="Expand item 1"]').attributes("aria-expanded")).toBe("false");
        expect(items(wrapper)[0]!.findAll("input")).toHaveLength(2);
    });

    it("renders nothing extra for a repeater with no template, rather than throwing", () => {
        const node = repeaterNode([{ title: "A" }]);
        delete node.slots;

        const { wrapper } = mountRepeater(node);

        expect(items(wrapper)).toHaveLength(1);
    });
});
