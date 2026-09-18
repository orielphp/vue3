import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import type { OrielNode } from "@/protocol";

/**
 * The constraint picker's layout levers, v5's `constraintPickerColumns()` and
 * `constraintPickerWidth()` (the 2026-09-18 decision sitting).
 *
 * WHAT THIS LAYER OWNS AND WHAT IT DOES NOT. happy-dom lays nothing out, so
 * nothing here claims a pixel; the painted geometry is the playground browser
 * suite's job (rule 3c), and the Builder's own picker already paid for that
 * lesson — its first build passed a track-count assertion at this layer while
 * the menu painted ~128px wide and unusable. What this file owns is which
 * classes ride which element, and that the menu's LABEL sits structurally
 * outside the track wrapper so no track can ever hold it.
 *
 * The recursion is asserted too, because the constraint picker is drawn by the
 * list component that calls itself: a nested group draws the same menu, and a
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

        // The label sits BESIDE the wrapper, never inside it. Structure rules
        // that out rather than a span class, which is the Builder's lesson.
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

        // VACUITY GUARD, and it is about WHICH list the menu belongs to rather
        // than how many menus are open: reka unmounts a closed menu's content,
        // so at most one is ever in the DOM and a count would prove nothing.
        // The root list owns exactly one add-rule trigger; an `or` node adds one
        // per group one level down. Counting the triggers across the mutation is
        // what makes the trigger clicked below a NESTED list's, by construction.
        expect(wrapper.findAll('[data-slot="oriel-rule-add"]')).toHaveLength(1);

        await wrapper.find('[data-slot="oriel-rule-add-group"]').trigger("click");
        await flushPromises();

        const triggers = wrapper.findAll('[data-slot="oriel-rule-add"]');

        expect(triggers).toHaveLength(3);

        // WHICH trigger, asserted rather than assumed. A list renders its nodes
        // before its own add controls, so the root's trigger is LAST and the
        // first two belong to the `or` node's two groups. A first draft clicked
        // the last one, which re-opened the root's menu and passed on it.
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
