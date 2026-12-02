import { flushPromises, mount } from "@vue/test-utils";
import type { VueWrapper } from "@vue/test-utils";
import type { Editor } from "@tiptap/core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";


// Lower homes for properties the playground's OrielRichTailTest browser file proved in Chromium.
// The node is the playground's tail page editor: every tail tool, its palette, custom colours,
// resizable images and an editable alt.

const PALETTE = {
    brand: { label: "Brand", color: "#0b5cad", darkColor: "#7ab8ff" },
    red: { label: "Red", color: "oklch(0.577 0.245 27.325)", darkColor: "oklch(0.704 0.191 22.216)" },
    blue: { label: "Blue", color: "oklch(0.546 0.245 262.881)", darkColor: "oklch(0.707 0.165 254.624)" },
};

const TAIL_PROPS = {
    name: "body",
    label: "Body",
    toolbarButtons: [
        ["bold", "italic", "underline", "link", "textColor", "highlight", "small"],
        ["h2", "h3", "h4", "h5", "h6", "lead"],
        ["alignStart", "alignCenter", "alignEnd"],
        ["blockquote", "codeBlock", "bulletList", "orderedList", "details", "grid", "gridDelete"],
        ["table"],
        ["undo", "redo"],
    ],
    textColors: PALETTE,
    customTextColors: true,
    resizableImages: true,
    editableImageAlt: true,
};

type Mounted = { wrapper: VueWrapper; editor: Editor };

async function mountEditor(props: Record<string, unknown> = TAIL_PROPS): Promise<Mounted> {
    const node: OrielNode = { type: "rich-editor", props };
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
    await vi.waitFor(() => expect(document.body.querySelector(".ProseMirror")).not.toBeNull());
    await flushPromises();

    const editor = (document.body.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;

    return { wrapper, editor };
}

const button = (label: string) => document.body.querySelector<HTMLButtonElement>(`[role="toolbar"][aria-label="Formatting"] button[aria-label="${label}"]`)!;

async function press(label: string): Promise<void> {
    button(label).click();
    await flushPromises();
}

async function click(selector: string): Promise<void> {
    document.body.querySelector<HTMLElement>(selector)!.click();
    await flushPromises();
}

async function clickText(scope: string, text: string): Promise<void> {
    Array.from(document.body.querySelectorAll<HTMLButtonElement>(`${scope} button`)).find((b) => b.textContent?.trim() === text)!.click();
    await flushPromises();
}

async function input(selector: string, value: string, event = "input"): Promise<void> {
    const element = document.body.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
    element.value = value;
    element.dispatchEvent(new Event(event, { bubbles: true }));
    await flushPromises();
}

const attr = (selector: string, name: string) => document.body.querySelector(selector)?.getAttribute(name) ?? null;

/** happy-dom writes a style declaration without its trailing semicolon; Chromium's exact string is the browser suite's. */
const html = (editor: Editor) => editor.getHTML().replace(/;"/g, '"');

function positionOf(editor: Editor, type: string): number {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
        if (found === -1 && node.type.name === type) {
            found = pos;
        }
    });

    return found;
}

async function selectImage(editor: Editor, content = '<img src="/favicon.svg" alt="old" width="96" height="96">'): Promise<void> {
    editor.commands.setContent(content);
    editor.commands.setNodeSelection(positionOf(editor, "image"));
    await flushPromises();
}

const COLOR_PANEL = '[data-slot="rich-text-color"]';
const GRID_PANEL = '[data-slot="rich-grid"]';
const IMAGE_PANEL = '[data-slot="rich-image"]';

describe("the rich editor's colour tool (OrielRichTailTest)", () => {
    it("colours the selection from the palette, stores the exact style, and removes it again", async () => {
        const { editor } = await mountEditor();
        editor.commands.setContent("<p>hello</p>");
        editor.commands.selectAll();
        await flushPromises();

        expect(attr('[aria-label="Formatting"] button[aria-label="Text colour"]', "aria-expanded")).toBe("false");
        expect(attr('[aria-label="Formatting"] button[aria-label="Text colour"]', "aria-pressed")).toBeNull();

        await press("Text colour");

        expect(attr('[aria-label="Formatting"] button[aria-label="Text colour"]', "aria-expanded")).toBe("true");
        expect(Array.from(document.body.querySelectorAll(`${COLOR_PANEL} [data-slot="rich-color-swatch"]`)).map((b) => [b.getAttribute("aria-label"), b.getAttribute("aria-pressed")])).toEqual([
            ["Brand", "false"],
            ["Red", "false"],
            ["Blue", "false"],
        ]);

        await click(`${COLOR_PANEL} [aria-label="Red"]`);

        expect(html(editor)).toBe('<p><span class="oriel-color" data-color="red" style="--color: oklch(0.577 0.245 27.325); --dark-color: oklch(0.704 0.191 22.216)">hello</span></p>');
        expect(attr(`${COLOR_PANEL} [aria-label="Red"]`, "aria-pressed")).toBe("true");
        expect(attr(`${COLOR_PANEL} [aria-label="Brand"]`, "aria-pressed")).toBe("false");

        await click(`${COLOR_PANEL} [aria-label="Blue"]`);

        expect(html(editor)).toContain('data-color="blue"');
        expect(html(editor)).not.toContain('data-color="red"');

        await clickText(COLOR_PANEL, "Remove colour");

        expect(html(editor)).toBe("<p>hello</p>");
    });

    it("stores a custom colour as its own name with the one value for both modes", async () => {
        const { editor } = await mountEditor();
        editor.commands.setContent("<p>hello</p>");
        editor.commands.selectAll();
        await press("Text colour");

        await input('[data-slot="rich-custom-color"]', "#7a3e00", "change");

        expect(html(editor)).toBe('<p><span class="oriel-color" data-color="#7a3e00" style="--color: #7a3e00; --dark-color: #7a3e00">hello</span></p>');
    });

    it("recolours the run the caret is in rather than inserting a nested one", async () => {
        const { editor } = await mountEditor();
        editor.commands.setContent('<p>one <span class="oriel-color" data-color="red">two</span> three</p>');
        editor.commands.setTextSelection(7);
        await press("Text colour");
        await click(`${COLOR_PANEL} [aria-label="Blue"]`);

        const stored = html(editor);

        expect(stored.split("oriel-color").length - 1).toBe(1);
        expect(stored).toContain('data-color="blue"');
        expect(stored).toContain(">two</span> three");
    });

    it("draws the picker's custom colour control only when the field asked for custom colours", async () => {
        await mountEditor();
        await press("Text colour");

        expect(document.body.querySelector('[data-slot="rich-custom-color"]')).not.toBeNull();
        document.body.innerHTML = "";

        await mountEditor({ ...TAIL_PROPS, customTextColors: false });
        await press("Text colour");

        expect(document.body.querySelector(COLOR_PANEL)).not.toBeNull();
        expect(document.body.querySelector('[data-slot="rich-custom-color"]')).toBeNull();
    });
});

describe("the rich editor's tail toggles (OrielRichTailTest)", () => {
    it("toggles h4 to h6, highlight, small and lead, each as the stored element the belt keeps", async () => {
        const { editor } = await mountEditor();

        for (const level of [4, 5, 6]) {
            editor.commands.setContent("<p>x</p>");
            editor.commands.setTextSelection(1);
            await press(`Heading ${level}`);

            expect(html(editor).startsWith(`<h${level}>x</h${level}>`)).toBe(true);
            expect(button(`Heading ${level}`).getAttribute("aria-pressed")).toBe("true");
        }

        for (const [label, expected] of [["Highlight", "<p><mark>x</mark></p>"], ["Small text", "<p><small>x</small></p>"]] as const) {
            editor.commands.setContent("<p>x</p>");
            editor.commands.selectAll();
            await press(label);

            expect(html(editor)).toBe(expected);

            await press(label);

            expect(html(editor)).toBe("<p>x</p>");
        }

        editor.commands.setContent("<p>x</p>");
        editor.commands.setTextSelection(1);
        await press("Lead paragraph");

        expect(html(editor)).toContain('<div class="oriel-lead"><p>x</p></div>');
    });

    it("wraps the selection in details and takes it off again from inside", async () => {
        const { editor } = await mountEditor();
        editor.commands.setContent("<p>secret</p>");
        editor.commands.setTextSelection(1);
        await press("Collapsible details");

        const stored = html(editor);

        expect(stored).toContain("<details>");
        expect(stored).toContain("<summary>");
        expect(stored).toContain('data-type="detailsContent"');
        expect(stored).toContain("secret");

        const toggle = document.body.querySelector<HTMLButtonElement>('.ProseMirror [data-type="details"] > button[aria-label]');
        expect(toggle).not.toBeNull();

        const content = () => document.body.querySelector('.ProseMirror [data-type="detailsContent"]')!.hasAttribute("hidden");
        const closed = content();
        toggle!.click();
        await flushPromises();

        expect(content()).toBe(!closed);
    });
});

describe("the rich editor's columns tool (OrielRichTailTest)", () => {
    it("inserts a column layout from the preset, the breakpoint and the count, and closes its panel", async () => {
        const { editor } = await mountEditor();
        editor.commands.setContent("<p>x</p>");
        await press("Columns");

        expect(document.body.querySelector(GRID_PANEL)).not.toBeNull();
        expect(button("Columns").getAttribute("aria-expanded")).toBe("true");
        expect(document.body.querySelectorAll<HTMLSelectElement>(`${GRID_PANEL} select`)[0]!.options.length).toBe(9);

        await input(`${GRID_PANEL} select`, "three", "change");
        await clickText(GRID_PANEL, "Insert columns");

        const stored = html(editor);

        expect(stored).toContain('<div class="oriel-grid" data-cols="3" data-from-breakpoint="lg">');
        expect(stored.split('class="oriel-grid-col" data-col-span="1"').length - 1).toBe(3);
        expect(document.body.querySelector(GRID_PANEL)).toBeNull();
        expect(button("Columns").getAttribute("aria-expanded")).toBe("false");
    });

    it("inserts an asymmetric layout, and caps the widths at the twelve tracks by the one changed last", async () => {
        const { editor } = await mountEditor();
        editor.commands.setContent("<p>x</p>");
        await press("Columns");
        await input(`${GRID_PANEL} select`, "two_start_third", "change");
        await clickText(GRID_PANEL, "Insert columns");

        expect(html(editor)).toContain('data-cols="3"');
        expect(html(editor)).toContain('data-col-span="1"');
        expect(html(editor)).toContain('data-col-span="2"');

        editor.commands.setContent("<p>x</p>");
        await press("Columns");
        const box = document.body.querySelector<HTMLInputElement>(`${GRID_PANEL} input[type=checkbox]`)!;
        if (!box.checked) {
            box.click();
            await flushPromises();
        }

        for (const [index, value] of [[0, "10"], [1, "10"]] as const) {
            const span = document.body.querySelectorAll<HTMLInputElement>(`${GRID_PANEL} input[type=number]`)[index]!;
            span.value = value;
            span.dispatchEvent(new Event("input", { bubbles: true }));
            span.dispatchEvent(new Event("change", { bubbles: true }));
            await flushPromises();
        }

        expect(Array.from(document.body.querySelectorAll<HTMLInputElement>(`${GRID_PANEL} input[type=number]`)).map((i) => i.value)).toEqual(["2", "10"]);

        await clickText(GRID_PANEL, "Insert columns");

        expect(html(editor)).toContain('data-cols="12"');
    });

    it("offers deleting a layout only from inside one, and removes it", async () => {
        const { editor } = await mountEditor();
        editor.commands.setContent('<p>outside</p><div class="oriel-grid" data-cols="2" data-from-breakpoint="md"><div class="oriel-grid-col" data-col-span="1"><p>a</p></div><div class="oriel-grid-col" data-col-span="1"><p>b</p></div></div>');
        editor.commands.setTextSelection(1);
        await flushPromises();

        expect(button("Delete columns").getAttribute("aria-disabled")).toBe("true");
        expect(button("Delete columns").disabled).toBe(false);

        await press("Delete columns");

        expect(html(editor)).toContain("oriel-grid");

        let inside = 0;
        editor.state.doc.descendants((node, position) => {
            if (node.isText && node.text === "a") {
                inside = position + 1;
            }
        });
        editor.commands.setTextSelection(inside);
        await flushPromises();

        expect(button("Delete columns").getAttribute("aria-disabled")).toBeNull();

        await press("Delete columns");

        expect(html(editor)).not.toContain("oriel-grid");
        expect(html(editor)).toContain("outside");
    });
});

describe("the rich editor's image panel (OrielRichTailTest)", () => {
    it("shows the image panel for a selected image and edits its alt through the editor", async () => {
        const { editor } = await mountEditor();
        await selectImage(editor);

        expect(document.body.querySelector(IMAGE_PANEL)).not.toBeNull();
        expect(document.body.querySelector<HTMLInputElement>(`${IMAGE_PANEL} [data-slot="rich-image-alt"]`)!.value).toBe("old");
        expect(attr(`${IMAGE_PANEL} [data-slot="rich-image-alt"]`, "maxlength")).toBe("1000");

        await input(`${IMAGE_PANEL} [data-slot="rich-image-alt"]`, "A new description");

        expect(html(editor)).toContain('alt="A new description"');

        await input(`${IMAGE_PANEL} [data-slot="rich-image-alt"]`, "");

        expect(html(editor)).toContain('alt=""');
    });

    it("draws the image panel only while an image is selected", async () => {
        const { editor } = await mountEditor();
        editor.commands.setContent("<p>no image</p>");
        editor.commands.setTextSelection(1);
        await flushPromises();

        expect(document.body.querySelector(IMAGE_PANEL)).toBeNull();

        await selectImage(editor);

        expect(document.body.querySelector(IMAGE_PANEL)).not.toBeNull();
    });

    it("sets a width from the keyboard, keeps the ratio by clearing the height, and clears both together", async () => {
        const { editor } = await mountEditor();
        await selectImage(editor);

        await input(`${IMAGE_PANEL} [data-slot="rich-image-width"]`, "200", "change");

        expect(html(editor)).toContain('width="200"');
        expect(html(editor)).not.toContain("height=");
        expect(html(editor)).not.toContain("style=");

        await input(`${IMAGE_PANEL} [data-slot="rich-image-width"]`, "", "change");

        expect(html(editor)).not.toContain("width=");
        expect(html(editor)).not.toContain("height=");
    });

    it("has no handles and no image panel on a field that did not ask for them, which is the control", async () => {
        const { editor } = await mountEditor({ name: "body", label: "Body" });
        await selectImage(editor, '<img src="/favicon.svg" alt="a" width="96">');

        expect(document.body.querySelector("[data-resize-handle]")).toBeNull();
        expect(document.body.querySelector(IMAGE_PANEL)).toBeNull();
        document.body.innerHTML = "";

        // The control: the tail field draws both for the same image.
        const tail = await mountEditor();
        await selectImage(tail.editor, '<img src="/favicon.svg" alt="a" width="96">');

        expect(document.body.querySelector("[data-resize-handle]")).not.toBeNull();
        expect(document.body.querySelector(IMAGE_PANEL)).not.toBeNull();
    });
});

describe("the displayed rich content (OrielRichTailTest)", () => {
    it("opens and closes a displayed details block natively", async () => {
        const node: OrielNode = {
            type: "text-entry",
            props: { label: "Saved content", value: { html: '<details><summary>More</summary><div data-type="detailsContent"><p>secret</p></div></details>' } },
        };
        mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        await flushPromises();

        const details = document.body.querySelector<HTMLDetailsElement>(".oriel-prose:not(.ProseMirror) details")!;

        expect(details).toBeInstanceOf(HTMLDetailsElement);
        expect(details.open).toBe(false);

        details.querySelector<HTMLElement>(":scope > summary")!.click();
        await flushPromises();

        expect(details.open).toBe(true);
    });
});

describe("the rich editor's toolbar with the tail tools (OrielRichTailTest)", () => {
    it("stays one tab stop with the new buttons, and the arrow keys rove across them", async () => {
        await mountEditor();
        const toolbar = '[role="toolbar"][aria-label="Formatting"]';

        expect(document.body.querySelectorAll(`${toolbar} button[tabindex="0"]`).length).toBe(1);
        expect(document.body.querySelectorAll(`${toolbar} button`).length).toBeGreaterThan(25);
        expect(button("Delete columns").disabled).toBe(false);
        expect(button("Delete columns").getAttribute("tabindex")).toBe("-1");

        const first = document.body.querySelector<HTMLButtonElement>(`${toolbar} button[tabindex="0"]`)!;
        first.focus();
        first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        await flushPromises();

        expect(first.getAttribute("tabindex")).toBe("-1");
        expect(document.body.querySelectorAll(`${toolbar} button[tabindex="0"]`).length).toBe(1);
        expect(document.activeElement).toBe(document.body.querySelector(`${toolbar} button[tabindex="0"]`));
    });
});
