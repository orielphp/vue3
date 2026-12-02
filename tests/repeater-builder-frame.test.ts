import { mount } from "@vue/test-utils";
import { enableAutoUnmount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

enableAutoUnmount(afterEach);

const text = (key: string): OrielNode => ({ type: "text", key, props: { content: key } });

const CHROME = {
    label: "Lines",
    helperText: "Keep it short",
    hint: "Up to five",
    hintIcon: "info",
    hintIconTooltip: "About the limit",
    extraFieldWrapperAttributes: { "data-probe": "wrapper" },
};

const POSITIONS = {
    "above-label": [text("above-label")],
    "after-label": [text("after-label")],
    "above-content": [text("above-content")],
    "after-content": [text("after-content")],
};

const REPEATER: OrielNode = {
    type: "repeater",
    props: { name: "items", addActionLabel: "Add item", translations: { add_first: "No items yet." }, ...CHROME },
    slots: {
        ...POSITIONS,
        template: [{ type: "repeater-item", children: [{ type: "text-input", props: { name: "items.*.title", label: "Title" } }] }],
    },
};

const BUILDER: OrielNode = {
    type: "builder",
    props: { name: "content", addActionLabel: "Add block", translations: { add_first: "No blocks yet." }, ...CHROME },
    slots: {
        ...POSITIONS,
        template: [
            {
                type: "builder-item",
                props: { blockType: "heading", label: "Heading" },
                children: [{ type: "text-input", props: { name: "content.*.data.text", label: "Text" } }],
            },
        ],
    },
};

describe.each([
    ["repeater", REPEATER, "oriel-repeater", "data-oriel-repeater", "items"],
    ["builder", BUILDER, "oriel-builder", "data-oriel-builder", "content"],
] as const)("the %s's field chrome (R2-03)", (_kind, node, slot, anchor, name) => {
    it("draws the hint, the hint icon, the extra positions and the wrapper attributes, as v5's field wrapper does", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: node as OrielNode } });
        const field = wrapper.get(`[data-slot="${slot}"]`);

        expect(field.attributes("data-probe")).toBe("wrapper");
        // The anchors every test and the playground find the field by stay on the same element.
        expect(field.attributes(anchor)).toBe(name);

        for (const shown of ["Lines", "Keep it short", "Up to five", "above-label", "after-label", "above-content", "after-content"]) {
            expect(field.text()).toContain(shown);
        }

        expect(field.find('[data-slot="field-hint-icon"] .sr-only').text()).toBe("About the limit");
    });

    it("draws no hint where the wire carries none, which is the positive control", () => {
        const bare: OrielNode = { ...node, props: { ...node.props, hint: undefined, hintIcon: undefined, hintIconTooltip: undefined } } as OrielNode;
        const field = mount(OrielNodeRenderer, { props: { node: bare } }).get(`[data-slot="${slot}"]`);

        expect(field.text()).not.toContain("Up to five");
        expect(field.find('[data-slot="field-hint-icon"]').exists()).toBe(false);
    });
});
