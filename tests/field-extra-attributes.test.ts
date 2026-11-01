import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielCheckbox from "@/components/OrielCheckbox.vue";
import OrielTextInput from "@/components/OrielTextInput.vue";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { describeWithFixtures, loadFixture } from "./fixtures";

/**
 * `extraFieldWrapperAttributes` on the sixteen field adapters, bound onto the one shared
 * `OrielFieldFrame` wrapper. This file reads the real fixture through the same `loadFixture` seam
 * as `fixture-rendering.test.ts`.
 */
describeWithFixtures("extraFieldWrapperAttributes", () => {
    it("reaches the wrapper on the real fixture, by name and by value", () => {
        const node = loadFixture<OrielNode>("nodes/extra-attributes-field.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const field = wrapper.find('[data-slot="field"]');
        expect(field.attributes("data-testid")).toBe("reference-wrapper");
        expect(field.attributes("data-column")).toBe("reference");
        // Never the control: the fixture's own text input carries neither key.
        expect(wrapper.find('[data-slot="input"]').attributes("data-testid")).toBeUndefined();
    });
});

describe("extraFieldWrapperAttributes", () => {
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
                // Raw: an event handler attribute is what the channel exists to carry, not a case
                // to special-case.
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
            // `role="group"` is the frame's own default (Field.vue, on every field). Overriding it
            // is exactly the kind of safety guard the raw channel refuses, applied to the
            // attribute name rather than its value.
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
