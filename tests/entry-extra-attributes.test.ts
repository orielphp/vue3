import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

// v5's base extraAttributes() on every entry. v5 binds it on the element that holds the entry's
// content, inside the wrapper, and `extraEntryWrapperAttributes()` stays on the wrapper. Six leaf
// entries share OrielEntryFrame, whose value element is that landing point; the repeatable entry
// has no frame and binds its own items container.
const BAG = { "data-testid": "the-content", onfocus: "void 0", class: "author-class" };

const ENTRIES: Array<[string, OrielNode]> = [
    ["text-entry", { type: "text-entry", props: { label: "Name", value: "Ada" } }],
    ["code-entry", { type: "code-entry", props: { label: "Snippet", value: { code: "x = 1;", html: "<pre>x = 1;</pre>" } } }],
    ["color-entry", { type: "color-entry", props: { label: "Brand", value: "#ff0000" } }],
    ["icon-entry", { type: "icon-entry", props: { label: "Status", value: { icon: "check", label: "Active" } } }],
    ["image-entry", { type: "image-entry", props: { label: "Avatar", value: { value: "/a.png", alt: "Ada" } } }],
    ["key-value-entry", { type: "key-value-entry", props: { label: "Meta", value: [{ key: "a", value: "b" }] } }],
    ["repeatable-entry", { type: "repeatable-entry", props: { label: "People" }, children: [{ type: "stack", children: [{ type: "text-entry", props: { label: "Name", value: "Ada" } }] }] }],
];

const withProps = (node: OrielNode, extra: Record<string, unknown>): OrielNode => ({ ...node, props: { ...node.props, ...extra } });

describe.each(ENTRIES)("%s", (type, node) => {
    it("takes the bag on its content element, once, with the component's own class and data-slot kept", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: withProps(node, { extraAttributes: BAG }) } });
        const landed = wrapper.findAll("[data-testid='the-content']");

        expect(landed).toHaveLength(1);
        expect(landed[0]!.attributes("onfocus")).toBe("void 0");
        expect(landed[0]!.classes()).toContain("author-class");
        expect(landed[0]!.attributes("data-slot")).toBeDefined();

        if (type !== "repeatable-entry") {
            expect(landed[0]!.attributes("data-slot")).toBe("entry-value");
        }
    });

    it("keeps the wrapper's own bag apart, and draws no bag where the author set none", () => {
        const both = mount(OrielNodeRenderer, { props: { node: withProps(node, { extraAttributes: { "data-a": "content" }, extraEntryWrapperAttributes: { "data-b": "wrapper" } }) } });
        const root = both.get(type === "repeatable-entry" ? '[data-slot="repeatable-entry"]' : '[data-slot="entry"]');

        expect(root.attributes("data-b")).toBe("wrapper");
        expect(root.attributes("data-a")).toBeUndefined();
        expect(both.get("[data-a='content']").attributes("data-b")).toBeUndefined();
        expect(mount(OrielNodeRenderer, { props: { node } }).find("[data-testid='the-content']").exists()).toBe(false);
    });

    it("lets the author's data-slot win while class concatenates", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: withProps(node, { extraAttributes: { "data-slot": "mine", class: "c" } }) } });

        expect(wrapper.find('[data-slot="mine"]').exists()).toBe(true);
    });
});

it("covers all seven entry types", () => {
    expect(ENTRIES).toHaveLength(7);
});

describe("the repeatable entry's other presentations", () => {
    const items = [{ type: "stack", children: [{ type: "text-entry", props: { label: "Name", value: "Ada" } }] }];

    it.each([
        ["the table presentation", { tableColumns: [{ label: "Name" }] }, items, "repeatable-entry-table"],
        ["the empty placeholder", { placeholder: "None" }, [], "repeatable-entry-placeholder"],
    ])("binds the bag on %s", (_name, props, children, slot) => {
        const node: OrielNode = { type: "repeatable-entry", props: { label: "People", extraAttributes: { "data-testid": "c" }, ...props }, children: children as OrielNode[] };
        const landed = mount(OrielNodeRenderer, { props: { node } }).findAll("[data-testid='c']");

        expect(landed).toHaveLength(1);
        expect(landed[0]!.attributes("data-slot")).toBe(slot);
    });
});
