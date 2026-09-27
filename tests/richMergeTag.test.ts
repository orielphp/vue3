import { Editor, mergeAttributes, Node } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { StarterKit } from "@tiptap/starter-kit";
import { Suggestion } from "@tiptap/suggestion";
import { afterEach, describe, expect, it } from "vitest";
import type { MergeTagDependencies } from "@/lib/richMergeTag";
import { createMergeTag, filterMergeTags, MERGE_TAG_DRAG_TYPE } from "@/lib/richMergeTag";

const TAGS = { name: "Full name", today: "Today's date", "entry_field:ab12": "Entry title" };

const renderer = { onStart: () => {}, onUpdate: () => {}, onKeyDown: () => false, onExit: () => {} };

let editor: Editor | null = null;

function makeEditor(content: string): Editor {
    const extension = createMergeTag(
        { Node, mergeAttributes, Plugin, PluginKey, Suggestion } as unknown as MergeTagDependencies,
        () => TAGS,
        renderer,
        "chip",
    );

    editor = new Editor({
        element: document.createElement("div"),
        content,
        extensions: [StarterKit, extension as Node],
    });

    return editor;
}

afterEach(() => {
    editor?.destroy();
    editor = null;
});

describe("filterMergeTags", () => {
    it("matches the id or the label, ignoring case and whitespace, as v5 does", () => {
        expect(filterMergeTags(TAGS, "").map((item) => item.id)).toEqual(["name", "today", "entry_field:ab12"]);
        expect(filterMergeTags(TAGS, "FULL").map((item) => item.id)).toEqual(["name"]);
        expect(filterMergeTags(TAGS, "fullname").map((item) => item.id)).toEqual(["name"]);
        expect(filterMergeTags(TAGS, "entry_f").map((item) => item.id)).toEqual(["entry_field:ab12"]);
        expect(filterMergeTags(TAGS, "zzz")).toEqual([]);
    });
});

describe("the mergeTag node", () => {
    it("stores the span with its id and no label, as v5 stores it", () => {
        const instance = makeEditor("<p>Hi <span data-type=\"mergeTag\" data-id=\"name\"></span></p>");

        expect(instance.getHTML()).toBe("<p>Hi <span data-type=\"mergeTag\" data-id=\"name\"></span></p>");
    });

    it("draws the label, or the id when the tag is not declared", () => {
        const instance = makeEditor(
            "<p><span data-type=\"mergeTag\" data-id=\"name\"></span> <span data-type=\"mergeTag\" data-id=\"gone\"></span></p>",
        );
        const chips = [...instance.view.dom.querySelectorAll("span[data-type=\"mergeTag\"]")];

        expect(chips.map((chip) => chip.textContent)).toEqual(["{{ Full name }}", "{{ gone }}"]);
        expect(chips.map((chip) => chip.getAttribute("data-id"))).toEqual(["name", "gone"]);
        expect(chips[0]?.getAttribute("contenteditable")).toBe("false");
        expect(chips[0]?.querySelectorAll("[aria-hidden=\"true\"]")).toHaveLength(2);
    });

    it("drops whatever a stored span carried inside it, since the node is an atom", () => {
        const instance = makeEditor(
            "<p><span data-type=\"mergeTag\" data-id=\"name\"><img src=\"x\" onerror=\"alert(1)\">Label</span></p>",
        );

        expect(instance.getHTML()).toBe("<p><span data-type=\"mergeTag\" data-id=\"name\"></span></p>");
    });

    it("escapes an id carrying markup characters", () => {
        const instance = makeEditor("<p><span data-type=\"mergeTag\" data-id=\"a&quot;&gt;&lt;b\"></span></p>");

        const parsed = new DOMParser().parseFromString(instance.getHTML(), "text/html").body;

        expect(parsed.querySelector("span")?.getAttribute("data-id")).toBe("a\"><b");
        expect(parsed.querySelector("b")).toBeNull();
        expect(parsed.querySelectorAll("*")).toHaveLength(2);
    });

    it("leaves a span of another type alone", () => {
        const instance = makeEditor("<p><span data-type=\"mention\" data-id=\"name\">x</span></p>");

        expect(instance.getHTML()).toBe("<p>x</p>");
    });

    it("renders as its label in plain text", () => {
        const instance = makeEditor("<p>Dear <span data-type=\"mergeTag\" data-id=\"name\"></span></p>");

        expect(instance.getText()).toBe("Dear {{ Full name }}");
    });

    it("turns back into {{ on Backspace, which reopens the list (v5)", () => {
        const instance = makeEditor("<p>A <span data-type=\"mergeTag\" data-id=\"name\"></span></p>");
        instance.commands.setTextSelection(instance.state.doc.content.size - 1);

        instance.commands.keyboardShortcut("Backspace");

        expect(instance.getHTML()).toBe("<p>A {{</p>");
    });

    it("accepts a drop only of a declared tag from its own drag type", () => {
        const instance = makeEditor("<p>Hello</p>");
        const dropProps = instance.view.someProp("handleDrop", (handler) => handler) as unknown;
        const handlers: Array<(view: unknown, event: unknown) => boolean> = [];
        instance.view.someProp("handleDrop", (handler) => {
            handlers.push(handler as (view: unknown, event: unknown) => boolean);

            return false;
        });
        const drop = (type: string, value: string) => ({
            clientX: 0,
            clientY: 0,
            preventDefault: () => {},
            dataTransfer: { getData: (asked: string) => (asked === type ? value : "") },
        });

        expect(dropProps).toBeDefined();
        expect(handlers.some((handler) => handler(instance.view, drop("text/plain", "name")))).toBe(false);
        expect(handlers.some((handler) => handler(instance.view, drop(MERGE_TAG_DRAG_TYPE, "undeclared")))).toBe(false);
        expect(handlers.some((handler) => handler(instance.view, drop(MERGE_TAG_DRAG_TYPE, "name")))).toBe(true);
    });

    it("treats inherited keys as undeclared, for the drop and for the label", () => {
        const instance = makeEditor("<p>Hi <span data-type=\"mergeTag\" data-id=\"constructor\"></span></p>");
        const handlers: Array<(view: unknown, event: unknown) => boolean> = [];
        instance.view.someProp("handleDrop", (handler) => {
            handlers.push(handler as (view: unknown, event: unknown) => boolean);

            return false;
        });
        const drop = (value: string) => ({
            clientX: 0,
            clientY: 0,
            preventDefault: () => {},
            dataTransfer: { getData: (asked: string) => (asked === MERGE_TAG_DRAG_TYPE ? value : "") },
        });

        for (const key of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
            expect(handlers.some((handler) => handler(instance.view, drop(key)))).toBe(false);
        }

        expect(instance.view.dom.querySelector("span[data-type=\"mergeTag\"]")?.textContent).toBe("{{ constructor }}");
    });
});
