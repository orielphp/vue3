import { flushPromises, mount } from "@vue/test-utils";
import Sortable from "sortablejs";
import { describe, expect, it } from "vitest";
import { nextTick, reactive } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { orielFormKey, type OrielFormContext } from "@/composables/orielForm";
import {
    orphanedErrorKeys,
    precognitionPatterns,
    routeErrorKey,
    submittedKeyFor,
    templateNameFor,
    withIndex,
} from "@/lib/itemFields";
import type { OrielNode } from "@/protocol";

/**
 * Renderer half of the repeater. The behaviour this design exists for is in
 * `describe("index-stable error routing")`: an error keyed by a submitted index must reach the
 * item that occupied it, and keep reaching it after the reader reorders.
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
    beforeSubmit: Array<() => void>;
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
        // The same prefix fold as errorsFor, answering with the KEYS. Routing an
        // error back to the item that produced it needs the key: the message on
        // its own cannot say which index the server used.
        setErrors: () => {},
        errorKeysFor: (name) => {
            const result: string[] = [];

            if (errors[name] !== undefined) {
                result.push(name);
            }

            for (const key of Object.keys(errors)) {
                if (key.startsWith(`${name}.`)) {
                    result.push(key);
                }
            }

            return result;
        },
        // A real bag drop, because removing a row mutates the bag rather than reading it, and a
        // stub that only pretended to clear would leave every downstream matcher's test asserting
        // nothing.
        clearErrors: (keys) => {
            for (const key of keys) {
                delete errors[key];
            }
        },
        validate: () => undefined,
        validateOnly: () => undefined,
        beforeSubmit,
        onBeforeSubmit: (callback) => {
            beforeSubmit.push(callback);

            return () => void beforeSubmit.splice(beforeSubmit.indexOf(callback), 1);
        },
    };
}

function mountRepeater(node: OrielNode = repeaterNode(), form = stubForm(), options: { attachTo?: Element } = {}) {
    return {
        form,
        wrapper: mount(OrielNodeRenderer, {
            props: { node },
            attachTo: options.attachTo,
            global: { provide: { [orielFormKey as symbol]: form } },
        }),
    };
}

const items = (wrapper: ReturnType<typeof mountRepeater>["wrapper"]) =>
    wrapper.findAll('[data-slot="oriel-repeater-item"]');

const titleOf = (wrapper: ReturnType<typeof mountRepeater>["wrapper"], position: number) =>
    (items(wrapper)[position]!.findAll("input")[0]!.element as HTMLInputElement).value;

/**
 * The errors drawn on the FIELD rather than on one of its items. Anything inside
 * an item boundary belongs to that item, so the field's own set is what is left
 * over: the array-level rules and the deleted-row fallback, and nothing else.
 */
const fieldErrors = (wrapper: ReturnType<typeof mountRepeater>["wrapper"]) =>
    wrapper
        .findAll('[data-slot="field-error"]')
        .filter((error) => error.element.closest('[data-slot="oriel-repeater-item"]') === null)
        .map((error) => error.text());

const headingOf = (wrapper: ReturnType<typeof mountRepeater>["wrapper"], position: number) =>
    items(wrapper)[position]!.find('[data-slot="oriel-repeater-item-label"]').text();

// Renderer R4-11: a repeater that unmounts inside a living form (a tab panel, a wizard step) drops
// the snapshot it registered, so a form's before-submit list does not grow by one per remount.
it("drops its before-submit snapshot from the form when it unmounts", () => {
    const { form, wrapper } = mountRepeater();

    expect(form.beforeSubmit).toHaveLength(1);

    wrapper.unmount();

    expect(form.beforeSubmit).toHaveLength(0);
});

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
        // These strings ARE the rule keys, so nothing has to be constructed.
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

    it("picks out only the error keys whose own item is gone", () => {
        // Submitted as [3, 7]; item 3 (index 0) has since been deleted.
        const current = [{ id: 7, nodes: [], collapsed: false }];
        const keys = ["items", "items.0.email", "items.1.email", "items.0.title"];

        expect(orphanedErrorKeys(keys, "items", [3, 7], current)).toEqual([
            { key: "items.0.email", position: 0 },
            { key: "items.0.title", position: 0 },
        ]);
    });

    it("orphans nothing while every submitted item is still on screen", () => {
        const current = [
            { id: 7, nodes: [], collapsed: false },
            { id: 3, nodes: [], collapsed: false },
        ];

        // Reordered, not removed: every key still routes, so nothing is orphaned.
        expect(orphanedErrorKeys(["items.0.email", "items.1.email"], "items", [3, 7], current)).toEqual([]);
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

        // The fallback: an honest field-level message rather than one that silently disappears, as
        // in v5 (which orphans the entry in Livewire's error bag and renders nothing).
        const field = wrapper.find('[data-slot="oriel-repeater"]');

        expect(field.text()).toContain("Row 2 was removed");
        expect(field.text()).toContain("The email is invalid.");
    });

    /**
     * The fallback must be gated on an error that can no longer be placed, not on any submitted
     * item being removed, and must quote the removed row's own message, not the prefix fold's
     * first. An assertion that only checks the fallback appears can see neither fault.
     */
    it("shows NO field-level fallback when the row removed had no errors of its own", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        // Only the SECOND row failed. Removing the clean first row orphans
        // nothing, so the field level must stay silent.
        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        await items(wrapper)[0]!.find('[aria-label="Remove item 1"]').trigger("click");
        await nextTick();

        expect(fieldErrors(wrapper)).toEqual([]);
        // Positive control: the message did not merely vanish, it travelled to
        // the surviving row it belongs to.
        expect(items(wrapper)[0]!.text()).toContain("The email is invalid.");
    });

    it("quotes the REMOVED row's own message, never a surviving row's", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        form.submit();
        // Rule-major bag order: every `title` failure is reported before any `email` failure, so
        // the first folded message belongs to the surviving row, and quoting bag[0] would name the
        // wrong one.
        form.errors["items.1.title"] = "The title is too long.";
        form.errors["items.0.email"] = "The email is invalid.";
        await nextTick();

        await items(wrapper)[0]!.find('[aria-label="Remove item 1"]').trigger("click");
        await nextTick();

        const field = fieldErrors(wrapper).join(" ");

        expect(field).toContain("Row 1 was removed");
        expect(field).toContain("The email is invalid.");
        expect(field).not.toContain("The title is too long.");
        // ...and the surviving row still carries its own.
        expect(items(wrapper)[0]!.text()).toContain("The title is too long.");
    });

    it("lists every message the removed row carried, not just the first", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        form.submit();
        form.errors["items.0.title"] = "The title is required.";
        form.errors["items.0.email"] = "The email is invalid.";
        await nextTick();

        await items(wrapper)[0]!.find('[aria-label="Remove item 1"]').trigger("click");
        await nextTick();

        const field = fieldErrors(wrapper).join(" ");

        expect(field).toContain("The title is required.");
        expect(field).toContain("The email is invalid.");
    });

    it("clears a stale item error once the reader edits that row", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        expect(items(wrapper)[1]!.text()).toContain("The email is invalid.");

        await items(wrapper)[1]!.findAll("input")[1]!.setValue("fixed@example.com");
        await nextTick();

        expect(wrapper.text()).not.toContain("The email is invalid.");
    });

    it("clears the deleted-row fallback once the reader edits anything in the repeater", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        expect(fieldErrors(wrapper)).not.toEqual([]);

        // The removed row cannot be edited, so without this the block would sit
        // there for the rest of the form's life.
        await items(wrapper)[0]!.findAll("input")[0]!.setValue("edited");
        await nextTick();

        expect(fieldErrors(wrapper)).toEqual([]);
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

    it("reverts Sortable's own move on a pointer drop and applies the new order through state", async () => {
        const { wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }, { title: "C" }]));

        await flushPromises();

        const list = items(wrapper)[0]!.element.parentElement as HTMLElement;
        const sortable = Sortable.get(list);

        expect(sortable).toBeTruthy();

        const options = (sortable as unknown as { options: { onStart?: (event: unknown) => void; onUpdate: (event: unknown) => void; onEnd?: (event: unknown) => void } }).options;
        const ids = () => Array.from(list.querySelectorAll<HTMLElement>('[data-slot="oriel-repeater-item"]')).map((item) => item.dataset.itemId);
        const original = ids();
        const moved = list.querySelectorAll<HTMLElement>('[data-slot="oriel-repeater-item"]')[2]!;

        options.onStart?.({ item: moved });
        list.insertBefore(moved, list.querySelectorAll('[data-slot="oriel-repeater-item"]')[0]!);
        options.onUpdate({ from: list, item: moved, oldIndex: 2, newIndex: 0 });
        options.onEnd?.({ from: list, item: moved, oldIndex: 2, newIndex: 0 });

        expect(ids()).toEqual(original);

        await nextTick();

        expect([0, 1, 2].map((position) => titleOf(wrapper, position))).toEqual(["C", "A", "B"]);
    });

    /**
     * Moving a keyed <li> relocates its DOM node, which blurs whatever inside it had focus, so a
     * keyboard reader would lose their place on every press. Focus follows the grip, as in the
     * column reorder; this is the only reorder path when the pointer one is unavailable.
     */
    it("keeps focus on the grip of the item it just moved", async () => {
        const { wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]), stubForm(), {
            attachTo: document.body,
        });

        const grip = items(wrapper)[1]!.find('[aria-label="Reorder item 2"]');

        (grip.element as HTMLElement).focus();
        await grip.trigger("keydown", { key: "ArrowUp" });
        await nextTick();

        expect(titleOf(wrapper, 0)).toBe("B");
        expect(document.activeElement).toBe(items(wrapper)[0]!.find("[data-oriel-repeater-grip]").element);

        wrapper.unmount();
    });

    /**
     * A client-added item inherits the template's heading resolution, so a closure that cannot
     * resolve against an empty row would leave rows blank or identically labelled. v5 guards its
     * heading with filled() and has no fallback; drawing the position is a deliberate divergence,
     * so a header is never blank and two rows never indistinguishable.
     */
    it("falls back to the item's position when no label resolves", async () => {
        const { wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        expect(headingOf(wrapper, 0)).toBe("Item 1");
        expect(headingOf(wrapper, 1)).toBe("Item 2");

        // The fallback is positional, not identity-bound: it renumbers.
        await items(wrapper)[0]!.find('[aria-label="Remove item 1"]').trigger("click");
        await nextTick();

        expect(headingOf(wrapper, 0)).toBe("Item 1");
    });

    it("prefers the label the server resolved for an item over the fallback", () => {
        const node = repeaterNode([{ title: "A" }, { title: "B" }]);
        node.children![0]!.props = { label: "Kick-off" };

        const { wrapper } = mountRepeater(node);

        expect(headingOf(wrapper, 0)).toBe("Kick-off");
        expect(headingOf(wrapper, 1)).toBe("Item 2");
    });

    it("carries a static itemLabel onto an item the client adds", async () => {
        // A static string resolves identically for every item, template
        // included, so the client can honour it with no round trip. Only a
        // closure is unresolvable client-side.
        const node = repeaterNode([{ title: "A" }]);
        node.children![0]!.props = { label: "Line item" };
        node.slots!.template![0]!.props = { label: "Line item" };

        const { wrapper } = mountRepeater(node);

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");
        await nextTick();

        expect(headingOf(wrapper, 1)).toBe("Line item");
    });

    it("renders nothing extra for a repeater with no template, rather than throwing", () => {
        const node = repeaterNode([{ title: "A" }]);
        delete node.slots;

        const { wrapper } = mountRepeater(node);

        expect(items(wrapper)).toHaveLength(1);
    });
});

/**
 * After a submit failed on one row and the reader removed that row, no surviving row may render
 * invalid. The property under test is the invalid state, not the message routing.
 *
 * Two things are pinned. No surviving row claims to be invalid. And the field's own invalid
 * treatment cannot reach its items: `fieldVariants` puts `data-[invalid=true]:text-destructive` on
 * the container, and the repeater is the only Field in Oriel enclosing independent Fields, so that
 * colour would inherit onto every row. The colour is only observable where Tailwind runs, so the
 * browser layer asserts the computed colour and this layer the reset that produces it.
 */
describe("the invalid state a removal leaves behind", () => {
    function failOn(form: StubForm, key: string, message: string): void {
        form.submit();
        form.errors[key] = message;
    }

    const markersOf = (wrapper: ReturnType<typeof mountRepeater>["wrapper"], position: number) => {
        const item = items(wrapper)[position]!;

        return {
            fields: item.findAll('[data-slot="field"]').map((field) => field.attributes("data-invalid")),
            controls: item.findAll("input").map((control) => control.attributes("aria-invalid")),
        };
    };

    it("marks the row that genuinely failed, and only that row", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        // The positive control for everything below: the marking works at all.
        expect(markersOf(wrapper, 1).fields).toContain("true");
        expect(markersOf(wrapper, 1).controls).toContain("true");
        expect(markersOf(wrapper, 0).fields).toEqual([undefined, undefined]);
        expect(markersOf(wrapper, 0).controls).toEqual([undefined, undefined]);
    });

    it("leaves every surviving row unmarked once the failed row is removed", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }, { title: "C" }]));

        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        expect(items(wrapper)).toHaveLength(2);

        for (const position of [0, 1]) {
            expect(markersOf(wrapper, position).fields).toEqual([undefined, undefined]);
            expect(markersOf(wrapper, position).controls).toEqual([undefined, undefined]);
        }
    });

    it("keeps the field's own invalid treatment off its items", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        // The container IS invalid: it is carrying the removed row's notice, and
        // its own label should redden. That is the positive control for the
        // reset, which would otherwise pass on a container that never flagged.
        expect(wrapper.find('[data-slot="oriel-repeater"]').attributes("data-invalid")).toBe("true");

        // ...and the items list restores the ambient colour, so the container's
        // destructive text cannot be inherited by the rows inside it.
        expect(wrapper.find('[data-slot="oriel-repeater-items"]').classes()).toContain("text-foreground");
    });

    it("drops the removed row's keys from the error bag outright", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        form.submit();
        form.errors["items.1.title"] = "The title is required.";
        form.errors["items.1.email"] = "The email is invalid.";
        form.errors["items.0.title"] = "The title is too long.";
        await nextTick();

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        // A dead row's errors have no owner, so no matcher downstream can be
        // wrong about them. The surviving row's key is untouched.
        expect(Object.keys(form.errors)).toEqual(["items.0.title"]);
    });

    it("stops a concealed region's fold seeing an error whose row is gone", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        failOn(form, "items.1.email", "The email is invalid.");
        await nextTick();

        // The fold that marks a wizard step, a tab and a collapsed section. Before the removal it
        // must see the failure.
        expect(form.errorsFor("items")).toEqual(["The email is invalid."]);

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        // After it, there is nothing left in the bag to mark a step for. The
        // notice the reader can see lives on the field, not in the bag.
        expect(form.errorsFor("items")).toEqual([]);
    });

    it("still names the removed row, from the message captured as it went", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]));

        form.submit();
        form.errors["items.1.title"] = "The title is required.";
        form.errors["items.1.email"] = "The email is invalid.";
        await nextTick();

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        const field = fieldErrors(wrapper).join(" ");

        expect(field).toContain("Row 2 was removed");
        expect(field).toContain("The title is required.");
        expect(field).toContain("The email is invalid.");
        // ...and it says so with nothing left in the bag to read it back out of.
        expect(Object.keys(form.errors)).toEqual([]);
    });
});

/**
 * A field inside a repeater item shown or hidden by that item's own values. The server half
 * resolves a row's `$get('kind')` against its own row; these pin the renderer half: the collection
 * prefers the server's expanded node for rows that have one, and keeps doing so when a reactive
 * round trip brings a new one, the moment a conditional flips.
 */
describe("per-row shapes", () => {
    function conditionalItem(index: string, revealed: boolean): OrielNode {
        return {
            type: "repeater-item",
            children: [
                { type: "text-input", props: { name: `lines.${index}.description`, label: "Description" } },
                ...(revealed ? [{ type: "text-input", props: { name: `lines.${index}.hours`, label: "Hours" } }] : []),
            ],
        };
    }

    function conditionalRepeater(shapes: boolean[]): OrielNode {
        return {
            type: "repeater",
            props: { name: "lines", label: "Lines", addActionLabel: "Add" },
            children: shapes.map((revealed, index) => conditionalItem(String(index), revealed)),
            slots: { template: [conditionalItem("*", false)] },
        };
    }

    function labelsPerRow(wrapper: ReturnType<typeof mount>): string[][] {
        return wrapper
            .findAll('[data-slot="oriel-repeater-item"]')
            .map((row) => row.findAll("label").map((label) => label.text()));
    }

    it("renders ONE row's conditional field and not its sibling's", async () => {
        // The observed property: not that the field renders somewhere, but that it renders in the
        // row whose state revealed it, and in no other.
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: conditionalRepeater([false, true]) },
            global: { provide: { [orielFormKey as symbol]: stubForm() } },
        });

        await nextTick();

        const rows = labelsPerRow(wrapper);

        expect(rows).toHaveLength(2);
        expect(rows[0]).toEqual(["Description"]);
        expect(rows[1]).toEqual(["Description", "Hours"]);
    });

    it("takes a new shape from a reactive patch, which is when a conditional flips", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: conditionalRepeater([false, false]) },
            global: { provide: { [orielFormKey as symbol]: stubForm() } },
        });

        await nextTick();
        expect(labelsPerRow(wrapper)[1]).toEqual(["Description"]);

        // The reactive round trip patches this subtree, so at this layer it is a node prop change.
        await wrapper.setProps({ node: conditionalRepeater([false, true]) });
        await nextTick();

        const rows = labelsPerRow(wrapper);

        expect(rows[0]).toEqual(["Description"]);
        expect(rows[1]).toEqual(["Description", "Hours"]);
    });

    it("keeps what the reader typed when the shape changes under them", async () => {
        // Shapes only, never values: the client's rows stay the truth, because a
        // request in flight does not stop the reader typing.
        const form = stubForm();
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: conditionalRepeater([false, false]) },
            global: { provide: { [orielFormKey as symbol]: form } },
        });

        await nextTick();

        const first = wrapper.findAll("input")[0]!;
        await first.setValue("Consulting");

        await wrapper.setProps({ node: conditionalRepeater([true, false]) });
        await nextTick();

        expect((wrapper.findAll("input")[0]!.element as HTMLInputElement).value).toBe("Consulting");
        expect(labelsPerRow(wrapper)[0]).toEqual(["Description", "Hours"]);
    });

    it("leaves a row the response does not describe with the shape it has", async () => {
        // The client-added case, and why the template path stays: a row added with no
        // round trip has no expanded node until the first one happens.
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: conditionalRepeater([true, true]) },
            global: { provide: { [orielFormKey as symbol]: stubForm() } },
        });

        await nextTick();

        // A response that knows about one row only must not strip the second.
        await wrapper.setProps({ node: conditionalRepeater([true]) });
        await nextTick();

        const rows = labelsPerRow(wrapper);

        expect(rows).toHaveLength(2);
        expect(rows[1]).toEqual(["Description", "Hours"]);
    });
});

/**
 * The other half of why a per-row conditional could not flip: the request is never made unless the
 * form hears the child's name. A repeater's child writes into its row and the collection commits
 * the whole array, so the form would see only the array's name, and no repeater is itself live.
 * What is asserted is the name the form is told changed, which decides whether a round trip
 * happens.
 */
describe("a live field inside an item", () => {
    it("announces its OWN name to the form, not just the array's", async () => {
        const announced: string[] = [];
        const form = stubForm();
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: repeaterNode([{ title: "Ada" }]) },
            global: {
                provide: {
                    [orielFormKey as symbol]: {
                        ...form,
                        liveChanged: (name: string) => announced.push(name),
                    },
                },
            },
        });

        await nextTick();
        await wrapper.findAll("input")[0]!.setValue("Grace");

        expect(announced).toContain("items.0.title");
    });
});

/**
 * ADR-0158: a removal changes what every other row's siblings hold, so a server-computed option
 * state (disableOptionsWhenSelectedInSiblingRepeaterItems) would stay stale until the next pick.
 * When anything in the field is live, the removal asks the form for a hookless re-evaluation.
 */
describe("removing an item from a field holding a live field", () => {
    function liveTitles(rows: Array<Record<string, string>>): OrielNode {
        const node = repeaterNode(rows);
        const markLive = (item: OrielNode): void => {
            item.children![0]!.props!.live = true;
        };

        node.children!.forEach(markLive);
        node.slots!.template!.forEach(markLive);

        return node;
    }

    it("asks the form to re-evaluate once", async () => {
        const form = stubForm();
        let asked = 0;
        const { wrapper } = mountRepeater(liveTitles([{ title: "A" }, { title: "B" }]), { ...form, reevaluate: () => asked++ });

        await nextTick();
        await items(wrapper)[0]!.find('[aria-label="Remove item 1"]').trigger("click");

        expect(items(wrapper)).toHaveLength(1);
        expect(asked).toBe(1);
    });

    it("asks nothing when no field in it is live", async () => {
        const form = stubForm();
        let asked = 0;
        const { wrapper } = mountRepeater(repeaterNode([{ title: "A" }, { title: "B" }]), { ...form, reevaluate: () => asked++ });

        await nextTick();
        await items(wrapper)[0]!.find('[aria-label="Remove item 1"]').trigger("click");

        expect(items(wrapper)).toHaveLength(1);
        expect(asked).toBe(0);
    });
});

/**
 * The name a live() field in an added row is found under. The wire carries one expanded item per
 * row the server knew about plus the blank template, so an added row's field name was never
 * emitted, and the name-keyed live modifiers cannot find it without the template name.
 */
describe("template names for added rows", () => {
    it("replaces every index with the template wildcard", () => {
        expect(templateNameFor("lines.2.kind")).toBe("lines.*.kind");
        expect(templateNameFor("content.0.data.text")).toBe("content.*.data.text");
    });

    it("leaves a name with no index alone, and one already wildcarded", () => {
        expect(templateNameFor("email")).toBe("email");
        expect(templateNameFor("lines.*.kind")).toBe("lines.*.kind");
    });

    it("does not touch a trailing numeric segment, which is a VALUE not an index", () => {
        // `tags.1` is a compound field's child key, not an item path, so wildcarding it would ask
        // for a template that does not exist.
        expect(templateNameFor("tags.1")).toBe("tags.1");
    });
});

/**
 * A repeater is immune to the clone-aliasing a shallow copy causes in the builder: a repeater's
 * leaf write replaces at the row's top level, while a builder's walks into the shared `data`
 * object. Pinned so the immunity is a test, not a claim.
 */
describe("a duplicated item is its own item (ADR-0062 scope control)", () => {
    it("leaves the source row's value alone when the copy is edited", async () => {
        const node = repeaterNode([{ title: "A" }]);
        node.props!.cloneable = true;
        node.props!.translations = { ...(node.props!.translations as object), clone: "Duplicate item :position" };

        const { form, wrapper } = mountRepeater(node);

        await wrapper.find('[aria-label="Duplicate item 1"]').trigger("click");
        await nextTick();
        await items(wrapper)[1]!.findAll("input")[0]!.setValue("Edited copy");
        await nextTick();

        expect(form.state.items).toEqual([
            { title: "A", email: "" },
            { title: "Edited copy", email: "" },
        ]);
    });

    it("hands the form a payload that no later edit reaches into", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode([{ title: "A" }]));

        const submitted = form.state.items;

        await wrapper.findAll("input")[0]!.setValue("Changed after commit");
        await nextTick();

        // The array the form held before the edit must not be mutated in place: a payload changing
        // under a request in flight is the shallow commit to avoid.
        expect(submitted).toEqual([{ title: "A", email: "" }]);
    });

    /**
     * The immunity is structural. `addressOf()` resolves `items.0.meta` to the one-segment path
     * ['meta'], so a repeater's write always replaces at the row's top level whatever the value's
     * shape, while a builder's `content.0.data.text` resolves to ['data', 'text'] and descends
     * into the shared object. A repeater item's field can never carry more than one segment,
     * because `bindItemFields()` refuses a dotted name.
     *
     * So this covers a combination nothing else exercises (an object-valued KeyValue in a
     * duplicated row), pinning that the copy's map is independent of its source's. v5 nests a
     * KeyValue in a Repeater nowhere in its tests, demo or docs, so these assertions are the
     * contract.
     */
    it("keeps a nested object value its own when the row carrying it is duplicated", async () => {
        const node = repeaterNode([{ title: "A" }]);
        node.props!.cloneable = true;
        node.props!.translations = { ...(node.props!.translations as object), clone: "Duplicate item :position" };

        // The row grows an object-valued field, named at the item's own path.
        for (const [index, item] of [...(node.children ?? []), ...(node.slots?.template ?? [])].entries()) {
            item.children!.push({
                type: "key-value",
                props: {
                    name: `items.${index === 0 ? "0" : "*"}.meta`,
                    keyLabel: "Key",
                    valueLabel: "Value",
                    addActionLabel: "Add row",
                    translations: { remove: "Remove row", duplicate: "Keys must be unique." },
                    ...(index === 0 ? { default: { colour: "red" } } : {}),
                },
            });
        }

        const { form, wrapper } = mountRepeater(node);

        expect((form.state.items as Array<Record<string, unknown>>)[0]!.meta).toEqual({ colour: "red" });

        await wrapper.find('[aria-label="Duplicate item 1"]').trigger("click");
        await nextTick();

        // Editing the COPY's map must leave the source's alone.
        const copyValueInputs = items(wrapper)[1]!.findAll("input");

        await copyValueInputs[copyValueInputs.length - 1]!.setValue("blue");
        await nextTick();

        const rows = form.state.items as Array<Record<string, unknown>>;

        expect(rows[0]!.meta).toEqual({ colour: "red" });
        expect(rows[1]!.meta).toEqual({ colour: "blue" });
    });
});

/**
 * The item chrome. Every flag is true by default and reaches the wire only when turned off, so
 * each case ships beside the positive control that the default holds; otherwise "the class is
 * gone" would pass on a prop that stopped arriving.
 *
 * The computed geometry of the header case lives in the browser suite, where real CSS resolves;
 * here the class contract is what is assertable.
 */
describe("the item chrome (ADR-0063)", () => {
    it("draws the item header by default and removes it outright when told to", async () => {
        const { wrapper } = mountRepeater(repeaterNode([{ title: "A" }]));

        expect(wrapper.find('[data-slot="oriel-repeater-item-header"]').exists()).toBe(true);

        const headerless = repeaterNode([{ title: "A" }]);
        headerless.props!.itemHeaders = false;

        const { wrapper: without } = mountRepeater(headerless);

        expect(without.find('[data-slot="oriel-repeater-item-header"]').exists()).toBe(false);
        // And the heading goes with the row rather than surviving it bare.
        expect(without.find('[data-slot="oriel-repeater-item-label"]').exists()).toBe(false);
    });

    it("leaves a header-less item fully operable: its fields render, edit and submit", async () => {
        // The claim the guard rests on. Removing the chrome must not remove the
        // item's reason to exist, so this asserts the SUBMITTED state rather than
        // the DOM: chrome is not supposed to change what posts.
        const headerless = repeaterNode([{ title: "A" }]);
        headerless.props!.itemHeaders = false;

        const { form, wrapper } = mountRepeater(headerless);

        const inputs = wrapper.findAll("input");

        expect(inputs.length).toBe(2);

        await inputs[0]!.setValue("Edited without a header");
        await nextTick();

        expect(form.state.items).toEqual([{ title: "Edited without a header", email: "" }]);

        // The add control is outside the header, so it survives and still works.
        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");
        await nextTick();

        expect((form.state.items as unknown[]).length).toBe(2);
    });

    it("drops the content region's top padding with the header, since nothing is above it", () => {
        // The class that IS the spacing, the form this layer can assert. The browser suite asserts
        // the resolved pixels.
        const headerless = repeaterNode([{ title: "A" }]);
        headerless.props!.itemHeaders = false;

        const withHeader = mountRepeater(repeaterNode([{ title: "A" }])).wrapper;
        const without = mountRepeater(headerless).wrapper;

        expect(items(withHeader)[0]!.find(".flex.flex-col.gap-4").classes()).toContain("pt-4");
        expect(items(without)[0]!.find(".flex.flex-col.gap-4").classes()).not.toContain("pt-4");
    });

    it("truncates an item heading by default and stops when told to", () => {
        const plain = mountRepeater(repeaterNode([{ title: "A" }])).wrapper;

        expect(plain.find('[data-slot="oriel-repeater-item-label"]').classes()).toContain("truncate");

        const untruncated = repeaterNode([{ title: "A" }]);
        untruncated.props!.truncateLabel = false;

        expect(mountRepeater(untruncated).wrapper.find('[data-slot="oriel-repeater-item-label"]').classes())
            .not.toContain("truncate");
    });

    it("aligns the add control where the wire says, and at the start by default", () => {
        const wrapperOf = (alignment?: string) => {
            const node = repeaterNode([{ title: "A" }]);

            if (alignment !== undefined) {
                node.props!.addActionAlignment = alignment;
            }

            return mountRepeater(node).wrapper.find('[data-slot="oriel-repeater-add"]').element.parentElement;
        };

        expect(wrapperOf()?.className).toContain("justify-start");
        expect(wrapperOf("center")?.className).toContain("justify-center");
        expect(wrapperOf("end")?.className).toContain("justify-end");
    });
});

describe("simple mode (ADR-0064 D1)", () => {
    function simpleItemNode(index: string, value?: string, type = "text-input"): OrielNode {
        return {
            type: "repeater-item",
            children: [
                {
                    type,
                    props: {
                        name: `attendees.${index}`,
                        label: "Email address",
                        ...(value !== undefined ? { default: value } : {}),
                    },
                },
            ],
        };
    }

    function simpleNode(values: string[] = [], type = "text-input"): OrielNode {
        return {
            type: "repeater",
            props: {
                name: "attendees",
                label: "Attendees",
                simple: true,
                addActionLabel: "Add item",
                reorderable: true,
                translations: {
                    remove: "Remove item :position",
                    add_first: "No items yet.",
                    reorder: "Reorder item :position",
                    removed_item: "Row :position was removed after it failed validation.",
                },
            },
            ...(values.length > 0 ? { children: values.map((value, index) => simpleItemNode(String(index), value, type)) } : {}),
            slots: { template: [simpleItemNode("*", undefined, type)] },
        };
    }

    it("commits the FLAT list: bare scalars, no keyed rows", () => {
        const { form } = mountRepeater(simpleNode(["ada@example.com", "grace@example.com"]));

        // The submitted shape is the feature: what the form holds for this key is what the request
        // body will carry.
        expect(form.state["attendees"]).toEqual(["ada@example.com", "grace@example.com"]);
    });

    it("replaces the row wholesale when its field writes", async () => {
        const { form, wrapper } = mountRepeater(simpleNode(["ada@example.com", "grace@example.com"]));

        await items(wrapper)[0]!.find("input").setValue("lovelace@example.com");

        expect(form.state["attendees"]).toEqual(["lovelace@example.com", "grace@example.com"]);
    });

    it("instantiates an added row from the template and binds it at the BARE path", async () => {
        const { form, wrapper } = mountRepeater(simpleNode(["ada@example.com"]));

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");

        expect(items(wrapper)).toHaveLength(2);
        expect(form.state["attendees"]).toEqual(["ada@example.com", ""]);

        // Writing into the added row lands at ITS index and nowhere else, which
        // is the bare-name instantiation proven end to end: the template's
        // `attendees.*` became `attendees.1` and the write replaced row 1.
        await items(wrapper)[1]!.find("input").setValue("grace@example.com");

        expect(form.state["attendees"]).toEqual(["ada@example.com", "grace@example.com"]);
    });

    it("seeds an added row through the PER-TYPE resolver, not a hardcoded string", async () => {
        // A tags-input's empty value is [], and a mode that reinvented its seed path would hand it
        // "".
        const { form, wrapper } = mountRepeater(simpleNode([], "tags-input"));

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");

        expect(form.state["attendees"]).toEqual([[]]);
    });

    it("routes a bare error key to the row that occupied that index, across a reorder", async () => {
        const { form, wrapper } = mountRepeater(simpleNode(["a@x.test", "b@x.test", "c@x.test"]));

        form.submit();
        form.errors["attendees.1"] = "The email is invalid.";
        await nextTick();

        expect(items(wrapper)[1]!.text()).toContain("The email is invalid.");
        expect(items(wrapper)[0]!.text()).not.toContain("The email is invalid.");

        // b@x.test was submitted at index 1 and moves to the top; the message
        // travels with it. This is the failing-middle-row proof at unit level.
        await items(wrapper)[1]!.find('[aria-label="Reorder item 2"]').trigger("keydown", { key: "ArrowUp" });
        await nextTick();

        expect(items(wrapper)[0]!.text()).toContain("The email is invalid.");
        expect(items(wrapper)[1]!.text()).not.toContain("The email is invalid.");
    });

    it("surfaces a removed row's bare-key error at field level and drops the key", async () => {
        const { form, wrapper } = mountRepeater(simpleNode(["a@x.test", "b@x.test"]));

        form.submit();
        form.errors["attendees.1"] = "The email is invalid.";
        await nextTick();

        await items(wrapper)[1]!.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        const field = wrapper.find('[data-slot="oriel-repeater"]');

        expect(field.text()).toContain("Row 2 was removed");
        expect(field.text()).toContain("The email is invalid.");
        expect(form.errors["attendees.1"]).toBeUndefined();
    });

    it("draws no item header and keeps the field label sr-only as the accessible name", () => {
        const { wrapper } = mountRepeater(simpleNode(["a@x.test"]));

        expect(wrapper.find('[data-slot="oriel-repeater-item-header"]').exists()).toBe(false);

        const label = items(wrapper)[0]!.find('[data-slot="field-label"]');

        expect(label.text()).toContain("Email address");
        expect(label.classes()).toContain("sr-only");
    });
});

describe("table mode (ADR-0064 D2)", () => {
    function tableItemNode(index: string, defaults: Record<string, string> = {}, names: string[] = ["item", "amount"]): OrielNode {
        return {
            type: "repeater-item",
            children: names.map((name) => ({
                type: "text-input",
                props: {
                    name: `lines.${index}.${name}`,
                    label: name,
                    ...(defaults[name] !== undefined ? { default: defaults[name] } : {}),
                },
            })),
        };
    }

    function tableNode(
        rows: Array<Record<string, string>>,
        options: { columns?: Array<Record<string, unknown>>; rowNames?: string[][]; hidden?: boolean } = {},
    ): OrielNode {
        const columns = options.columns ?? [{ label: "Item" }, { label: "Amount" }];

        return {
            type: "repeater",
            props: {
                name: "lines",
                label: "Budget lines",
                tableColumns: columns,
                // What core emits for a table with no reorder, as reorder is on by default.
                reorderable: false,
                addActionLabel: "Add item",
                translations: {
                    remove: "Remove item :position",
                    add_first: "No items yet.",
                    removed_item: "Row :position was removed after it failed validation.",
                    actions_column: "Actions",
                },
            },
            children: rows.map((row, index) => {
                const item = tableItemNode(String(index), row, options.rowNames?.[index] ?? ["item", "amount"]);

                if (options.hidden === true) {
                    item.children = [
                        ...(item.children ?? []),
                        { type: "hidden", props: { name: `lines.${index}.kind`, default: "line" } },
                    ];
                }

                return item;
            }),
            slots: {
                template: [
                    (() => {
                        const item = tableItemNode("*");

                        if (options.hidden === true) {
                            item.children = [
                                ...(item.children ?? []),
                                { type: "hidden", props: { name: "lines.*.kind", default: "line" } },
                            ];
                        }

                        return item;
                    })(),
                ],
            },
        };
    }

    // ADR-0161 member 6. happy-dom evaluates no container query, so this pins the class contract
    // v5's repeater.css draws; the geometry at phone width is the playground browser test's.
    it("stacks each row as a card with its labels shown below the xl container width, and is a table from it up", () => {
        const { wrapper } = mountRepeater(tableNode([{ item: "Venue", amount: "1200" }]));
        const classes = (selector: string) => wrapper.find(selector).classes();

        expect(wrapper.find('[data-slot="oriel-repeater-table-wrap"]').classes()).toContain("@container");
        expect(classes('[data-slot="oriel-repeater-table"]')).toEqual(expect.arrayContaining(["block", "@xl:table"]));
        expect(classes('[data-slot="oriel-repeater-table"] thead')).toEqual(["hidden", "@xl:table-header-group"]);
        expect(classes('[data-slot="oriel-repeater-item"]')).toEqual(expect.arrayContaining(["grid", "@xl:table-row"]));
        expect(classes('[data-slot="oriel-repeater-cell"]')).toEqual(
            expect.arrayContaining(["block", "@xl:table-cell", "[&_[data-slot=field-label].sr-only]:not-sr-only!", "@xl:[&_[data-slot=field-label].sr-only]:sr-only!"]),
        );
        // The label the card shows is the one the table hides: still in the cell, sr-only at xl.
        expect(wrapper.find('[data-slot="oriel-repeater-cell"] [data-slot="field-label"]').classes()).toContain("sr-only");
    });

    // The cell's arbitrary variants reach every field-label below the cell, and a radio's option
    // labels are field-labels too: they must stay visible in the table, so only the field's own
    // (sr-only) label is shown on the card and hidden again at xl.
    it("shows and hides only the cell field's own label, never a radio's option labels", () => {
        const node = tableNode([{ item: "Venue" }], { rowNames: [["item"]] });
        node.children![0]!.children!.push({ type: "radio", props: { name: "lines.0.kind", label: "Kind", options: [{ value: "a", label: "Alpha" }] } });
        node.slots = { template: [{ type: "repeater-item", children: [...node.children![0]!.children!] }] };
        node.props!.tableColumns = [{ label: "Item" }, { label: "Kind" }];
        const { wrapper } = mountRepeater(node);

        const cells = wrapper.findAll('[data-slot="oriel-repeater-cell"]');
        const reached = cells.flatMap((cell) =>
            cell.classes().flatMap((name) => {
                const variant = /^(?:@xl:)?\[&_(.+)\]:(?:not-)?sr-only!$/.exec(name);

                return variant === null ? [] : Array.from(cell.element.querySelectorAll(variant[1]!.replaceAll("_", " "))).map((label) => label.textContent?.trim());
            }),
        );

        expect(reached).toContain("Kind");
        expect(reached).not.toContain("Alpha");
    });

    it("is submit-neutral: the committed payload matches the stacked rendering's exactly", () => {
        const rows = [
            { item: "Venue", amount: "1200" },
            { item: "Catering", amount: "800" },
        ];

        const stacked: OrielNode = { ...tableNode(rows) };
        delete (stacked.props as Record<string, unknown>)["tableColumns"];

        const { form: stackedForm } = mountRepeater(stacked);
        const { form: tabledForm } = mountRepeater(tableNode(rows));

        expect(tabledForm.state["lines"]).toEqual(stackedForm.state["lines"]);
        expect(tabledForm.state["lines"]).toEqual(rows);
    });

    it("keeps the header and empties exactly the cell whose field a condition removed", () => {
        // Row 1's `item` field is omitted from the wire, as a per-row conditional does. Name-keyed
        // pairing keeps `amount` under its own heading rather than shifting it left.
        const { wrapper } = mountRepeater(
            tableNode([{ item: "Venue", amount: "1200" }, { amount: "800" }], {
                rowNames: [
                    ["item", "amount"],
                    ["amount"],
                ],
            }),
        );

        expect(wrapper.findAll("th")).toHaveLength(3);

        const cellsOf = (row: number) =>
            wrapper.findAll("tbody tr")[row]!.findAll('[data-slot="oriel-repeater-cell"]');

        expect(cellsOf(0)).toHaveLength(2);
        expect(cellsOf(1)).toHaveLength(2);
        expect(cellsOf(1)[0]!.find("input").exists()).toBe(false);
        expect((cellsOf(1)[1]!.find("input").element as HTMLInputElement).value).toBe("800");
    });

    it("pairs a Hidden field with no column while its value still rides the payload", () => {
        const { form, wrapper } = mountRepeater(tableNode([{ item: "Venue", amount: "1200" }], { hidden: true }));

        // Two declared columns for two visible fields; the hidden field draws no cell and loses
        // nothing, where v5 silently drops a trailing Hidden from the DOM once the columns run
        // out.
        expect(wrapper.findAll("tbody tr")[0]!.findAll('[data-slot="oriel-repeater-cell"]')).toHaveLength(2);
        expect(form.state["lines"]).toEqual([{ item: "Venue", amount: "1200", kind: "line" }]);
    });

    it("drops the actions column when no row has a control for it, keeping the Hidden value in the row", () => {
        const node = tableNode([{ item: "Venue", amount: "1200" }], { hidden: true });
        node.props!.deletable = false;

        const { form, wrapper } = mountRepeater(node);

        expect(wrapper.findAll("th")).toHaveLength(2);
        expect(wrapper.findAll("tbody tr")[0]!.findAll("td")).toHaveLength(2);
        expect(wrapper.find('tbody input[type="hidden"]').exists()).toBe(true);
        expect(form.state["lines"]).toEqual([{ item: "Venue", amount: "1200", kind: "line" }]);

        // Positive control: the default table keeps it.
        expect(mountRepeater(tableNode([{ item: "Venue", amount: "1200" }])).wrapper.findAll("th")).toHaveLength(3);
    });

    it("draws the reorder column by default and carries the pair in it", () => {
        const node = tableNode([{ item: "Venue", amount: "1200" }, { item: "Food", amount: "300" }]);
        delete node.props!.reorderable;
        node.props!.reorderableWithButtons = true;

        const { wrapper } = mountRepeater(node);

        expect(wrapper.findAll("th")).toHaveLength(4);
        expect(wrapper.findAll("tbody tr")[0]!.findAll("td")[0]!.find("[data-oriel-repeater-move=down]").exists())
            .toBe(true);
    });

    // One vertical-align class per cell, and exactly one: `align-top` and `align-middle` have
    // equal specificity, so a leftover static default beside a bound override would resolve by
    // stylesheet order.
    it("resolves each column's vertical alignment onto its own cells, one class each", () => {
        const { wrapper } = mountRepeater(
            tableNode([{ item: "Venue", amount: "1200" }], {
                columns: [
                    { label: "Item", verticalAlignment: "center" },
                    { label: "Amount", verticalAlignment: "end" },
                ],
            }),
        );

        const cells = wrapper.findAll("tbody tr")[0]!.findAll('[data-slot="oriel-repeater-cell"]');

        expect(cells[0]!.classes()).toContain("align-middle");
        expect(cells[1]!.classes()).toContain("align-bottom");

        // The negative half: no cell carries two of them.
        for (const cell of cells) {
            expect(cell.classes().filter((name) => name.startsWith("align-"))).toHaveLength(1);
        }
    });

    it("falls back to align-top when a column declares no vertical alignment", () => {
        // The positive control for the omitted "start" default: a column with no verticalAlignment
        // key must paint what a table repeater without the prop paints.
        const { wrapper } = mountRepeater(tableNode([{ item: "Venue", amount: "1200" }]));

        for (const cell of wrapper.findAll("tbody tr")[0]!.findAll('[data-slot="oriel-repeater-cell"]')) {
            expect(cell.classes()).toContain("align-top");
            expect(cell.classes()).not.toContain("align-middle");
        }
    });

    it("leaves the header alone, because v5 reads this on the cell only", () => {
        // Not a coverage nicety: this is the one assertion that pins cell-only.
        // A verticalAlignment that leaked into headerAlignmentClass would still
        // pass both tests above.
        const { wrapper } = mountRepeater(
            tableNode([{ item: "Venue", amount: "1200" }], {
                columns: [{ label: "Item", verticalAlignment: "center" }, { label: "Amount" }],
            }),
        );

        for (const header of wrapper.findAll("th")) {
            expect(header.classes().filter((name) => name.startsWith("align-"))).toHaveLength(0);
        }
    });
});

/**
 * The identity the client carries, asserted in the payload the client would send, not the DOM the
 * server could produce either way.
 */
describe("repeater relationship identity", () => {
    function relationshipNode(keys: Array<number | undefined>): OrielNode {
        const node = repeaterNode(keys.map(() => ({})));

        node.children = (node.children ?? []).map((child, index) => {
            const key = keys[index];

            return key === undefined ? child : { ...child, props: { ...child.props, recordKey: key } };
        });

        return node;
    }

    it("submits each existing row's key under the reserved name, beside its values", () => {
        const { form } = mountRepeater(relationshipNode([7, 12]));

        expect(form.state["items"]).toEqual([
            { title: "", email: "", __key: 7 },
            { title: "", email: "", __key: 12 },
        ]);
    });

    it("submits no key at all for a repeater whose items carry none", () => {
        const { form } = mountRepeater(repeaterNode([{}, {}]));

        // The create marker is absence, so a plain repeater's body is unchanged by this feature.
        expect(form.state["items"]).toEqual([
            { title: "", email: "" },
            { title: "", email: "" },
        ]);
    });

    it("gives a newly added row no key, which is what marks it a create", async () => {
        const { form, wrapper } = mountRepeater(relationshipNode([7]));

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");

        const rows = form.state["items"] as Array<Record<string, unknown>>;

        expect(rows).toHaveLength(2);
        expect(rows[0]!["__key"]).toBe(7);
        expect(rows[1]).not.toHaveProperty("__key");
    });

    it("DROPS the key when a row is cloned, so the copy is a new record", () => {
        const { form, wrapper } = mountRepeater(relationshipNode([7, 12]));
        const component = wrapper.findComponent({ name: "OrielRepeater" });

        (component.vm as unknown as { duplicateItem: (position: number) => void }).duplicateItem(0);

        const rows = form.state["items"] as Array<Record<string, unknown>>;

        // Three rows, and only the two originals claim anything. A clone that
        // kept its source's key would make two rows claim one record, and the
        // second would overwrite the first.
        expect(rows).toHaveLength(3);
        expect(rows[0]!["__key"]).toBe(7);
        expect(rows[1]).not.toHaveProperty("__key");
        expect(rows[2]!["__key"]).toBe(12);
    });

    it("lifts a prefilled row's key onto its item, so a clone of it claims nothing", () => {
        // A prefilled modal: the subtree was expanded with no record, so the rows, keys included,
        // arrive through the form state.
        const form = stubForm();
        form.state["items"] = [
            { title: "Alpha", email: "", __key: 7 },
            { title: "Beta", email: "", __key: 12 },
        ];
        const { wrapper } = mountRepeater(repeaterNode([]), form);
        const component = wrapper.findComponent({ name: "OrielRepeater" });

        (component.vm as unknown as { duplicateItem: (position: number) => void }).duplicateItem(0);

        const rows = form.state["items"] as Array<Record<string, unknown>>;

        expect(rows).toHaveLength(3);
        expect(rows[0]!["__key"]).toBe(7);
        expect(rows[1]).toEqual({ title: "Alpha", email: "" });
        expect(rows[2]!["__key"]).toBe(12);
    });

    it("keeps the wire's keys when the form's own seed already holds the rows without them", () => {
        // The real form seeds a repeater's rows from its expanded items, keyless, before the field
        // mounts, so the field adopts them; the claims must survive that adoption into the next
        // body the field commits.
        const form = stubForm();
        form.state["items"] = [
            { title: "", email: "" },
            { title: "", email: "" },
        ];

        const { wrapper } = mountRepeater(relationshipNode([7, 12]), form);

        (wrapper.findComponent({ name: "OrielRepeater" }).vm as unknown as { move: (from: number, to: number) => void }).move(0, 1);

        expect(form.state["items"]).toEqual([
            { title: "", email: "", __key: 12 },
            { title: "", email: "", __key: 7 },
        ]);
    });

    it("keeps each key with its own row through a reorder", () => {
        const { form, wrapper } = mountRepeater(relationshipNode([7, 12]));
        const component = wrapper.findComponent({ name: "OrielRepeater" });

        (component.vm as unknown as { move: (from: number, to: number) => void }).move(0, 1);

        const rows = form.state["items"] as Array<Record<string, unknown>>;

        expect(rows.map((row) => row["__key"])).toEqual([12, 7]);
    });

    it("drops a removed row's key with the row", () => {
        const { form, wrapper } = mountRepeater(relationshipNode([7, 12]));
        const component = wrapper.findComponent({ name: "OrielRepeater" });

        (component.vm as unknown as { removeItem: (position: number) => void }).removeItem(0);

        expect((form.state["items"] as Array<Record<string, unknown>>).map((row) => row["__key"])).toEqual([12]);
    });
});

describe("the item-container flags", () => {
    const flagged = (props: Record<string, unknown>, rows: Array<Record<string, string>> = [{ title: "A" }, { title: "B" }, { title: "C" }]) => {
        const node = repeaterNode(rows);
        delete node.props!.reorderable;
        node.props = { ...node.props, ...props };
        node.props.translations = {
            ...(node.props.translations as Record<string, string>),
            move_up: "Move item :position up",
            move_down: "Move item :position down",
        };

        return node;
    };

    const titles = (form: StubForm) => (form.state.items as Array<{ title: string }>).map((row) => row.title);

    it("draws the grip when the wire says nothing, reorder being on by default, and none under reorderable: false", () => {
        const on = mountRepeater(flagged({})).wrapper;
        const off = mountRepeater(flagged({ reorderable: false })).wrapper;

        expect(on.findAll("[data-oriel-repeater-grip]")).toHaveLength(3);
        expect(off.findAll("[data-oriel-repeater-grip]")).toHaveLength(0);
        expect(off.find('[data-slot="oriel-item-reorder"]').exists()).toBe(false);
    });

    it("adds an up and a down button per item under reorderableWithButtons, the ends disabled", () => {
        const { wrapper } = mountRepeater(flagged({ reorderableWithButtons: true }));

        const up = wrapper.findAll("[data-oriel-repeater-move=up]");
        const down = wrapper.findAll("[data-oriel-repeater-move=down]");

        expect(up.map((button) => button.attributes("aria-label"))).toEqual([
            "Move item 1 up",
            "Move item 2 up",
            "Move item 3 up",
        ]);
        expect(up.map((button) => button.attributes("disabled") !== undefined)).toEqual([true, false, false]);
        expect(down.map((button) => button.attributes("disabled") !== undefined)).toEqual([false, false, true]);
        // The grip stays: the pair adds to drag and drop rather than replacing it.
        expect(wrapper.findAll("[data-oriel-repeater-grip]")).toHaveLength(3);
    });

    it("moves an item with the buttons, keeping focus on the pressed button and handing it over at the end", async () => {
        const { form, wrapper } = mountRepeater(flagged({ reorderableWithButtons: true }), stubForm(), {
            attachTo: document.body,
        });

        const downOf = (position: number) => items(wrapper)[position]!.find("[data-oriel-repeater-move=down]");
        const upOf = (position: number) => items(wrapper)[position]!.find("[data-oriel-repeater-move=up]");

        (downOf(0).element as HTMLElement).focus();
        await downOf(0).trigger("click");
        await flushAll();

        expect(titles(form)).toEqual(["B", "A", "C"]);
        expect(document.activeElement).toBe(downOf(1).element);

        await downOf(1).trigger("click");
        await flushAll();

        expect(titles(form)).toEqual(["B", "C", "A"]);
        // Down is now disabled on the last item, so focus goes to its partner rather than the body.
        expect(document.activeElement).toBe(upOf(2).element);

        wrapper.unmount();
    });

    it("keeps a keyboard path with drag and drop off: the buttons, and no grip", async () => {
        const { form, wrapper } = mountRepeater(
            flagged({ reorderableWithButtons: true, reorderableWithDragAndDrop: false }),
        );

        expect(wrapper.findAll("[data-oriel-repeater-grip]")).toHaveLength(0);
        expect(wrapper.findAll("[data-oriel-repeater-move=up]")).toHaveLength(3);

        await items(wrapper)[2]!.find("[data-oriel-repeater-move=up]").trigger("click");
        await nextTick();

        expect(titles(form)).toEqual(["A", "C", "B"]);
    });

    it("draws no duplicate under addable: false even if the wire still says cloneable", () => {
        expect(mountRepeater(flagged({ cloneable: true })).wrapper.findAll('[aria-label^="Duplicate item"]')).toHaveLength(3);
        expect(mountRepeater(flagged({ cloneable: true, addable: false })).wrapper.findAll('[aria-label^="Duplicate item"]'))
            .toHaveLength(0);
    });

    it("hides the add control under addable: false and draws it by default", () => {
        expect(mountRepeater(flagged({})).wrapper.find('[data-slot="oriel-repeater-add"]').exists()).toBe(true);
        expect(mountRepeater(flagged({ addable: false })).wrapper.find('[data-slot="oriel-repeater-add"]').exists())
            .toBe(false);
    });

    it("hides every remove control under deletable: false and draws them by default", () => {
        expect(mountRepeater(flagged({})).wrapper.findAll('[aria-label^="Remove item"]')).toHaveLength(3);
        expect(mountRepeater(flagged({ deletable: false })).wrapper.findAll('[aria-label^="Remove item"]'))
            .toHaveLength(0);
    });

    it("locks every reorder path on a disabled field, where it used to stay live", async () => {
        const { form, wrapper } = mountRepeater(flagged({ reorderableWithButtons: true, disabled: true }));

        const grip = items(wrapper)[1]!.find("[data-oriel-repeater-grip]");

        expect(grip.attributes("disabled")).toBeDefined();
        expect(wrapper.findAll("[data-oriel-repeater-move]").every((button) => button.attributes("disabled") !== undefined))
            .toBe(true);

        // Dispatched on the element itself: Vue Test Utils' trigger() skips a disabled element, so
        // it would never reach the handler and the assertion below would pass on anything.
        grip.element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
        await nextTick();

        expect(form.state.items).toEqual([
            { title: "A", email: "" },
            { title: "B", email: "" },
            { title: "C", email: "" },
        ]);

        // Positive control: the same dispatch moves the row on an enabled field.
        const enabled = mountRepeater(flagged({}));

        items(enabled.wrapper)[1]!.find("[data-oriel-repeater-grip]").element
            .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
        await nextTick();

        expect(titles(enabled.form)).toEqual(["B", "A", "C"]);
    });

    it("refuses a move and a drag order on a disabled field at the collection, which every path goes through", async () => {
        const { form, wrapper } = mountRepeater(flagged({ disabled: true }));
        const vm = wrapper.findComponent({ name: "OrielRepeater" }).vm as unknown as {
            move: (from: number, to: number) => void;
            applyOrder: (sequence: readonly number[]) => void;
        };
        const ids = items(wrapper).map((item) => Number(item.attributes("data-item-id")));

        vm.move(0, 2);
        vm.applyOrder([...ids].reverse());
        await nextTick();

        expect(titles(form)).toEqual(["A", "B", "C"]);

        // Positive control: the same calls reorder an enabled field.
        const enabled = mountRepeater(flagged({}));
        const enabledVm = enabled.wrapper.findComponent({ name: "OrielRepeater" }).vm as unknown as typeof vm;

        enabledVm.move(0, 2);
        await nextTick();

        expect(titles(enabled.form)).toEqual(["B", "C", "A"]);
    });

    it("draws no remove control in simple mode under deletable: false, and one per row by default", () => {
        const simpleNode = (props: Record<string, unknown>) => {
            const node = flagged({ simple: true, ...props });
            node.children = ["x", "y"].map((value, index) => ({
                type: "repeater-item",
                children: [{ type: "text-input", props: { name: `items.${index}`, label: "Tag", default: value } }],
            }));
            node.slots = { template: [{ type: "repeater-item", children: [{ type: "text-input", props: { name: "items.*", label: "Tag" } }] }] };

            return node;
        };

        expect(mountRepeater(simpleNode({})).wrapper.findAll('[aria-label^="Remove item"]')).toHaveLength(2);
        expect(mountRepeater(simpleNode({ deletable: false })).wrapper.findAll('[aria-label^="Remove item"]')).toHaveLength(0);
    });

    it("places the pair inline in simple mode", () => {
        const node = flagged({ reorderableWithButtons: true, simple: true });
        node.children = ["x", "y"].map((value, index) => ({
            type: "repeater-item",
            children: [{ type: "text-input", props: { name: `items.${index}`, label: "Tag", default: value } }],
        }));
        node.slots = { template: [{ type: "repeater-item", children: [{ type: "text-input", props: { name: "items.*", label: "Tag" } }] }] };

        const { wrapper } = mountRepeater(node);

        const first = items(wrapper)[0]!;

        expect(first.find("[data-oriel-repeater-move=up]").exists()).toBe(true);
        expect(first.find('[data-slot="oriel-repeater-item-header"]').exists()).toBe(false);
    });
});

async function flushAll(): Promise<void> {
    await nextTick();
    await nextTick();
}
