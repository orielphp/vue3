import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

// v5's base extraAttributes() on the non-form layout containers: the bag lands on the element each
// container draws as its own, once, bound after the component's own attributes so the author's key
// wins and `class` concatenates. A tab's bag also lands on its trigger, as v5 binds it on both.
const text: OrielNode = { type: "text", props: { content: "Hi" } };
const BAG = { "data-testid": "bagged", onfocus: "void 0", class: "author-class" };

const CONTAINERS: Array<[string, OrielNode, string]> = [
    ["section", { type: "section", props: { heading: "S" }, children: [text] }, "card"],
    ["grid", { type: "grid", children: [text] }, ""],
    ["flex", { type: "flex", children: [text] }, "flex"],
    ["sticky flex", { type: "flex", props: { sticky: true }, children: [text] }, "flex"],
    ["fieldset", { type: "fieldset", props: { label: "F" }, children: [text] }, "field-set"],
    ["tabs", { type: "tabs", children: [{ type: "tab", key: "a", props: { label: "A" }, children: [text] }] }, "tabs"],
    ["wizard", { type: "wizard", children: [{ type: "step", key: "one", props: { label: "One" }, children: [text] }] }, "wizard"],
    ["callout", { type: "callout", props: { heading: "C" } }, "alert"],
    ["empty-state", { type: "empty-state", props: { heading: "E" } }, "card"],
    ["fused-group", { type: "fused-group", props: { label: "G" }, children: [text] }, "fused-group"],
    ["infolist", { type: "infolist", children: [text] }, "infolist"],
];

const withBag = (node: OrielNode, bag: Record<string, unknown>): OrielNode => ({ ...node, props: { ...node.props, extraAttributes: bag } });

describe.each(CONTAINERS)("%s", (_name, node, slot) => {
    it("takes the bag on its own element, once, and keeps its data-slot", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: withBag(node, BAG) }, attachTo: document.body });
        const landed = wrapper.findAll("[data-testid='bagged']");

        expect(landed).toHaveLength(1);
        expect(landed[0]!.attributes("onfocus")).toBe("void 0");
        expect(landed[0]!.classes()).toContain("author-class");

        if (slot !== "") {
            expect(landed[0]!.attributes("data-slot")).toBe(slot);
        }
        wrapper.unmount();
    });

    it("lets the author's data-slot win, and draws no bag when none is set", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: withBag(node, { "data-slot": "mine" }) } });

        expect(wrapper.find('[data-slot="mine"]').exists()).toBe(true);
        expect(mount(OrielNodeRenderer, { props: { node } }).find("[data-testid='bagged']").exists()).toBe(false);
    });
});

describe("a tab and a step", () => {
    it("binds the tab's bag on its trigger and its panel", () => {
        const node: OrielNode = { type: "tabs", children: [withBag({ type: "tab", key: "a", props: { label: "A" }, children: [text] }, BAG)] };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.get("[role='tab']").attributes("data-testid")).toBe("bagged");
        expect(wrapper.get("[role='tabpanel']").attributes("data-testid")).toBe("bagged");
        expect(wrapper.get("[role='tabpanel']").attributes("data-oriel-tab-panel")).toBe("a");
    });

    it("binds the step's bag on its panel and not on the indicator", () => {
        const node: OrielNode = { type: "wizard", children: [withBag({ type: "step", key: "one", props: { label: "One" }, children: [text] }, BAG)] };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const landed = wrapper.findAll("[data-testid='bagged']");

        expect(landed).toHaveLength(1);
        expect(landed[0]!.attributes("role")).toBe("group");
    });
});

it("covers every container the server gives the setter", () => {
    expect(CONTAINERS.filter(([name]) => name !== "sticky flex")).toHaveLength(10);
});
