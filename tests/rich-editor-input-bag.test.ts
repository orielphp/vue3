import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

// extraInputAttributes() on the rich editor. v5 binds the bag on the editor's main container, the
// element that holds the editing surface, and not on the contenteditable itself: that element here
// is the div Tiptap mounts into. The author's attributes must not clobber the component's own
// classes, and the textbox inside keeps its own name and role.
const node = (extraInputAttributes?: Record<string, unknown>, extra: Record<string, unknown> = {}): OrielNode => ({
    type: "rich-editor",
    props: { name: "body", label: "Body", ...(extraInputAttributes === undefined ? {} : { extraInputAttributes }), ...extra },
});

async function mounted(first: OrielNode) {
    const wrapper = mount(OrielNodeRenderer, { props: { node: first }, attachTo: document.body });

    await vi.waitFor(() => expect(wrapper.find(".ProseMirror").exists()).toBe(true));
    await flushPromises();

    return wrapper;
}

afterEach(() => {
    document.body.innerHTML = "";
});

describe("the rich editor's input bag", () => {
    it("lands on the container the editing surface mounts into, once, and nowhere else", async () => {
        const wrapper = await mounted(node({ "data-testid": "editor-main", class: "author-class", onfocus: "void 0" }));
        const main = wrapper.get("[data-testid='editor-main']");

        expect(wrapper.findAll("[data-testid='editor-main']")).toHaveLength(1);
        expect(main.element.querySelector(".ProseMirror")).not.toBeNull();
        expect(main.element.matches(".oriel-rich-editor")).toBe(true);
        expect(main.attributes("onfocus")).toBe("void 0");
        expect(wrapper.get('[data-slot="field"]').attributes("data-testid")).toBeUndefined();
    });

    it("merges the class with the component's own and leaves the textbox's own attributes alone", async () => {
        const wrapper = await mounted(node({ class: "author-class", "aria-label": "hijack" }));
        const main = wrapper.get(".oriel-rich-editor");

        expect(main.classes()).toEqual(expect.arrayContaining(["author-class", "oriel-rich-editor", "rounded-b-md", "border"]));

        const textbox = wrapper.get(".ProseMirror");

        expect(textbox.attributes("role")).toBe("textbox");
        expect(textbox.attributes("aria-label")).toBe("Body");
        expect(textbox.classes()).toEqual(expect.arrayContaining(["oriel-prose", "min-h-40", "focus:outline-none"]));
    });

    it("keeps the wrapper bag apart and draws no bag where the author set none", async () => {
        const wrapper = await mounted(node({ "data-a": "control" }, { extraFieldWrapperAttributes: { "data-b": "wrapper" } }));

        expect(wrapper.get('[data-slot="field"]').attributes("data-b")).toBe("wrapper");
        expect(wrapper.get('[data-slot="field"]').attributes("data-a")).toBeUndefined();
        expect(wrapper.get(".oriel-rich-editor").attributes("data-a")).toBe("control");

        const plain = await mounted(node());

        expect(plain.find(".oriel-rich-editor").attributes("data-a")).toBeUndefined();
    });

    it("follows a changed bag after the editor has mounted, and drops a key that left it", async () => {
        const wrapper = await mounted(node({ "data-a": "1", class: "first" }));

        await wrapper.setProps({ node: node({ "data-b": "2", class: "second" }) });
        await flushPromises();

        const main = wrapper.get(".oriel-rich-editor");

        expect(main.attributes("data-a")).toBeUndefined();
        expect(main.attributes("data-b")).toBe("2");
        expect(main.classes()).toEqual(expect.arrayContaining(["second", "oriel-rich-editor"]));
        expect(main.classes()).not.toContain("first");
        expect(main.element.querySelector(".ProseMirror")).not.toBeNull();
    });
});
