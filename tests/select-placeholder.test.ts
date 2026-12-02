import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { describe, expect, it } from "vitest";
import OrielSelect from "@/components/OrielSelect.vue";
import { makeStubFormContext, withForm } from "./oriel-form-context";

// v5's select placeholder: "Select an option" by default, and a single select's value cleared
// back to it by a button unless selectablePlaceholder(false); the cleared field holds "", which
// Laravel posts on as null (ADR-0164).
function select(props: Record<string, unknown>, seed: Record<string, unknown> = {}) {
    const { context, values } = makeStubFormContext(seed);
    const wrapper = mount(OrielSelect, {
        props: { name: "status", options: [{ value: "draft", label: "Draft" }, { value: "live", label: "Live" }], ...props },
        ...withForm(context, { attachTo: document.body }),
    });

    return { wrapper, values };
}
describe("a select's placeholder", () => {
    it("reads v5's default when none is set, and the author's when one is", () => {
        expect(select({}).wrapper.find('[data-slot="select-trigger"]').text()).toBe("Select an option");
        expect(select({ placeholder: "Pick a status" }).wrapper.find('[data-slot="select-trigger"]').text()).toBe("Pick a status");
    });

    it("shows no default placeholder on a disabled select, as v5's does", () => {
        expect(select({ disabled: true }).wrapper.find('[data-slot="select-trigger"]').text()).toBe("");
    });

    it("clears a held value back to the empty choice, in the plain and the searchable select", async () => {
        for (const searchable of [false, true]) {
            const { wrapper, values } = select({ searchable }, { status: "live" });
            const clear = wrapper.find('button[aria-label="Clear selection"]');

            expect([searchable, clear.exists()]).toEqual([searchable, true]);

            await clear.trigger("click");
            await nextTick();

            expect(values.status).toBe("");
            expect(wrapper.find('button[aria-label="Clear selection"]').exists()).toBe(false);
        }
    });

    it("draws the clear inside the control, as v5 does, so the control keeps its row's width", () => {
        for (const searchable of [false, true]) {
            const { wrapper } = select({ searchable }, { status: "live" });
            const clear = wrapper.find('button[aria-label="Clear selection"]').element;
            const control = wrapper.find(searchable ? "[data-oriel-select-combobox]" : '[data-slot="select-trigger"]').element;
            const box = clear.parentElement!;

            expect([searchable, box.classList.contains("relative"), box.contains(control), box.parentElement!.children.length]).toEqual([searchable, true, true, 1]);
        }
    });

    it("offers no clear under selectablePlaceholder(false), nor with nothing held, nor on a multiple select", () => {
        expect(select({ selectablePlaceholder: false }, { status: "live" }).wrapper.find('button[aria-label="Clear selection"]').exists()).toBe(false);
        expect(select({}).wrapper.find('button[aria-label="Clear selection"]').exists()).toBe(false);
        expect(select({ multiple: true }, { status: ["live"] }).wrapper.find('button[aria-label="Clear selection"]').exists()).toBe(false);
    });
});
