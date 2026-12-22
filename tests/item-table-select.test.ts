import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, inject, nextTick, reactive } from "vue";
import { orielTableSelectKey } from "@/composables/orielTableSelect";

/**
 * A ModalTableSelect outside a list holds the table node it was drawn from, and the page's current
 * table of that id is what draws. Inside one, the node names where to post for it instead
 * (item-table-post.test.ts).
 */
const page = vi.hoisted(() => ({ props: {} as Record<string, unknown> }));

vi.mock("@inertiajs/vue3", () => ({ usePage: () => page, http: { getClient: () => ({ request: () => new Promise(() => {}) }) } }));

import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import OrielTableSelect from "@/components/select/OrielTableSelect.vue";
import type { OrielNode } from "@/protocol";
import { makeStubFormContext, withForm } from "./oriel-form-context";

// The table is another family's: what matters is the node it is handed, and the pick it reports.
const stubTable = defineComponent({
    props: { node: { type: Object, required: true } },
    setup() {
        return { context: inject(orielTableSelectKey)! };
    },
    template: `<div><span data-rows>{{ node.props.rows?.length ?? "withheld" }}</span><button data-pick @click="context.changed(['7'], new Map([['7', 'Seven']]))">pick</button></div>`,
});

const rowsOf = { global: { stubs: { OrielNodeRenderer: stubTable } } };

const table = (extra: Record<string, unknown>) => ({ type: "table", props: { id: "lines-category-id-table-select", ...extra } });

describe("a ModalTableSelect drawn from a row's node", () => {
    it("draws the page's table of the same id once it arrives", async () => {
        const state = reactive({ envelope: { schema: { type: "stack", children: [table({ withheld: "load" })] } } });
        page.props = state;

        const wrapper = mount(OrielTableSelect, {
            attachTo: document.body,
            ...rowsOf,
            props: {
                action: { type: "action", props: { label: "Select", modal: {} }, slots: { "modal-content": [table({ withheld: "load" })] } },
                values: [],
                labelFor: String,
            },
        });

        await wrapper.find("[data-oriel-table-select-trigger]").trigger("click");
        await nextTick();
        expect(document.querySelector("[data-rows]")!.textContent).toBe("withheld");

        state.envelope = { schema: { type: "stack", children: [table({ rows: [{}, {}] })] } };
        await nextTick();
        await nextTick();
        expect(document.querySelector("[data-rows]")!.textContent).toBe("2");

        wrapper.unmount();
    });

    // The slide-over covers the list, so only the server or a script can move or drop a row under it.
    const select = (index: string): OrielNode => ({
        type: "select",
        props: { name: `lines.${index}.category_id`, label: "Category" },
        slots: { "select-action": [{ type: "action", props: { label: "Select", modal: {} }, slots: { "modal-content": [] } }] },
    });
    const item = (index: string): OrielNode => ({ type: "repeater-item", children: [select(index)] });
    const repeater: OrielNode = {
        type: "repeater",
        props: {
            name: "lines",
            reorderable: true,
            reorderableWithButtons: true,
            translations: { remove: "Remove :position", reorder: "Reorder :position", move_up: "Up :position", move_down: "Down :position" },
        },
        children: [item("0"), item("1")],
        slots: { template: [item("*")] },
    };

    async function openFirst() {
        page.props = {};
        const { context, values } = makeStubFormContext({ lines: [{ note: "a" }, { note: "b" }] });
        const wrapper = mount(OrielNodeRenderer, { props: { node: repeater }, ...withForm(context, { attachTo: document.body }) });

        await wrapper.find("[data-oriel-table-select-trigger]").trigger("click");
        await nextTick();

        return { wrapper, values, picker: wrapper.findAllComponents(OrielTableSelect)[0]! };
    }

    it("writes the pick into the row that opened it, wherever a reorder has moved it", async () => {
        const { wrapper, values, picker } = await openFirst();

        await wrapper.find("[data-oriel-repeater-move=down]").trigger("click");
        await nextTick();
        picker.vm.$emit("pick", ["7"], new Map([["7", "Seven"]]));
        await nextTick();

        expect(values.lines).toEqual([{ note: "b" }, { note: "a", category_id: "7" }]);
        wrapper.unmount();
    });

    it("closes with its row when the row is removed, and writes nothing", async () => {
        const { wrapper, values } = await openFirst();

        await wrapper.find('[aria-label="Remove 1"]').trigger("click");
        await nextTick();
        await nextTick();

        expect(document.querySelectorAll("[data-oriel-table-select-modal]")).toHaveLength(0);
        expect(values.lines).toEqual([{ note: "b" }]);
        wrapper.unmount();
    });
});
