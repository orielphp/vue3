import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { nextTick } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { orielFormKey, type OrielFormContext } from "@/composables/orielForm";
import type { OrielNode } from "@/protocol";

// deleteAction(), cloneAction() and addAction() confirmations: a control with one asks first and
// writes only on confirm; a control without one writes at once (the positive control).

function itemNode(index: string, title = ""): OrielNode {
    return {
        type: "repeater-item",
        children: [{ type: "text-input", props: { name: `items.${index}.title`, label: "Title", ...(title !== "" ? { default: title } : {}) } }],
    };
}

function repeaterNode(extra: Record<string, unknown> = {}): OrielNode {
    return {
        type: "repeater",
        props: {
            name: "items",
            label: "Items",
            addActionLabel: "Add item",
            cloneable: true,
            translations: { remove: "Remove item :position", clone: "Duplicate item :position", add_first: "No items yet." },
            ...extra,
        },
        children: [itemNode("0", "A"), itemNode("1", "B")],
        slots: { template: [itemNode("*")] },
    };
}

function stubForm(): OrielFormContext & { state: Record<string, unknown> } {
    const state: Record<string, unknown> = {};

    return {
        state,
        value: (name) => state[name],
        setValue: (name, value) => {
            state[name] = value;
        },
        errorFor: () => undefined,
        errorsFor: () => [],
        setErrors: () => {},
        errorKeysFor: () => [],
        clearErrors: () => {},
        validate: () => undefined,
        validateOnly: () => undefined,
        onBeforeSubmit: () => {},
    };
}

function mountRepeater(node: OrielNode) {
    const form = stubForm();
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body, global: { provide: { [orielFormKey as symbol]: form } } });

    return { form, wrapper };
}

const confirmButton = () => [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Remove");

afterEach(() => {
    document.body.innerHTML = "";
});

describe("item control confirmations", () => {
    it("asks before removing an item and removes it only on confirm", async () => {
        const { form, wrapper } = mountRepeater(
            repeaterNode({ deleteConfirmation: { heading: "Remove this member?", submitLabel: "Remove", cancelLabel: "Keep", color: "danger" } }),
        );

        await wrapper.find('[aria-label="Remove item 1"]').trigger("click");
        await nextTick();

        expect(document.body.textContent).toContain("Remove this member?");
        expect(form.state.items).toHaveLength(2);

        confirmButton()!.click();
        await nextTick();

        expect(form.state.items).toEqual([{ title: "B" }]);
    });

    it("fills a heading defaulted to the control's label with the item's position and draws its glyph (ADR-0163)", async () => {
        const { wrapper } = mountRepeater(
            repeaterNode({
                deleteConfirmation: { heading: "Remove item :position", description: "Are you sure you would like to do this?", submitLabel: "Confirm", icon: "triangle-alert", color: "danger" },
            }),
        );

        await wrapper.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        expect(document.body.querySelector('[data-slot="alert-dialog-title"]')?.textContent).toBe("Remove item 2");
        expect(document.body.querySelector('[data-slot="modal-icon"]')).not.toBeNull();
    });

    it("removes at once without a confirmation", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode());

        await wrapper.find('[aria-label="Remove item 1"]').trigger("click");

        expect(form.state.items).toEqual([{ title: "B" }]);
        expect(document.body.textContent).not.toContain("Are you sure?");
    });

    it("asks before duplicating and before adding, each with its own chrome", async () => {
        const { form, wrapper } = mountRepeater(repeaterNode({ cloneConfirmation: { heading: "Copy it?" }, addConfirmation: { heading: "Add one?" } }));

        await wrapper.find('[aria-label="Duplicate item 1"]').trigger("click");
        await nextTick();
        expect(document.body.textContent).toContain("Copy it?");
        expect(form.state.items).toHaveLength(2);

        [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Confirm")!.click();
        await nextTick();
        expect(form.state.items).toHaveLength(3);

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");
        await nextTick();
        expect(document.body.textContent).toContain("Add one?");
        expect(form.state.items).toHaveLength(3);
    });

    it("asks before removing a builder block", async () => {
        const block = (index: string, text: string): OrielNode => ({
            type: "builder-item",
            props: { blockType: "heading", label: "Heading" },
            children: [{ type: "text-input", props: { name: `content.${index}.data.text`, label: "Text", default: text } }],
        });
        const node: OrielNode = {
            type: "builder",
            props: {
                name: "content",
                label: "Page content",
                addActionLabel: "Add block",
                translations: { remove: "Remove block :position", add_first: "No blocks yet.", item_position: "Block :position" },
                deleteConfirmation: { heading: "Remove this block?", submitLabel: "Remove" },
            },
            children: [block("0", "Hello")],
            slots: { template: [block("*", "")] },
        };
        const { form, wrapper } = mountRepeater(node);

        await wrapper.find('[aria-label="Remove block 1"]').trigger("click");
        await nextTick();

        expect(document.body.textContent).toContain("Remove this block?");
        expect(form.state.content).toHaveLength(1);

        confirmButton()!.click();
        await nextTick();

        expect(form.state.content).toEqual([]);
    });
});
