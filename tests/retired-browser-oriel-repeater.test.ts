import { flushPromises, mount } from "@vue/test-utils";
import Sortable from "sortablejs";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({
    useForm: () => ({
        processing: false,
        errors: {},
        transform: () => ({}),
        setValidationTimeout: () => ({}),
    }),
    usePage: () => ({ props: {} }),
    router: { visit: vi.fn(), get: vi.fn() },
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

afterEach(() => {
    document.body.innerHTML = "";
});

function item(index: string): OrielNode {
    return { type: "repeater-item", children: [{ type: "text-input", props: { name: `checklist_items.${index}.body`, label: "Body" } }] };
}

function repeater(rows: number): OrielNode {
    return {
        type: "repeater",
        props: {
            name: "checklist_items",
            label: "Checklist",
            addActionLabel: "Add item",
            reorderable: true,
            translations: { remove: "Remove item :position", add_first: "No items yet.", reorder: "Reorder item :position" },
        },
        children: Array.from({ length: rows }, (_, index) => item(String(index))),
        slots: { template: [item("*")] },
    };
}

const list = (wrapper: ReturnType<typeof mount>) => wrapper.find('[data-slot="oriel-repeater-items"]');

describe("the repeater's drag binding follows its list element", () => {
    /** OrielRepeaterTest "still binds the drag after the list has been emptied and refilled". */
    it("binds the drag again after the list was emptied and refilled", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: repeater(1) }, attachTo: document.body });
        await flushPromises();

        expect(Sortable.get(list(wrapper).element as HTMLElement)).toBeTruthy();

        await wrapper.get('[aria-label="Remove item 1"]').trigger("click");
        await flushPromises();
        expect(wrapper.find('[data-slot="oriel-repeater-empty"]').exists()).toBe(true);
        expect(list(wrapper).exists()).toBe(false);

        await wrapper.get('[data-slot="oriel-repeater-add"]').trigger("click");
        await wrapper.get('[data-slot="oriel-repeater-add"]').trigger("click");
        await flushPromises();

        expect(wrapper.findAll('[data-slot="oriel-repeater-item"]')).toHaveLength(2);
        expect(Sortable.get(list(wrapper).element as HTMLElement)).toBeTruthy();
        expect(Sortable.get(wrapper.get('[data-oriel-repeater="checklist_items"]').element as HTMLElement)).toBeFalsy();
    });

    /** OrielRepeaterTest "grows, routes an error, and persists a repeater inside a relation manager modal", its drag half. */
    it("binds the drag once a repeater that opened empty gains rows", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: repeater(0) }, attachTo: document.body });
        await flushPromises();

        expect(wrapper.find('[data-slot="oriel-repeater-empty"]').exists()).toBe(true);

        await wrapper.get('[data-slot="oriel-repeater-add"]').trigger("click");
        await wrapper.get('[data-slot="oriel-repeater-add"]').trigger("click");
        await flushPromises();

        expect(Sortable.get(list(wrapper).element as HTMLElement)).toBeTruthy();
    });
});
