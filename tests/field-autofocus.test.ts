import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => ({ props: {} }),
}));

import { OrielNodeRenderer, type OrielNode } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

// Every field v5's own view gives `autofocus` to (forms/src/Components/*.php reading isAutofocused()).
const FIELDS: Record<string, OrielNode> = {
    "text-input": { type: "text-input", props: { name: "a", label: "A" } },
    textarea: { type: "textarea", props: { name: "a", label: "A" } },
    select: { type: "select", props: { name: "a", label: "A", options: [{ value: "x", label: "X" }] } },
    checkbox: { type: "checkbox", props: { name: "a", label: "A" } },
    toggle: { type: "toggle", props: { name: "a", label: "A" } },
    radio: { type: "radio", props: { name: "a", label: "A", options: [{ value: "x", label: "X" }, { value: "y", label: "Y" }] } },
    "toggle-buttons": { type: "toggle-buttons", props: { name: "a", label: "A", options: [{ value: "x", label: "X" }] } },
    "color-picker": { type: "color-picker", props: { name: "a", label: "A" } },
    "date-picker": { type: "date-picker", props: { name: "a", label: "A" } },
    "date-time-picker": { type: "date-time-picker", props: { name: "a", label: "A" } },
    "time-picker": { type: "time-picker", props: { name: "a", label: "A" } },
    "tags-input": { type: "tags-input", props: { name: "a", label: "A" } },
};

const HINT_ACTION: OrielNode = { type: "action", key: "help", props: { label: "Help", url: "/help" } };

describe("autofocus (v5's CanBeAutofocused)", () => {
    it.each(Object.keys(FIELDS))("focuses the %s control as it mounts, past a hint action in its label row", (type) => {
        const base = FIELDS[type]!;
        const node: OrielNode = { ...base, props: { ...base.props, autofocus: true }, slots: { "after-label": [HINT_ACTION] } };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        const active = document.activeElement as HTMLElement;

        expect(active).not.toBe(document.body);
        expect(wrapper.element.contains(active) || wrapper.element === active).toBe(true);
        expect(active.closest('[data-slot="field-label-row"]')).toBeNull();
        // The mark a modal reads to focus this field before its first one, as v5's x-trap does.
        expect(active.closest("[data-oriel-autofocus]")).not.toBeNull();
        wrapper.unmount();
    });

    it("leaves focus where it was without autofocus", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: FIELDS["text-input"]! }, attachTo: document.body });

        expect(document.activeElement).toBe(document.body);
        expect(wrapper.find("[data-oriel-autofocus]").exists()).toBe(false);
        wrapper.unmount();
    });
});
