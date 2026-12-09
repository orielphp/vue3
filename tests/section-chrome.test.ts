import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { OrielNodeRenderer } from "@/index";
import type { OrielNode } from "@/protocol";
import { consoleSpies } from "./console-guard";

function section(props: Record<string, unknown>, children: OrielNode[] = [{ type: "text", props: { content: "Body" } }]): OrielNode {
    return { type: "section", props, children };
}

describe("the section's container chrome (ADR-0086)", () => {
    it("renders no icon at all when the wire carries none", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: section({ heading: "Delivery" }) } });

        expect(wrapper.find('[data-slot="card-header"] svg').exists()).toBe(false);
    });

    it("defaults the icon to the large size and the muted colour", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: section({ heading: "Delivery", icon: "info" }) } });
        const icon = wrapper.find('[data-slot="card-header"] svg');

        expect(icon.classes()).toContain("size-5");
        expect(icon.classes()).toContain("text-muted-foreground");
    });

    it("paints a primary icon in the primary colour rather than the muted fallback", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: section({ heading: "Delivery", icon: "info", iconColor: "primary" }) } });
        const classes = wrapper.get('[data-slot="card-header"] svg').classes();

        expect(classes).toContain("text-primary!");
        expect(classes).not.toContain("text-muted-foreground");
    });

    it("renders nothing for an icon name the registry does not know", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: section({ heading: "Delivery", icon: "not-a-real-icon" }) },
        });

        expect(wrapper.find('[data-slot="card-header"] svg').exists()).toBe(false);
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('Unknown icon "not-a-real-icon"'));
        consoleSpies.warn.mockClear();
        // The control: the same section with a registered name does render one,
        // so the negative above is about the name rather than about the header.
        const control = mount(OrielNodeRenderer, { props: { node: section({ heading: "Delivery", icon: "info" }) } });
        expect(control.find('[data-slot="card-header"] svg').exists()).toBe(true);
    });

    /**
     * The collapse trigger's accessible name comes from the heading, and adding a header icon must
     * not change that. This is the structural half: the icon is never inside the trigger, so it
     * cannot join a name computed from the trigger's content. The live accessible-name computation
     * is a browser fact, asserted in the browser suite.
     */
    it("keeps the header icon outside the collapse trigger", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: section({ heading: "Delivery", icon: "info", collapsible: true }) },
        });

        const trigger = wrapper.find('[data-slot="card-title"] h2 button');
        expect(trigger.exists()).toBe(true);
        expect(trigger.find("svg[aria-hidden]").exists()).toBe(true); // the chevron, which was already there
        expect(trigger.text()).toBe("Delivery");

        const header = wrapper.find('[data-slot="card-header"]');
        expect(header.findAll("svg")).toHaveLength(2); // the icon plus the chevron
        expect(trigger.findAll("svg")).toHaveLength(1); // only the chevron
    });

    it("marks the header icon decorative", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: section({ heading: "Delivery", icon: "info" }) } });

        expect(wrapper.find('[data-slot="card-header"] svg').attributes("aria-hidden")).toBe("true");
    });

    it("draws a header for an icon alone, with no heading and no description", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: section({ icon: "info" }) } });

        expect(wrapper.find('[data-slot="card-header"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="card-title"]').exists()).toBe(false);
    });

    it("keeps the ordinary gap when the section is not divided", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: section({ heading: "Delivery" }) } });
        const grid = wrapper.find('[data-slot="card-content"] > div');

        expect(grid.classes()).toContain("gap-4");
        expect(grid.classes()).not.toContain("divide-y");
    });

    it("gives a divided section's items their own padding so a rule spans the container", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: section({ heading: "Delivery", divided: true }, [
                    { type: "text", props: { content: "One" } },
                    { type: "text", props: { content: "Two" } },
                ]),
            },
        });

        const items = wrapper.findAll('[data-slot="card-content"] > div > div');
        expect(items).toHaveLength(2);
        expect(items[0]?.classes()).toContain("py-4");
        expect(items[0]?.classes()).toContain("first:pt-0");
    });

    it("seats the after-header region beside a wrapping title block, not inside the title's own box", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    ...section({ heading: "Delivery", description: "Where it goes" }),
                    slots: { "after-header": [{ type: "text", props: { content: "Region" } }] },
                },
            },
        });
        const region = wrapper.get("[data-oriel-section-after-header]");
        const row = region.element.parentElement!;
        const title = wrapper.get('[data-slot="card-title"]').element.parentElement!;

        // The row wraps and the title block holds a 16rem basis, so a region that cannot fit beside
        // it drops below instead of squeezing it (the pixels are a browser fact).
        expect(row.className).toContain("flex-wrap");
        expect(title.parentElement).toBe(row);
        expect(title.className).toContain("basis-64");
        expect(region.classes()).toContain("shrink-0");
        expect(region.classes()).toContain("max-w-full");
    });
});
