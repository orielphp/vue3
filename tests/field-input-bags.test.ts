import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

/**
 * `extraInputAttributes`, the author's raw bag for the control a field draws. Each adapter owns its
 * own element, so every field type gets its own reach assertion: the bag lands on that element,
 * the wrapper keeps its own bag, and the author's key beats the adapter's own, the control's `id`
 * included.
 */

enableAutoUnmount(afterEach);
installConsoleGuard();

const BAG = { "data-testid": "the-control", onfocus: "void 0", class: "author-class" };

const OPTIONS = [{ value: "a", label: "A" }, { value: "b", label: "B" }];

// Each field type and the selector of the element its bag must reach.
// One bag, applied to every option's own control, as v5 applies it.
const MULTI: Array<[string, OrielNode["type"], Record<string, unknown>, string]> = [
    ["a radio group", "radio", { options: OPTIONS }, "button[role='radio']"],
    ["a checkbox list", "checkbox-list", { options: OPTIONS }, "button[role='checkbox']"],
    ["toggle buttons", "toggle-buttons", { options: OPTIONS }, "input[type='radio']"],
];

const CONTROLS: Array<[string, OrielNode["type"], Record<string, unknown>, string]> = [
    ["a text input", "text-input", {}, "input[type='text'], input:not([type])"],
    ["a textarea", "textarea", {}, "textarea"],
    ["a checkbox", "checkbox", {}, "button[role='checkbox']"],
    ["a colour picker's text field", "color-picker", {}, "input:not([type='color'])"],
    ["a native date picker", "date-picker", {}, "input[type='date']"],
    ["a native date and time picker", "date-time-picker", {}, "input[type='datetime-local']"],
    ["a native time picker", "time-picker", {}, "input[type='time']"],
    // v5 binds its native <select>; the listbox trigger and the combobox input carry the label's
    // `for` here, so they are the element the bag reaches.
    ["a plain select's trigger", "select", { options: OPTIONS }, "button[role='combobox']"],
    ["a searchable select's input", "select", { options: OPTIONS, searchable: true }, "input[role='combobox']"],
    ["a tags input", "tags-input", {}, "input"],
    ["a file upload's file input", "file-upload", { uploadUrl: "/uploads" }, "input[type='file']"],
];

function field(type: OrielNode["type"], extra: Record<string, unknown>) {
    const node: OrielNode = { type, props: { name: "title", label: "Title", ...extra } };

    return mount(OrielNodeRenderer, { attachTo: document.body, props: { node } });
}

describe.each(CONTROLS)("%s", (_name, type, props, selector) => {
    it("puts the bag on its control as written, the class layered on the control's own", () => {
        const wrapper = field(type, { ...props, extraInputAttributes: BAG });
        const control = wrapper.get(`[data-testid='the-control']`);

        expect(control.element.matches(selector)).toBe(true);
        expect(control.attributes("onfocus")).toBe("void 0");
        expect(control.classes()).toContain("author-class");
        expect(wrapper.findAll("[data-testid='the-control']")).toHaveLength(1);
    });

    it("keeps the wrapper's own bag apart, and draws none where the author set none", () => {
        const both = field(type, { ...props, extraInputAttributes: { "data-a": "control" }, extraFieldWrapperAttributes: { "data-b": "wrapper" } });
        const frame = both.get('[data-slot="field"]');

        expect(frame.attributes("data-b")).toBe("wrapper");
        expect(frame.attributes("data-a")).toBeUndefined();
        expect(both.get("[data-a='control']").attributes("data-b")).toBeUndefined();

        const plain = field(type, props);

        expect(plain.find("[data-a]").exists()).toBe(false);
    });

    it("lets the author's id beat the control's own, which is the cost of the rule", () => {
        const wrapper = field(type, { ...props, extraInputAttributes: { id: "author-id" } });

        expect(wrapper.find("#author-id").exists()).toBe(true);
        expect(wrapper.get("#author-id").element.matches(selector)).toBe(true);
    });
});

describe.each(MULTI)("%s", (_name, type, props, selector) => {
    it("puts the one bag on every option's control and on no other element", () => {
        const wrapper = field(type, { ...props, extraInputAttributes: BAG });
        const controls = wrapper.findAll("[data-testid='the-control']");

        expect(controls).toHaveLength(OPTIONS.length);

        for (const control of controls) {
            expect(control.element.matches(selector)).toBe(true);
            expect(control.attributes("onfocus")).toBe("void 0");
            expect(control.classes()).toContain("author-class");
        }

        // POSITIVE CONTROL: a field that set none draws none, and the wrapper bag stays on the
        // frame.
        expect(field(type, props).find("[data-testid='the-control']").exists()).toBe(false);

        const both = field(type, { ...props, extraInputAttributes: { "data-a": "control" }, extraFieldWrapperAttributes: { "data-b": "wrapper" } });

        expect(both.get('[data-slot="field"]').attributes("data-b")).toBe("wrapper");
        expect(both.get('[data-slot="field"]').attributes("data-a")).toBeUndefined();
        expect(both.findAll("[data-a='control']")).toHaveLength(OPTIONS.length);
    });

    it("lets the author's id beat each option's own, which then repeat, the cost of the rule", () => {
        const wrapper = field(type, { ...props, extraInputAttributes: { id: "author-id" } });

        expect(wrapper.findAll("#author-id")).toHaveLength(OPTIONS.length);
    });
});
