import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

/**
 * A text entry's suffix follows its value, as v5's formatted state "1.0 days" reads, rather than
 * being pushed to the far edge of the entry's box. A field's affixes still stretch the control
 * between them (positive control).
 */
describe("a text entry's affixes", () => {
    installConsoleGuard();

    it("hug the value instead of spanning the box", () => {
        const node: OrielNode = { type: "text-entry", props: { label: "Days requested", value: "1.0", suffix: " days" } };
        const affixes = mount(OrielNodeRenderer, { props: { node } }).find('[data-slot="affixes"]');

        expect(affixes.classes()).not.toContain("w-full");
        expect(affixes.find('[data-slot="affix-suffix"]').text()).toBe("days");
        expect(affixes.element.children[0]!.classList.contains("flex-1")).toBe(false);
    });

    it("still stretch a field's control between them", () => {
        const node: OrielNode = { type: "text-input", props: { name: "price", label: "Price", suffix: "USD" } };
        const affixes = mount(OrielNodeRenderer, { props: { node } }).find('[data-slot="affixes"]');

        expect(affixes.classes()).toContain("w-full");
        expect(affixes.element.children[0]!.classList.contains("flex-1")).toBe(true);
    });
});
