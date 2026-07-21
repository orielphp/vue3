import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

const textNode = (content: string): OrielNode => ({ type: "text", props: { content } });

describe("OrielGrid", () => {
    it("renders a two-column lg-up grid by default and wraps each child as a grid item", () => {
        const node: OrielNode = {
            type: "grid",
            children: [textNode("one"), textNode("two")],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const grid = wrapper.find(".grid");

        expect(grid.classes()).toEqual(expect.arrayContaining(["grid", "gap-4", "grid-cols-1", "lg:grid-cols-2"]));
        expect(grid.element.children).toHaveLength(2);
    });

    it("applies a child's columnSpan to its grid item wrapper", () => {
        const node: OrielNode = {
            type: "grid",
            props: { columns: 3 },
            children: [
                { type: "text", props: { content: "wide", columnSpan: 2 } },
                textNode("narrow"),
            ],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const items = wrapper.find(".grid").element.children;

        expect(items[0]?.className.split(" ")).toEqual(["col-span-1", "lg:col-span-2"]);
        expect(items[1]?.className).toBe("");
    });

    it("ignores a span outside a grid context by construction", () => {
        // A spanned node rendered outside any grid parent: the col-span
        // classes only ever land on grid item wrappers, so a stack child
        // carries none.
        const node: OrielNode = {
            type: "stack",
            children: [{ type: "text", props: { content: "spanned", columnSpan: 2 } }],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.html()).not.toContain("col-span");
    });
});

describe("OrielSection collapse", () => {
    const collapsibleNode = (collapsed = false): OrielNode => ({
        type: "section",
        props: { heading: "Advanced", collapsible: true, ...(collapsed ? { collapsed: true } : {}) },
        children: [textNode("secret")],
    });

    it("toggles the content and aria-expanded through the heading trigger", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: collapsibleNode() } });

        const trigger = wrapper.find("h2 button");
        const content = wrapper.find('[data-slot="card-content"]');

        expect(trigger.attributes("aria-expanded")).toBe("true");
        expect(trigger.attributes("aria-controls")).toBe(content.attributes("id"));
        expect((content.element as HTMLElement).style.display).not.toBe("none");

        await trigger.trigger("click");

        expect(trigger.attributes("aria-expanded")).toBe("false");
        expect((content.element as HTMLElement).style.display).toBe("none");

        await trigger.trigger("click");

        expect(trigger.attributes("aria-expanded")).toBe("true");
        expect((content.element as HTMLElement).style.display).not.toBe("none");
    });

    it("starts collapsed from the wire flag and keeps the content in the DOM", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: collapsibleNode(true) } });

        const content = wrapper.find('[data-slot="card-content"]');
        expect((content.element as HTMLElement).style.display).toBe("none");
        expect(content.text()).toBe("secret");

        await wrapper.find("h2 button").trigger("click");
        expect((content.element as HTMLElement).style.display).not.toBe("none");
    });

    it("renders a plain heading without the collapse flags", () => {
        const node: OrielNode = {
            type: "section",
            props: { heading: "Static" },
            children: [textNode("body")],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("h2").text()).toBe("Static");
        expect(wrapper.find("h2 button").exists()).toBe(false);
    });

    it("ignores the collapse flags on a heading-less section with a warning", () => {
        const node: OrielNode = {
            type: "section",
            props: { collapsible: true },
            children: [textNode("body")],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("button").exists()).toBe(false);
        expect(wrapper.text()).toBe("body");
        expect(spies.warn).toHaveBeenCalledOnce();
        spies.warn.mockClear();
    });
});

describe("layout nesting", () => {
    it("renders a section > grid > fieldset tree with spans on every level", () => {
        const node: OrielNode = {
            type: "section",
            props: { heading: "Layout" },
            children: [
                {
                    type: "grid",
                    children: [
                        textNode("cell"),
                        {
                            type: "fieldset",
                            props: { label: "Group", columnSpan: { "default": "full" } },
                            children: [textNode("inner")],
                        },
                    ],
                },
            ],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const fieldset = wrapper.find("fieldset");
        expect(fieldset.find("legend").text()).toBe("Group");
        expect(fieldset.element.parentElement?.className.split(" ")).toEqual(["col-span-full"]);

        // The fieldset's own content grid applies its two-column default.
        expect(fieldset.find(".grid").classes()).toEqual(
            expect.arrayContaining(["grid-cols-1", "lg:grid-cols-2"]),
        );
        expect(fieldset.text()).toContain("inner");
    });
});
