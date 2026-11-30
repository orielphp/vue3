import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import type { OrielNode } from "@/protocol";

// Lower home for a property the playground's OrielValidationCompositionTest browser file proved in
// Chromium: a repeater row's field that core marks required (its rule composed from required())
// draws the asterisk, and the row's other fields do not. The marking itself is core's.

const row = (index: string): OrielNode => ({
    type: "repeater-item",
    children: [
        { type: "text-input", props: { name: `lines.${index}.description`, label: "Description" } },
        { type: "text-input", props: { name: `lines.${index}.hours`, label: "Hours", required: true, placeholder: "8" } },
        { type: "text-input", props: { name: `lines.${index}.rate`, label: "Rate" } },
    ],
});

describe("a composed rule's required marker (OrielValidationCompositionTest)", () => {
    it("marks the row field required with the asterisk its rule comes from", async () => {
        const node: OrielNode = { type: "repeater", props: { name: "lines", label: "Lines", addActionLabel: "Add" }, children: [row("0")], slots: { template: [row("*")] } };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        await flushPromises();

        const labels = wrapper.findAll('[data-slot="oriel-repeater-item"]')[0]!.findAll("label").map((label) => label.text().trim());

        expect(labels).toContain("Hours *");
        expect(labels).toContain("Description");
        expect(labels).toContain("Rate");
    });
});
