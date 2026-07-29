import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { reactive } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { orielFormKey, type OrielFormContext } from "@/composables/orielForm";
import type { OrielNode } from "@/protocol";

/**
 * ADR-0043 amendment 4: a verdict whose evidence changed has no standing, so
 * editing a field DELETES its error keys from the bag rather than suppressing
 * their display over a bag that still holds them.
 *
 * The defect this closes was a TRANSIENT, which is why every case here asserts
 * across `submit()` as well as before it. The suppression this replaces was
 * reset when the request LEFT while the bag was only cleared when it LANDED, so
 * a corrected field re-painted its invalid treatment for the whole round trip
 * and every assertion that ran after the response passed on the live defect
 * (rule 11). `submit()` on the stub runs exactly the before-submit callbacks a
 * real submit runs, and nothing else, so what these tests observe after calling
 * it IS the state the reader sees while the request is in flight.
 */

interface StubForm extends OrielFormContext {
    errors: Record<string, string>;
    state: Record<string, unknown>;
    /** Runs the registered before-submit callbacks, which is all a submit's START does. */
    submit: () => void;
}

function stubForm(errors: Record<string, string> = {}): StubForm {
    const state: Record<string, unknown> = {};
    const bag = reactive<Record<string, string>>({ ...errors });
    const beforeSubmit: Array<() => void> = [];

    const keysUnder = (name: string) =>
        Object.keys(bag).filter((key) => key === name || key.startsWith(`${name}.`));

    return {
        errors: bag,
        state,
        submit: () => beforeSubmit.forEach((callback) => callback()),
        value: (name) => state[name],
        setValue: (name, value) => {
            state[name] = value;
        },
        errorFor: (name) => bag[name],
        errorsFor: (name) => keysUnder(name).map((key) => bag[key]!),
        errorKeysFor: (name) => keysUnder(name),
        clearErrors: (keys) => {
            for (const key of keys) {
                delete bag[key];
            }
        },
        validate: () => undefined,
        validateOnly: () => undefined,
        onBeforeSubmit: (callback) => beforeSubmit.push(callback),
    };
}

function mountNode(node: OrielNode, form: StubForm) {
    return mount(OrielNodeRenderer, {
        props: { node },
        global: { provide: { [orielFormKey as symbol]: form } },
    });
}

const textInput = (name: string, label: string): OrielNode => ({
    type: "text-input",
    props: { name, label },
});

const invalidInputs = (wrapper: ReturnType<typeof mountNode>) =>
    wrapper.findAll("input[aria-invalid]").length;

describe("retire-on-edit, the shared machinery", () => {
    it("retires a plain field's verdict when its value changes, and keeps it retired across the submit", async () => {
        const form = stubForm({ name: "The name field is required." });
        const wrapper = mountNode(textInput("name", "Name"), form);

        expect(invalidInputs(wrapper)).toBe(1);

        await wrapper.find("input").setValue("Corrected");

        expect(Object.keys(form.errors)).toEqual([]);
        expect(invalidInputs(wrapper)).toBe(0);

        // The window itself: the request has left and the response has not landed.
        form.submit();
        await wrapper.vm.$nextTick();

        expect(invalidInputs(wrapper)).toBe(0);
    });

    it("leaves an UNCORRECTED field marked through the same window", async () => {
        const form = stubForm({ name: "required", status: "required" });
        const wrapper = mountNode(
            { type: "stack", children: [textInput("name", "Name"), textInput("status", "Status")] },
            form,
        );

        await wrapper.findAll("input")[0]!.setValue("Corrected");

        expect(Object.keys(form.errors)).toEqual(["status"]);

        form.submit();
        await wrapper.vm.$nextTick();

        expect(invalidInputs(wrapper)).toBe(1);
        expect(wrapper.findAll("input")[1]!.attributes("aria-invalid")).toBe("true");
    });

    it("retires a compound field's aggregated CHILD keys with it, and nothing outside its name", async () => {
        const form = stubForm({
            stack: "The stack field is invalid.",
            "stack.1": "The stack.1 field is invalid.",
            stackless: "unrelated",
        });
        const wrapper = mountNode(
            {
                type: "checkbox-list",
                props: {
                    name: "stack",
                    label: "Stack",
                    options: [
                        { value: "vue", label: "Vue" },
                        { value: "laravel", label: "Laravel" },
                    ],
                },
            },
            form,
        );

        await wrapper.find("button[role='checkbox']").trigger("click");

        expect(Object.keys(form.errors)).toEqual(["stackless"]);
    });
});

const repeaterItem = (index: string): OrielNode => ({
    type: "repeater-item",
    children: [textInput(`items.${index}.title`, "Title")],
});

const repeaterNode = (rows: number): OrielNode => ({
    type: "repeater",
    props: {
        name: "items",
        label: "Items",
        addActionLabel: "Add item",
        reorderable: true,
        translations: { remove: "Remove item :position", add_first: "No items yet.", reorder: "Reorder item :position" },
    },
    children: Array.from({ length: rows }, (_, index) => repeaterItem(String(index))),
    slots: { template: [repeaterItem("*")] },
});

describe("retire-on-edit inside an item collection", () => {
    it("retires only the edited row's key, and the surviving row stays marked across the submit", async () => {
        const form = stubForm({ "items.0.title": "row one", "items.1.title": "row two" });
        const wrapper = mountNode(repeaterNode(2), form);

        // The snapshot that makes an index-keyed error routable at all.
        form.submit();
        await wrapper.vm.$nextTick();

        expect(invalidInputs(wrapper)).toBe(2);

        await wrapper.findAll("input")[0]!.setValue("Corrected");

        expect(Object.keys(form.errors)).toEqual(["items.1.title"]);
        expect(invalidInputs(wrapper)).toBe(1);

        form.submit();
        await wrapper.vm.$nextTick();

        expect(invalidInputs(wrapper)).toBe(1);
        expect(wrapper.findAll("input")[1]!.attributes("aria-invalid")).toBe("true");
    });

    it("does not retire an item's keys when the ARRAY is what changed", async () => {
        const form = stubForm({ "items.0.title": "row one", "items.1.title": "row two" });
        const wrapper = mountNode(repeaterNode(2), form);

        form.submit();
        await wrapper.vm.$nextTick();

        // A reorder writes the whole array through the collection's own field
        // binding. That write is bookkeeping for verdicts other owners hold, not
        // evidence about any of them, so every key survives it.
        await wrapper.findAll("[data-oriel-repeater-grip]")[0]!.trigger("keydown", { key: "ArrowDown" });

        expect(Object.keys(form.errors).sort()).toEqual(["items.0.title", "items.1.title"]);
    });
});

const builderBlock = (index: string): OrielNode => ({
    type: "builder-item",
    props: { blockType: "heading" },
    children: [textInput(`content.${index}.data.text`, "Text")],
});

describe("retire-on-edit inside a typed item collection", () => {
    it("retires a builder block's deeper key on the block's own edit", async () => {
        const form = stubForm({ "content.0.data.text": "block one", "content.1.data.text": "block two" });
        const wrapper = mountNode(
            {
                type: "builder",
                props: {
                    name: "content",
                    label: "Blocks",
                    addActionLabel: "Add block",
                    translations: {
                        remove: "Remove block :position",
                        add_first: "No blocks yet.",
                        reorder: "Reorder block :position",
                    },
                },
                children: [builderBlock("0"), builderBlock("1")],
                slots: { template: [builderBlock("*")] },
            },
            form,
        );

        form.submit();
        await wrapper.vm.$nextTick();

        expect(invalidInputs(wrapper)).toBe(2);

        await wrapper.findAll("input")[0]!.setValue("Corrected");

        expect(Object.keys(form.errors)).toEqual(["content.1.data.text"]);

        form.submit();
        await wrapper.vm.$nextTick();

        expect(invalidInputs(wrapper)).toBe(1);
    });
});
