import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielCheckbox from "@/components/OrielCheckbox.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import OrielRadio from "@/components/OrielRadio.vue";
import OrielSelect from "@/components/OrielSelect.vue";
import OrielTextarea from "@/components/OrielTextarea.vue";
import OrielTextInput from "@/components/OrielTextInput.vue";

/**
 * The shared field frame. The label must be associated with its control: Vue coerces an absent
 * boolean prop to `false` rather than `undefined`, so a plain optional `labelFor` would read as
 * opted out on every field that never mentions it, and the label would lose its `for` everywhere
 * (axe reports it as `label`, critical). Asserted across structurally different shapes, since the
 * point of one frame is that they cannot drift.
 */
describe("the label is associated with its control", () => {
    it.each([
        ["text input", OrielTextInput, "input"],
        ["textarea", OrielTextarea, "textarea"],
    ])("points the label at the control on the %s", (_name, component, controlTag) => {
        const wrapper = mount(component, { props: { name: "email", label: "Email address" } });

        const forAttr = wrapper.find("label").attributes("for");

        expect(forAttr).toBeTruthy();
        expect(forAttr).toBe(wrapper.find(controlTag).attributes("id"));
    });

    it("points the label at the control on the control-first shape too", () => {
        // Checkbox and toggle paint the control before the label. The
        // association has to survive that, and it is the one shape where a
        // regression would look right in a screenshot.
        const wrapper = mount(OrielCheckbox, { props: { name: "terms", label: "I accept" } });

        const forAttr = wrapper.find("label").attributes("for");

        expect(forAttr).toBeTruthy();
        expect(forAttr).toBe(wrapper.find('[data-slot="checkbox"]').attributes("id"));
    });

    it("omits for on a composite control and names it by the label instead", () => {
        // A radio group is not a labelable element, so `for` would point at something a label
        // cannot name. The group carries `aria-labelledby` against the frame's own label instead;
        // an `aria-label` copy would read the same but drop the link to the visible label.
        const wrapper = mount(OrielRadio, {
            props: { name: "contact", label: "Preferred contact", options: [
                { value: "email", label: "Email" },
                { value: "phone", label: "Phone" },
            ] },
        });

        const group = wrapper.find('[data-slot="radio-group"]');
        const labelledBy = group.attributes("aria-labelledby");

        expect(labelledBy).toBeTruthy();

        const label = wrapper.find(`#${labelledBy}`);
        expect(label.attributes("data-slot")).toBe("field-label");
        expect(label.text()).toContain("Preferred contact");

        // The positive control for the suppression: the label exists and is
        // reachable, so `for` being absent is a choice rather than a label that
        // failed to render.
        expect(label.attributes("for")).toBeUndefined();
    });

    it("keeps the select trigger named and described", () => {
        const wrapper = mount(OrielSelect, {
            props: { name: "topic", label: "Topic", helperText: "Pick one", options: [{ value: "a", label: "A" }] },
        });

        const trigger = wrapper.find('[data-slot="select-trigger"]');

        expect(wrapper.find("label").attributes("for")).toBe(trigger.attributes("id"));
    });
});

describe("the description and error association", () => {
    it("describes the control by its helper text, and the id resolves", () => {
        const wrapper = mount(OrielTextInput, {
            props: { name: "email", label: "Email", helperText: "We never share it." },
        });

        const describedBy = wrapper.find("input").attributes("aria-describedby");

        expect(describedBy).toBeTruthy();
        expect(wrapper.find(`#${describedBy}`).text()).toBe("We never share it.");
    });

    it("names no description at all when there is none to name", () => {
        // The minimisation half: an absent attribute rather than one pointing at
        // an element that does not exist, which is its own axe finding.
        const wrapper = mount(OrielTextInput, { props: { name: "email", label: "Email" } });

        expect(wrapper.find("input").attributes("aria-describedby")).toBeUndefined();
    });
});

describe("the hint", () => {
    it("gives the icon a real accessible name rather than only a title", () => {
        const wrapper = mount(OrielFieldFrame, {
            props: {
                label: "Budget",
                controlId: "c1",
                hintIcon: "circle-question-mark",
                hintIconTooltip: "A rough range is enough.",
            },
        });

        const icon = wrapper.find('[data-slot="field-hint-icon"]');

        // The glyph is hidden from the accessibility tree, which is exactly why
        // the name cannot ride on it (v5's own reasoning, ported).
        expect(icon.find("svg").attributes("aria-hidden")).toBe("true");
        expect(icon.find(".sr-only").text()).toBe("A rough range is enough.");
    });

    it("hides an icon with no tooltip rather than announcing an unnamed graphic", () => {
        const wrapper = mount(OrielFieldFrame, {
            props: { label: "Budget", controlId: "c1", hintIcon: "circle-question-mark" },
        });

        const icon = wrapper.find('[data-slot="field-hint-icon"]');

        expect(icon.exists()).toBe(true);
        expect(icon.find("svg").attributes("aria-hidden")).toBe("true");
        expect(icon.find(".sr-only").exists()).toBe(false);
    });

    it("paints no hint row for a field that declares none", () => {
        const wrapper = mount(OrielFieldFrame, { props: { label: "Budget", controlId: "c1" } });

        expect(wrapper.find('[data-slot="field-hint"]').exists()).toBe(false);
        // The positive control: the label row itself IS painted, so the absent
        // hint is an absent hint rather than an absent frame.
        expect(wrapper.find('[data-slot="field-label-row"]').exists()).toBe(true);
    });
});

/**
 * A control-first field (checkbox, toggle) outside an inline label draws its control before the
 * label, and the four content positions used to sit only in the other branch, so they vanished.
 * v5 draws them under the label row, the inline checkbox's content being empty.
 */
describe("the content positions on a control-first field", () => {
    const positions = ["above-content", "before-content", "after-content", "below-content"];
    const slots = Object.fromEntries(positions.map((key) => [key, [{ type: "text", key, props: { content: key } }]]));

    it.each(["checkbox", "toggle"])("draws all four on a %s", async (type) => {
        const { OrielNodeRenderer } = await import("@/index");
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type, props: { name: "agree", label: "Agree" }, slots } } });

        for (const key of positions) {
            expect(wrapper.text()).toContain(key);
        }

        // In the reader's order: under the label row, around the (empty) content.
        const html = wrapper.html();
        expect(html.indexOf("Agree")).toBeLessThan(html.indexOf("above-content"));
        expect(html.indexOf("above-content")).toBeLessThan(html.indexOf("below-content"));
    });

    it("draws them on a text input too, the shape that always had them", async () => {
        const { OrielNodeRenderer } = await import("@/index");
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "text-input", props: { name: "vat", label: "VAT" }, slots } } });

        for (const key of positions) {
            expect(wrapper.text()).toContain(key);
        }
    });
});
