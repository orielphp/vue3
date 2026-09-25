import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import type { OrielNode } from "@/protocol";

/**
 * The constraint picker's layout levers, v5's `constraintPickerColumns()` and
 * `constraintPickerWidth()`.
 *
 * happy-dom lays nothing out, so nothing here claims a pixel; the painted geometry is the browser
 * suite's job, since a track-count assertion at this layer can pass on a menu painted about 128px
 * wide. This file owns which classes ride which element, and that the menu's label sits
 * structurally outside the track wrapper.
 *
 * The recursion is asserted too: the picker is drawn by a list component that calls itself, so a
 * lever that reached only the root would change the tree's shape with depth.
 */

function constraint(name: string, label: string): Record<string, unknown> {
    return {
        name,
        label,
        operators: [
            {
                name: "equals",
                label: "Equals",
                inverseLabel: "Does not equal",
                settings: [{ key: "value", kind: "text" }],
            },
        ],
    };
}

function ruleBuilderNode(props: Record<string, unknown> = {}): OrielNode {
    return {
        type: "rule-builder",
        props: {
            name: "rules",
            constraints: [
                constraint("name", "Name"),
                constraint("budget", "Budget"),
                constraint("status", "Status"),
            ],
            maxRules: 10,
            maxNestingDepth: 2,
            ...props,
        },
    } as OrielNode;
}

async function openPicker(wrapper: ReturnType<typeof mount>): Promise<void> {
    await wrapper.find('[data-slot="oriel-rule-add"]').trigger("click");
    await flushPromises();
}

function pickerContent(): HTMLElement | null {
    return document.body.querySelector('[data-slot="oriel-rule-picker"]');
}

function itemsWrapper(): HTMLElement | null {
    return document.body.querySelector('[data-slot="oriel-rule-picker-items"]');
}

describe("the constraint picker's layout levers", () => {
    it("keeps the vendored trigger-width menu and an inert wrapper until the wire declares a lever", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: ruleBuilderNode() },
            attachTo: document.body,
        });

        await openPicker(wrapper);

        expect(pickerContent()?.className).toContain("w-(--reka-dropdown-menu-trigger-width)");
        expect(pickerContent()?.className).not.toContain("w-screen");
        expect(itemsWrapper()).not.toBeNull();
        expect(itemsWrapper()?.className).toBe("");

        wrapper.unmount();
    });

    it("puts w-screen under the declared width token so the max-width bound is the width that paints", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: ruleBuilderNode({ constraintPickerWidth: "2xl" }) },
            attachTo: document.body,
        });

        await openPicker(wrapper);

        expect(pickerContent()?.className).toContain("w-screen");
        expect(pickerContent()?.className).toContain("max-w-2xl");
        // The vendored trigger-width class lost the tailwind-merge, so exactly
        // one width utility remains and the bound is a bound over something.
        expect(pickerContent()?.className).not.toContain("w-(--reka-dropdown-menu-trigger-width)");

        wrapper.unmount();
    });

    it("maps a breakpoint-keyed column count through the shared grid vocabulary, on the items wrapper only", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: ruleBuilderNode({
                    constraintPickerColumns: { default: 2, lg: 3 },
                    constraintPickerWidth: "2xl",
                }),
            },
            attachTo: document.body,
        });

        await openPicker(wrapper);

        expect(itemsWrapper()?.className).toContain("grid");
        expect(itemsWrapper()?.className).toContain("grid-cols-2");
        expect(itemsWrapper()?.className).toContain("lg:grid-cols-3");

        // The label sits beside the wrapper, never inside it; structure, not a span class, rules
        // that out.
        const label = pickerContent()?.querySelector('[data-slot="dropdown-menu-label"]');

        expect(label).not.toBeNull();
        expect(label?.closest('[data-slot="oriel-rule-picker-items"]')).toBeNull();

        const items = Array.from(document.body.querySelectorAll('[data-slot="dropdown-menu-item"]'));

        expect(items).toHaveLength(3);

        for (const item of items) {
            expect(item.closest('[data-slot="oriel-rule-picker-items"]')).not.toBeNull();
        }

        wrapper.unmount();
    });

    it("treats a bare column count as the lg-up shorthand the vocabulary already speaks", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: ruleBuilderNode({ constraintPickerColumns: 2, constraintPickerWidth: "md" }) },
            attachTo: document.body,
        });

        await openPicker(wrapper);

        expect(itemsWrapper()?.className).toContain("grid-cols-1");
        expect(itemsWrapper()?.className).toContain("lg:grid-cols-2");

        wrapper.unmount();
    });

    it("warns and adds nothing for a width token outside the bounded map", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        const wrapper = mount(OrielNodeRenderer, {
            props: { node: ruleBuilderNode({ constraintPickerWidth: "gigantic" }) },
            attachTo: document.body,
        });

        await openPicker(wrapper);

        expect(pickerContent()?.className).not.toContain("w-screen");
        expect(warn).toHaveBeenCalledWith(
            "[oriel] Ignoring an out-of-vocabulary constraintPickerWidth value:",
            "gigantic",
        );

        warn.mockRestore();
        wrapper.unmount();
    });

    it("carries both levers down the recursion, so a nested group's menu is laid out like the root's", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: ruleBuilderNode({
                    constraintPickerColumns: 2,
                    constraintPickerWidth: "md",
                }),
            },
            attachTo: document.body,
        });

        // Vacuity guard, about which list the menu belongs to rather than how many menus are open:
        // reka unmounts a closed menu's content, so a count would prove nothing. The root list
        // owns one add-rule trigger and an `or` node adds one per group a level down, so counting
        // the triggers across the mutation makes the trigger clicked below a nested list's by
        // construction.
        expect(wrapper.findAll('[data-slot="oriel-rule-add"]')).toHaveLength(1);

        await wrapper.find('[data-slot="oriel-rule-add-group"]').trigger("click");
        await flushPromises();

        const triggers = wrapper.findAll('[data-slot="oriel-rule-add"]');

        expect(triggers).toHaveLength(3);

        // Which trigger, asserted rather than assumed: a list renders its nodes before its own add
        // controls, so the root's trigger is last and the first two belong to the `or` node's
        // groups. Clicking the last would re-open the root's menu and pass.
        const nestedTrigger = triggers[0]!;
        const lists = Array.from(
            wrapper.element.querySelectorAll('[data-slot="oriel-rule-list"]'),
        ) as HTMLElement[];

        expect(lists.length).toBeGreaterThan(1);
        expect(nestedTrigger.element.closest('[data-slot="oriel-rule-list"]')).not.toBe(wrapper.element);

        await nestedTrigger.trigger("click");
        await flushPromises();

        const menus = Array.from(
            document.body.querySelectorAll('[data-slot="oriel-rule-picker"]'),
        ) as HTMLElement[];

        expect(menus).toHaveLength(1);

        const nested = menus[0];

        expect(nested?.className).toContain("w-screen");
        expect(nested?.className).toContain("max-w-md");

        const nestedItems = nested?.querySelector('[data-slot="oriel-rule-picker-items"]');

        expect(nestedItems?.className).toContain("lg:grid-cols-2");

        wrapper.unmount();
    });
});
