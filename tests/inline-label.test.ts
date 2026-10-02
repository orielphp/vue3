import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielCheckbox from "@/components/OrielCheckbox.vue";
import OrielCheckboxList from "@/components/OrielCheckboxList.vue";
import OrielRepeatableEntry from "@/components/OrielRepeatableEntry.vue";
import OrielTextInput from "@/components/OrielTextInput.vue";
import OrielToggle from "@/components/OrielToggle.vue";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

/**
 * `inlineLabel` is one wire prop the server resolved down the tree. The frame turns it into two
 * columns: the label, its hint and its label positions on the left, the control, helper text and
 * error on the right. Without it the DOM is the one it always was, which each case below pairs with
 * a positive control.
 */
describe("a field with an inline label", () => {
    installConsoleGuard();

    const props = { name: "vat", label: "VAT", inlineLabel: true };

    it("draws the label in its own column and the control in the other", () => {
        const wrapper = mount(OrielTextInput, { props });

        const labelCol = wrapper.find('[data-slot="field-label-col"]');
        const contentCol = wrapper.find('[data-slot="field-content-col"]');

        expect(labelCol.find("label").exists()).toBe(true);
        expect(labelCol.find("input").exists()).toBe(false);
        expect(contentCol.find("input").exists()).toBe(true);
        expect(wrapper.find('[data-slot="field"]').attributes("data-inline-label")).toBe("true");
    });

    it("keeps the label pointing at the control", () => {
        const wrapper = mount(OrielTextInput, { props });

        expect(wrapper.find("label").attributes("for")).toBe(wrapper.find("input").attributes("id"));
        expect(wrapper.find("label").attributes("for")).toBeTruthy();
    });

    it("draws no columns without it", () => {
        const wrapper = mount(OrielTextInput, { props: { name: "vat", label: "VAT" } });

        expect(wrapper.find('[data-slot="field-label-col"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="field-content-col"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="field"]').attributes("data-inline-label")).toBeUndefined();
        expect(wrapper.find("label").exists()).toBe(true);
    });

    it("keeps the hint and the label positions with the label, and the rest with the control", () => {
        const text = (key: string): OrielNode => ({ type: "text", key, props: { content: key } });
        const node: OrielNode = {
            type: "text-input",
            props: { ...props, hint: "EU only", helperText: "Eight digits", required: true },
            slots: {
                "above-label": [text("above-label")],
                "before-label": [text("before-label")],
                "after-label": [text("after-label")],
                "below-label": [text("below-label")],
                "above-content": [text("above-content")],
                "after-content": [text("after-content")],
                "below-content": [text("below-content")],
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const labelCol = wrapper.find('[data-slot="field-label-col"]');
        const contentCol = wrapper.find('[data-slot="field-content-col"]');

        for (const kept of ["above-label", "before-label", "after-label", "below-label", "EU only", "*"]) {
            expect(labelCol.text()).toContain(kept);
            expect(contentCol.text()).not.toContain(kept);
        }

        for (const kept of ["above-content", "after-content", "below-content", "Eight digits"]) {
            expect(contentCol.text()).toContain(kept);
            expect(labelCol.text()).not.toContain(kept);
        }
    });

    it("keeps the label column when the label is hidden, as the accessible name", () => {
        const wrapper = mount(OrielTextInput, { props: { ...props, hiddenLabel: true } });

        const label = wrapper.find('[data-slot="field-label-col"] label');

        expect(label.exists()).toBe(true);
        expect(label.classes()).toContain("sr-only");
        expect(label.attributes("for")).toBe(wrapper.find("input").attributes("id"));
    });
});

describe("a toggle and a checkbox with an inline label", () => {
    installConsoleGuard();

    it.each([
        ["toggle", OrielToggle, '[data-slot="switch"]'],
        ["checkbox", OrielCheckbox, '[data-slot="checkbox"]'],
    ])("moves the %s into the wide column, level with its label", (_name, component, control) => {
        const wrapper = mount(component, { props: { name: "n", label: "Newsletter", inlineLabel: true } });

        expect(wrapper.find('[data-slot="field-label-col"]').find(control).exists()).toBe(false);
        expect(wrapper.find('[data-slot="field-content-col"]').find(control).exists()).toBe(true);
        expect(wrapper.find("label").attributes("for")).toBe(wrapper.find(control).attributes("id"));
    });

    it.each([
        ["toggle", OrielToggle, '[data-slot="switch"]'],
        ["checkbox", OrielCheckbox, '[data-slot="checkbox"]'],
    ])("leaves the %s before its label without it", (_name, component, control) => {
        const wrapper = mount(component, { props: { name: "n", label: "Newsletter" } });

        expect(wrapper.find('[data-slot="field-content-col"]').exists()).toBe(false);
        expect(wrapper.find(control).exists()).toBe(true);
    });
});

describe("a checkbox list with an inline label", () => {
    installConsoleGuard();

    const props = {
        name: "interests",
        label: "Interests",
        inlineLabel: true,
        options: [
            { value: "a", label: "Alpha" },
            { value: "b", label: "Beta" },
        ],
    };

    it("draws the label in its column and the group in the wide one", () => {
        const wrapper = mount(OrielCheckboxList, { props });

        const labelCol = wrapper.find('[data-slot="field-label-col"]');
        const contentCol = wrapper.find('[data-slot="field-content-col"]');

        expect(labelCol.text()).toContain("Interests");
        expect(labelCol.find('[data-slot="checkbox-list-option"]').exists()).toBe(false);
        expect(contentCol.find('[role="group"][aria-labelledby]').exists()).toBe(true);
        expect(contentCol.findAll('[data-slot="checkbox-list-option"]')).toHaveLength(2);
    });

    it("names the group by the label", () => {
        const wrapper = mount(OrielCheckboxList, { props });

        const labelId = wrapper.find('[data-slot="field-label-col"] label').attributes("id");

        expect(labelId).toBeTruthy();
        expect(wrapper.get('[role="group"][aria-labelledby]').attributes("aria-labelledby")).toBe(labelId);
    });

    it("draws neither column without it, and still names the group", () => {
        const wrapper = mount(OrielCheckboxList, { props: { ...props, inlineLabel: undefined } });

        expect(wrapper.find('[data-slot="field-label-col"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="field-content-col"]').exists()).toBe(false);
        expect(wrapper.get('[role="group"][aria-labelledby]').attributes("aria-labelledby")).toBe(wrapper.find("label").attributes("id"));
    });

    it("keeps helper text and the error with the group", () => {
        const wrapper = mount(OrielCheckboxList, { props: { ...props, helperText: "Pick any", hint: "Optional" } });

        expect(wrapper.find('[data-slot="field-content-col"]').text()).toContain("Pick any");
        expect(wrapper.find('[data-slot="field-label-col"]').text()).toContain("Optional");
    });
});

describe("a repeatable entry with an inline label", () => {
    installConsoleGuard();

    const props = { label: "Milestones", inlineLabel: true };
    const slots = { default: "<div data-testid='item'>one</div>" };

    it("lays the label and the items out as two columns from sm", () => {
        const wrapper = mount(OrielRepeatableEntry, { props, slots });

        const root = wrapper.find('[data-slot="repeatable-entry"]');

        expect(root.attributes("data-inline-label")).toBe("true");
        expect(root.classes()).toContain("sm:grid-cols-3");
        expect(wrapper.find('[data-slot="repeatable-entry-items"]').classes()).toContain("sm:col-span-2");
    });

    it("names the group by the label", () => {
        const wrapper = mount(OrielRepeatableEntry, { props, slots });

        const root = wrapper.find('[data-slot="repeatable-entry"]');

        expect(root.attributes("role")).toBe("group");
        expect(root.attributes("aria-labelledby")).toBe(wrapper.find('[data-slot="repeatable-entry-label"]').attributes("id"));
    });

    it("draws the table presentation and the empty state in the wide column too", () => {
        const table = mount(OrielRepeatableEntry, { props: { ...props, tableColumns: [{ label: "Name" }] }, slots });
        const empty = mount(OrielRepeatableEntry, { props: { ...props, placeholder: "None" } });

        expect(table.find('[data-slot="repeatable-entry-table"]').classes()).toContain("sm:col-span-2");
        expect(empty.find('[data-slot="repeatable-entry-placeholder"]').classes()).toContain("sm:col-span-2");
    });

    it("draws no columns without it", () => {
        const wrapper = mount(OrielRepeatableEntry, { props: { label: "Milestones" }, slots });

        expect(wrapper.find('[data-slot="repeatable-entry"]').attributes("data-inline-label")).toBeUndefined();
        expect(wrapper.find('[data-slot="repeatable-entry"]').classes()).not.toContain("sm:grid-cols-3");
        expect(wrapper.find('[data-slot="repeatable-entry-items"]').classes()).not.toContain("sm:col-span-2");
    });
});

describe("a checkbox list's extra content slots", () => {
    installConsoleGuard();

    const text = (key: string): OrielNode => ({ type: "text", key, props: { content: key } });

    it("renders each position through the frame, label positions with the label and content positions with the control", () => {
        const node: OrielNode = {
            type: "checkbox-list",
            props: {
                name: "interests",
                label: "Interests",
                inlineLabel: true,
                options: [{ value: "a", label: "A" }],
            },
            slots: {
                "above-label": [text("above-label")],
                "after-label": [text("after-label")],
                "above-content": [text("above-content")],
                "below-content": [text("below-content")],
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const labelCol = wrapper.find('[data-slot="field-label-col"]');
        const contentCol = wrapper.find('[data-slot="field-content-col"]');

        for (const kept of ["above-label", "after-label"]) {
            expect(labelCol.text()).toContain(kept);
        }

        for (const kept of ["above-content", "below-content"]) {
            expect(contentCol.text()).toContain(kept);
            expect(labelCol.text()).not.toContain(kept);
        }
    });
});
