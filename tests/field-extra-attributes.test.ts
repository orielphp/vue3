import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielCheckbox from "@/components/OrielCheckbox.vue";
import OrielTextInput from "@/components/OrielTextInput.vue";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { loadFixture } from "./fixtures";

/**
 * ADR-0085, the client half: `extraFieldWrapperAttributes` on the sixteen
 * field adapters, bound onto the one shared `OrielFieldFrame` wrapper.
 *
 * Not registered in `fixture-rendering.test.ts`'s `fixtureAssertions` map:
 * that file's completeness guard also covers two fixtures (the action and
 * entry halves of the same ADR) two sibling sessions are landing at the same
 * time, and a shared object literal is exactly the kind of file three
 * concurrent edits collide on. This file reads the same real fixture through
 * the same `loadFixture` seam instead.
 */
describe("extraFieldWrapperAttributes", () => {
    it("reaches the wrapper on the real fixture, by name and by value", () => {
        const node = loadFixture<OrielNode>("nodes/extra-attributes-field.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const field = wrapper.find('[data-slot="field"]');
        expect(field.attributes("data-testid")).toBe("reference-wrapper");
        expect(field.attributes("data-column")).toBe("reference");
        // Never the control: the fixture's own text input carries neither key.
        expect(wrapper.find('[data-slot="input"]').attributes("data-testid")).toBeUndefined();
    });

    // Asserted across two structurally different shapes (text input's plain
    // frame, checkbox's control-first frame) because the whole point of one
    // shared frame is that the wire path cannot drift between adapters.
    it.each([
        ["text input", OrielTextInput, "input"],
        ["checkbox", OrielCheckbox, '[data-slot="checkbox"]'],
    ])("reaches the wrapper but not the control, on the %s", (_name, component, controlSelector) => {
        const wrapper = mount(component, {
            props: {
                name: "field",
                label: "Field",
                // RAW per ADR-0083 D1: an event handler attribute is exactly
                // what the channel exists to carry, not a case to special-case.
                extraFieldWrapperAttributes: { "data-testid": "probe", onclick: "alert(1)" },
            },
        });

        const field = wrapper.find('[data-slot="field"]');
        expect(field.attributes("data-testid")).toBe("probe");
        expect(field.attributes("onclick")).toBe("alert(1)");

        const control = wrapper.find(controlSelector);
        expect(control.attributes("data-testid")).toBeUndefined();
        expect(control.attributes("onclick")).toBeUndefined();
    });

    it("changes nothing about the wrapper when a field carries no bag", () => {
        const wrapper = mount(OrielTextInput, { props: { name: "field", label: "Field" } });

        const field = wrapper.find('[data-slot="field"]');
        expect(Object.keys(field.attributes()).sort()).toEqual(["class", "data-orientation", "data-slot", "role"]);
        expect(field.attributes("role")).toBe("group");
    });

    describe("the collision rule: the author's key wins, class merges", () => {
        it("lets an author override an attribute the frame itself sets on the wrapper", () => {
            // `role="group"` is the frame's own default (Field.vue, unconditional
            // on every field). Overriding it is exactly the kind of "safety
            // guard" the maintainer's RAW verdict refuses to re-bound, applied
            // to the attribute NAME rather than its value.
            const wrapper = mount(OrielTextInput, {
                props: {
                    name: "field",
                    label: "Field",
                    extraFieldWrapperAttributes: { role: "presentation", "data-orientation": "horizontal" },
                },
            });

            const field = wrapper.find('[data-slot="field"]');
            expect(field.attributes("role")).toBe("presentation");
            expect(field.attributes("data-orientation")).toBe("horizontal");
        });

        it("merges an author's class onto the frame's own rather than replacing it", () => {
            const wrapper = mount(OrielTextInput, {
                props: {
                    name: "field",
                    label: "Field",
                    extraFieldWrapperAttributes: { class: "col-span-2" },
                },
            });

            const classes = wrapper.find('[data-slot="field"]').classes();
            expect(classes).toContain("col-span-2");
            // The positive control: the frame's own layout class survives
            // alongside it rather than being wiped out by a plain overwrite.
            expect(classes).toContain("flex");
        });
    });
});
