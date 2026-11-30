import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

// Three things the round 15 visual review saw, drawn as v5 draws them. The paint itself (a border
// around the affixes, a clear swatch well) is the playground browser suite's; these prove the tree.

afterEach(() => {
    document.body.innerHTML = "";
});

const action = (key: string, props: Record<string, unknown> = {}): OrielNode => ({ type: "action", key, props: { label: key, action: `/${key}`, ...props } });

async function draw(node: OrielNode) {
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
    await flushPromises();

    return wrapper;
}

describe("a field's affixes, inside the input's border (v5 input/wrapper.css)", () => {
    it("draws the border on the wrapper, the affixes inside it behind a divider, and strips the input's own", async () => {
        const wrapper = await draw({
            type: "text-input",
            props: { name: "code", label: "Code", prefix: "$" },
            slots: { "prefix-actions": [action("clear", { icon: "x", variant: "iconButton" })], "suffix-actions": [action("suggest", { icon: "x", variant: "iconButton" })] },
        });
        const box = wrapper.get('[data-slot="affixes"]');

        expect(box.classes()).toEqual(expect.arrayContaining(["has-[[data-slot=input]]:border", "has-[[data-slot=input]]:rounded-lg", "has-[[data-slot=input]]:border-input"]));
        expect(box.find('[data-slot="input"]').exists()).toBe(true);

        const prefix = box.get('[data-slot="affix-prefix-region"]');
        const suffix = box.get('[data-slot="affix-suffix-region"]');
        expect(prefix.find('[data-slot="affix-prefix-actions"]').exists()).toBe(true);
        expect(prefix.find('[data-slot="affix-prefix"]').text()).toBe("$");
        expect(prefix.classes()).toContain("group-has-[[data-slot=input]]/affixes:border-e");
        expect(suffix.find('[data-slot="affix-suffix-actions"]').exists()).toBe(true);
        expect(suffix.classes()).toContain("group-has-[[data-slot=input]]/affixes:border-s");

        const content = box.get('[data-slot="input"]').element.parentElement!;
        expect(content.className).toContain("[&_[data-slot=input]]:border-0!");
    });

    it("keeps an entry's inline affixes free of the box", async () => {
        const wrapper = await draw({ type: "text-entry", props: { label: "Days", value: "1.0", suffix: " days" } });

        expect(wrapper.get('[data-slot="affixes"]').classes()).not.toContain("has-[[data-slot=input]]:border");
        expect(wrapper.get('[data-slot="affix-suffix-region"]').classes()).toEqual(["contents"]);
    });
});

describe("a hint action (v5 Field::configureChildSchema, LINK_VIEW, Size::Small)", () => {
    it("draws a hint action as a small link, and keeps a variant the author chose", async () => {
        const wrapper = await draw({
            type: "text-input",
            props: { name: "code", label: "Code" },
            slots: { "after-label": [action("suggest"), action("solid", { variant: "button" })] },
        });
        const [suggest, solid] = wrapper.findAll('[data-slot="field"] button');

        expect(suggest!.attributes("data-variant")).toBe("link");
        expect(suggest!.classes()).toContain("h-7");
        expect(solid!.attributes("data-variant")).not.toBe("link");
    });
});

describe("an empty colour picker (v5 .fi-fo-color-picker-preview.fi-empty)", () => {
    it("marks the swatch empty with no colour, so its well paints clear, and unmarks it with one", async () => {
        const empty = await draw({ type: "color-picker", props: { name: "color", label: "Color" } });
        const swatch = empty.get('[data-slot="color-swatch"]');

        expect(swatch.attributes("data-empty")).toBe("");
        expect(swatch.classes()).toContain("data-empty:[&::-webkit-color-swatch]:bg-transparent!");
        empty.unmount();

        const filled = await draw({ type: "color-picker", props: { name: "color", label: "Color", default: "#3b82f6" } });

        expect(filled.get('[data-slot="color-swatch"]').attributes("data-empty")).toBeUndefined();
    });
});

describe("an affixed control's box (round 16 visual review)", () => {
    it("is exactly the plain control's height: the box is h-8 with its border, the input fills it", async () => {
        const wrapper = await draw({ type: "text-input", props: { name: "budget", label: "Budget", prefix: "$" } });
        const box = wrapper.get('[data-slot="affixes"]');
        const content = box.get('[data-slot="input"]').element.parentElement!;

        expect(box.classes()).toContain("has-[[data-slot=input]]:h-8");
        expect(content.className).toContain("[&_[data-slot=input]]:h-full!");
    });

    it("strips the colour swatch's own border inside the box, and keeps it without affixes", async () => {
        const affixed = await draw({ type: "color-picker", props: { name: "tint", label: "Tint", prefix: "#" } });
        const content = affixed.get('[data-slot="color-swatch"]').element.closest('[data-slot="affixes"] > div.min-w-0')!;

        expect(content.className).toContain("[&_[data-slot=color-swatch]]:border-0!");

        const plain = await draw({ type: "color-picker", props: { name: "tint", label: "Tint" } });

        expect(plain.find('[data-slot="affixes"]').exists()).toBe(false);
        expect(plain.get('[data-slot="color-swatch"]').classes()).toContain("border");
    });
});

// v5 draws every affixed control inside one wrapper (support/resources/css/components/input/wrapper.css):
// the select and the tags input lose their own border inside the box, as the Input does.
describe("an affixed select or tags input, inside the box's border", () => {
    const options = [{ value: "us", label: "United States" }];

    async function boxed(node: OrielNode, mark: "fixed" | "grow") {
        const wrapper = await draw(node);
        const box = wrapper.get('[data-slot="affixes"]');
        const control = box.get(`[data-affix-control="${mark}"]`);
        const content = box.get('[data-slot="affix-prefix-region"]').element.nextElementSibling!;

        expect(box.classes()).toEqual(expect.arrayContaining([
            "has-[[data-affix-control]]:border",
            "has-[[data-affix-control]]:rounded-lg",
            "has-[[data-affix-control]]:border-input",
            "has-[[data-affix-control]]:items-stretch",
            "has-[[data-affix-control]:focus-visible]:ring-3",
            "has-[[data-affix-control]_:focus-visible]:ring-3",
            "has-[[data-affix-control][aria-invalid=true]]:border-destructive",
            "has-[[data-affix-control]_[aria-invalid=true]]:border-destructive",
        ]));
        expect(box.get('[data-slot="affix-prefix-region"]').classes()).toContain("group-has-[[data-affix-control]]/affixes:border-e");
        expect(content.className).toContain("[&_[data-affix-control]]:border-0!");
        expect(content.className).toContain("[&_[data-affix-control]]:ring-0!");
        expect(content.contains(control.element)).toBe(true);

        return { wrapper, content };
    }

    it("strips the select trigger's border and holds it at the plain trigger's height less the box's border", async () => {
        const { content } = await boxed({ type: "select", props: { name: "country", label: "Country", options, prefix: "To" } }, "fixed");

        expect(content.className).toContain("[&_[data-affix-control=fixed]]:h-[calc(var(--spacing)*8-2px)]!");
    });

    it.each<[string, OrielNode]>([
        ["a searchable select", { type: "select", props: { name: "country", label: "Country", options, searchable: true, prefix: "To" } }],
        ["a tags input", { type: "tags-input", props: { name: "tags", label: "Tags", prefix: "#" } }],
    ])("strips %s's anchor and keeps its own padding, the box's border taking the place of the anchor's", async (_label, node) => {
        const { content } = await boxed(node, "grow");

        expect(content.className).toContain("[&_[data-affix-control]]:border-0!");
        expect(content.className).not.toContain("[data-affix-control=grow]]:py-");
    });

    it("draws no box for a select without affixes, its trigger keeping its own border", async () => {
        const wrapper = await draw({ type: "select", props: { name: "country", label: "Country", options } });

        expect(wrapper.find('[data-slot="affixes"]').exists()).toBe(false);
        expect(wrapper.get('[data-slot="select-trigger"]').classes()).toContain("border");
    });
});
