import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

afterEach(() => {
    document.body.innerHTML = "";
});

describe("the rich editor's columns panel", () => {
    it("keeps a half-made choice across closing and reopening the panel", async () => {
        const node: OrielNode = { type: "rich-editor", props: { name: "body", label: "Body", toolbarButtons: [["grid"]] } };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        const columns = () => wrapper.find('[role="toolbar"] button[aria-label="Columns"]');
        const selects = () => wrapper.findAll('[data-slot="rich-grid"] select');

        await columns().trigger("click");
        await selects()[0]!.setValue("three");
        await selects()[1]!.setValue("md");

        await columns().trigger("click");
        expect(wrapper.find('[data-slot="rich-grid"]').exists()).toBe(false);

        await columns().trigger("click");
        expect((selects()[0]!.element as HTMLSelectElement).value).toBe("three");
        expect((selects()[1]!.element as HTMLSelectElement).value).toBe("md");

        wrapper.unmount();
    });

    it("keeps an asymmetric start and end across the panel's own close button", async () => {
        const node: OrielNode = { type: "rich-editor", props: { name: "body", label: "Body", toolbarButtons: [["grid"]] } };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        const columns = () => wrapper.find('[role="toolbar"] button[aria-label="Columns"]');
        const panel = () => wrapper.find('[data-slot="rich-grid"]');
        const spans = () => panel().findAll('input[type="number"]');

        await columns().trigger("click");
        await panel().get('input[type="checkbox"]').setValue(true);
        await spans()[0]!.setValue("4");
        await spans()[0]!.trigger("change");
        await spans()[1]!.setValue("5");
        await spans()[1]!.trigger("change");

        await panel().get("button[aria-label]").trigger("click");
        expect(panel().exists()).toBe(false);

        await columns().trigger("click");
        expect((panel().get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true);
        expect(spans().map((input) => (input.element as HTMLInputElement).value)).toEqual(["4", "5"]);

        wrapper.unmount();
    });
});
