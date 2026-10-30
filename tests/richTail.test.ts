import { Editor, Mark, mergeAttributes, Node } from "@tiptap/core";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { Highlight } from "@tiptap/extension-highlight";
import { Image } from "@tiptap/extension-image";
import { StarterKit } from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";

import { createGrid, createLead, createSmall, createTextColor, imageAttributes } from "@/lib/richTail";
import { withoutLinkClass } from "@/lib/richLinkBelt";
import type { TailDependencies, TextColorEntry } from "@/lib/richTail";

// Real Tiptap, real schema: what the editor reads from a stored document and what it writes back.
// The server's belt keeps only these shapes, so a round trip that rewrites one is the editor
// agreeing with the belt rather than disagreeing with it on display.

const deps = { Node, Mark, mergeAttributes } as unknown as TailDependencies;

const PALETTE: Record<string, TextColorEntry> = {
    red: { label: "Red", color: "oklch(0.577 0.245 27.325)", darkColor: "oklch(0.704 0.191 22.216)" },
    brand: { label: "Brand", color: "#123456" },
};

function build(content: string, palette: Record<string, TextColorEntry> = PALETTE): Editor {
    const { grid, gridColumn } = createGrid(deps);
    const ImageWithAttributes = Image.extend({
        addAttributes() {
            return { ...(this as unknown as { parent?: () => Record<string, unknown> }).parent?.(), ...imageAttributes() };
        },
    });

    return new Editor({
        content,
        extensions: [
            StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] } }),
            Highlight,
            Details,
            DetailsSummary,
            DetailsContent,
            createSmall(deps) as typeof ImageWithAttributes,
            createLead(deps) as typeof ImageWithAttributes,
            createTextColor(deps, () => palette) as typeof ImageWithAttributes,
            grid as typeof ImageWithAttributes,
            gridColumn as typeof ImageWithAttributes,
            ImageWithAttributes,
        ],
    });
}

/**
 * happy-dom reserialises a style attribute with a trailing semicolon, which Chromium (where the
 * playground's browser suite proves the stored string) does not. The belt keeps only the exact
 * shape, so the shape is asserted there; here it is compared without the artifact.
 */
/**
 * The tail's own commands are not in Tiptap's `ChainedCommands` type, which is closed over its own
 * extensions.
 */
type TailChain = {
    run(): boolean;
    selectAll(): TailChain;
    setTextColor(attributes: { color: string }): TailChain;
    unsetTextColor(): TailChain;
    toggleLead(): TailChain;
    insertGrid(options: { columns: number[]; fromBreakpoint?: string }): TailChain;
};

const chain = (editor: Editor): TailChain => editor.chain() as unknown as TailChain;

/**
 * Tiptap's own merge writes one trailing semicolon after a style, in Chromium as here; the server's
 * belt keeps exactly that.
 */
const roundTrip = (content: string, palette?: Record<string, TextColorEntry>) => build(content, palette).getHTML();

describe("text colour", () => {
    it("writes the palette name and both shades, as the server's belt keeps them", () => {
        expect(roundTrip('<p><span class="oriel-color" data-color="red">x</span></p>')).toBe(
            '<p><span class="oriel-color" data-color="red" style="--color: oklch(0.577 0.245 27.325); --dark-color: oklch(0.704 0.191 22.216);">x</span></p>',
        );
    });

    it("uses the one colour for both modes when the palette entry has no dark shade", () => {
        expect(roundTrip('<p><span class="oriel-color" data-color="brand">x</span></p>')).toContain("--color: #123456; --dark-color: #123456;");
    });

    it("writes a colour that is its own name, which is how a custom pick is stored", () => {
        expect(roundTrip('<p><span class="oriel-color" data-color="#0ea5e9">x</span></p>')).toContain('data-color="#0ea5e9" style="--color: #0ea5e9; --dark-color: #0ea5e9;"');
    });

    it("replaces a reader's own style rather than carrying it", () => {
        const html = roundTrip('<p><span class="oriel-color" data-color="red" style="position:fixed;inset:0">x</span></p>');

        expect(html).not.toContain("position");
        expect(html).toContain("--color: oklch(");
    });

    it.each([
        ["a name with a quote", '<p><span class="oriel-color" data-color="a&quot;b">x</span></p>'],
        ["no data-color", '<p><span class="oriel-color">x</span></p>'],
        ["an injected value", '<p><span class="oriel-color" data-color="red;position:fixed">x</span></p>'],
    ])("drops the mark but keeps the text for %s", (_label, stored) => {
        expect(roundTrip(stored)).toBe("<p>x</p>");
    });

    it("paints nothing for a name that is neither in the palette nor a colour, and keeps the name", () => {
        const html = roundTrip('<p><span class="oriel-color" data-color="no-such-name">x</span></p>');

        expect(html).toBe('<p><span class="oriel-color" data-color="no-such-name">x</span></p>');
    });

    it("does not read an inherited key as a palette entry, but as the keyword it is", () => {
        const html = roundTrip('<p><span class="oriel-color" data-color="constructor">x</span></p>');

        // The server reads the same name as the same keyword, which paints nothing. What matters
        // is that Object.prototype.constructor never reaches a style.
        expect(html).toContain('style="--color: constructor; --dark-color: constructor;"');
    });

    it("reads only the palette's own keys, so a polluted prototype never reaches a style", () => {
        // `Object.prototype.color` is what a prototype pollution elsewhere on the page would write;
        // the palette entry for `constructor` would inherit it without an own-key check.
        Object.defineProperty(Object.prototype, "color", { value: "#abcdef", configurable: true, writable: true });

        try {
            expect(roundTrip('<p><span class="oriel-color" data-color="constructor">x</span></p>')).not.toContain("#abcdef");
            // POSITIVE CONTROL: the pollution is live, so a read that ignored own keys would see
            // it.
            expect(({} as { color?: string }).color).toBe("#abcdef");
        } finally {
            delete (Object.prototype as { color?: string }).color;
        }
    });

    it("sets and unsets the mark through its commands", () => {
        const editor = build("<p>hello</p>");

        chain(editor).selectAll().setTextColor({ color: "red" }).run();
        expect(editor.getHTML()).toContain('data-color="red"');

        chain(editor).selectAll().unsetTextColor().run();
        expect(editor.getHTML()).toBe("<p>hello</p>");
    });
});

describe("commands the panel does not reach", () => {
    it("refuses a colour the belt would not carry", () => {
        const editor = build("<p>hello</p>");

        chain(editor).selectAll().setTextColor({ color: "red; x:url(y)" }).run();
        expect(editor.getHTML()).toBe("<p>hello</p>");

        chain(editor).selectAll().setTextColor({ color: "red" }).run();
        expect(editor.getHTML()).toContain('data-color="red"');
    });

    it("refuses a grid outside the twelve tracks or with a span it cannot draw, and falls back from an unknown breakpoint", () => {
        const editor = build("<p></p>");

        chain(editor).insertGrid({ columns: [9, 9] }).run();
        chain(editor).insertGrid({ columns: [0, 1] }).run();
        chain(editor).insertGrid({ columns: [] }).run();
        expect(editor.getHTML()).not.toContain("oriel-grid");

        chain(editor).insertGrid({ columns: [1, 2], fromBreakpoint: "evil" }).run();
        expect(editor.getHTML()).toContain('data-cols="3" data-from-breakpoint="lg"');
    });
});

describe("lead, small, highlight and the heading levels", () => {
    it("round-trips the lead block under the prefixed class", () => {
        expect(roundTrip('<div class="oriel-lead"><p>x</p></div>')).toBe('<div class="oriel-lead"><p>x</p></div>');
    });

    it("toggles the lead around a paragraph", () => {
        const editor = build("<p>x</p>");

        chain(editor).selectAll().toggleLead().run();
        expect(editor.getHTML()).toContain('<div class="oriel-lead"><p>x</p></div>');

        // With the caret inside the lead, as a reader toggles it off: a selection that also covers
        // the trailing paragraph is not "inside" it, and wraps again.
        editor.commands.setTextSelection(2);
        chain(editor).toggleLead().run();
        expect(editor.getHTML()).not.toContain("oriel-lead");
        expect(editor.getHTML()).toContain("<p>x</p>");
    });

    it("round-trips small, highlight and h4 to h6", () => {
        expect(roundTrip("<p><small>s</small><mark>m</mark></p><h4>a</h4><h5>b</h5><h6>c</h6>")).toBe(
            "<p><small>s</small><mark>m</mark></p><h4>a</h4><h5>b</h5><h6>c</h6>",
        );
    });
});

describe("grid", () => {
    const grid = (attributes: string, span = "1") =>
        `<div class="oriel-grid" ${attributes}><div class="oriel-grid-col" data-col-span="${span}"><p>a</p></div><div class="oriel-grid-col" data-col-span="2"><p>b</p></div></div>`;

    it("round-trips the column count, the breakpoint and each span", () => {
        const html = grid('data-cols="3" data-from-breakpoint="md"');

        expect(roundTrip(html)).toBe(html);
    });

    it("falls back to v5's defaults for a value outside what the stylesheet defines", () => {
        expect(roundTrip(grid('data-cols="99" data-from-breakpoint="evil"'))).toContain('data-cols="2" data-from-breakpoint="lg"');
        expect(roundTrip(grid('data-cols="3; x"'))).toContain('data-cols="2"');
        expect(roundTrip(grid('data-cols="3"', "13"))).toContain('data-col-span="1"');
    });

    it("inserts a grid whose count is the sum of its spans", () => {
        const editor = build("<p></p>");

        chain(editor).insertGrid({ columns: [1, 2], fromBreakpoint: "md" }).run();

        const html = editor.getHTML();

        expect(html).toContain('class="oriel-grid" data-cols="3" data-from-breakpoint="md"');
        expect(html).toContain('data-col-span="2"');
    });

    it("deletes the grid it is in", () => {
        const editor = build("<p>x</p>");

        chain(editor).insertGrid({ columns: [1, 1] }).run();
        expect(editor.getHTML()).toContain("oriel-grid");

        // Inside the first column's paragraph, which is where the toolbar's delete is offered.
        editor.commands.setTextSelection(3);
        expect(editor.isActive("grid")).toBe(true);

        editor.chain().deleteNode("grid").run();
        expect(editor.getHTML()).not.toContain("oriel-grid");
    });
});

describe("details", () => {
    it("round-trips the summary and the content div", () => {
        const html = '<details><summary>More</summary><div data-type="detailsContent"><p>x</p></div></details>';

        expect(roundTrip(html)).toBe(html);
    });
});

describe("image attributes", () => {
    const image = (attributes: string) => `<img src="https://h.test/a.png" ${attributes}>`;

    it("round-trips a width and a height, and rounds the fractions a drag commits", () => {
        expect(roundTrip(image('alt="a" width="300" height="200"'))).toContain('width="300" height="200"');
        expect(roundTrip(image('alt="a" width="300.7"'))).toContain('width="301"');

        const editor = build(image('alt="a"'));

        editor.chain().setNodeSelection(0).run();
        editor.commands.updateAttributes("image", { width: 300.3333333, height: 199.6666667 });
        expect(editor.getHTML()).toContain('width="300" height="200"');
    });

    it("drops a dimension the belt would drop, rather than keeping it into content the display door strips", () => {
        for (const value of ["100000", "100%", "300px", "1e3", "0", "-5"]) {
            const html = roundTrip(image(`alt="a" width="${value}" height="${value}"`));

            expect(html).not.toContain("width=");
            expect(html).not.toContain("height=");
        }
    });

    it("never writes a style, which is what v5's resize does", () => {
        expect(roundTrip(image('alt="a" width="300" style="position:fixed"'))).not.toContain("style=");
    });

    it("cuts an alt to a thousand characters", () => {
        const html = roundTrip(image(`alt="${"a".repeat(1500)}"`));

        expect(html.match(/alt="(a+)"/)?.[1]).toHaveLength(1000);
    });

    it("updates the alt and the width through the editor's own command, and clears the sizes together", () => {
        const editor = build(image('alt="old"'));

        editor.chain().setNodeSelection(0).run();
        editor.commands.updateAttributes("image", { alt: "new", width: 320, height: null });
        expect(editor.getHTML()).toContain('alt="new" width="320"');

        editor.commands.updateAttributes("image", { width: null, height: null });
        expect(editor.getHTML()).not.toContain("width=");
    });
});

describe("a document v5 wrote", () => {
    // What v5's extensions write (extension-lead, -text-color, -grid, -grid-column): bare class
    // names, and a style on the grid and its columns. Read as Oriel's, written back as Oriel's.
    const V5_DOCUMENT =
        '<div class="lead"><p>intro</p></div>' +
        '<p><span class="color" data-color="red" style="--color: oklch(0.577 0.245 27.325); --dark-color: oklch(0.704 0.191 22.216)">hot</span></p>' +
        '<div class="grid-layout" data-cols="3" data-from-breakpoint="md" style="grid-template-columns: repeat(3, 1fr)">' +
        '<div class="grid-layout-col" data-col-span="1" style="grid-column: span 1;"><p>a</p></div>' +
        '<div class="grid-layout-col" data-col-span="2" style="grid-column: span 2;">' +
        '<div class="grid-layout" data-cols="2" data-from-breakpoint="md" style="grid-template-columns: repeat(2, 1fr)">' +
        '<div class="grid-layout-col" data-col-span="1"><p>n1</p></div><div class="grid-layout-col" data-col-span="1"><p>n2</p></div></div>' +
        "</div></div>";

    it("keeps lead, colour and a nested grid, writes only Oriel's classes, and drops v5's styles", () => {
        const html = roundTrip(V5_DOCUMENT);

        expect(html).toContain('<div class="oriel-lead"><p>intro</p></div>');
        expect(html).toContain('<span class="oriel-color" data-color="red" style="--color: oklch(0.577 0.245 27.325); --dark-color: oklch(0.704 0.191 22.216);">hot</span>');
        expect(html).toContain('<div class="oriel-grid" data-cols="3" data-from-breakpoint="md">');
        expect(html).toContain('<div class="oriel-grid-col" data-col-span="2"><div class="oriel-grid" data-cols="2" data-from-breakpoint="md">');
        expect(html.match(/oriel-grid-col"/g)).toHaveLength(4);
        expect(html).not.toMatch(/class="(lead|color|grid-layout|grid-layout-col)"/);
        expect(html).not.toContain("grid-layout");
        expect(html).not.toContain("grid-template-columns");
    });

    it("is stable on a second save", () => {
        const once = roundTrip(V5_DOCUMENT);

        expect(roundTrip(once)).toBe(once);
    });

    it("keeps the alias beside a utility class as the Oriel token alone, as the display door does", () => {
        expect(roundTrip('<div class="lead fixed inset-0"><p>x</p></div>')).toBe('<div class="oriel-lead"><p>x</p></div>');
    });

    it.each([
        ["lead on a paragraph", '<p class="lead">x</p>', "<p>x</p>"],
        ["colour on a div", '<div class="color" data-color="red"><p>x</p></div>', "<p>x</p>"],
        ["grid-layout on a span", '<p><span class="grid-layout">x</span></p>', "<p>x</p>"],
        ["a near name, leader", '<div class="leader"><p>x</p></div>', "<p>x</p>"],
        ["a near name, color-red", '<p><span class="color-red" data-color="red">x</span></p>', "<p>x</p>"],
        ["a near name, grid-layoutx", '<div class="grid-layoutx" data-cols="2"><p>x</p></div>', "<p>x</p>"],
        ["a colour whose name is not storable", '<p><span class="color" data-color="red;position:fixed">x</span></p>', "<p>x</p>"],
    ])("rejects %s", (_label, stored, expected) => {
        const html = roundTrip(stored);

        expect(html).toBe(expected);
        expect(html).not.toMatch(/oriel-(lead|color|grid)/);
    });

    it("POSITIVE CONTROL: the same elements with the alias on the element it belongs to are kept", () => {
        expect(roundTrip('<div class="lead"><p>x</p></div>')).toContain("oriel-lead");
        expect(roundTrip('<p><span class="color" data-color="red">x</span></p>')).toContain("oriel-color");
        expect(roundTrip('<div class="grid-layout" data-cols="2"><div class="grid-layout-col"><p>x</p></div></div>')).toContain("oriel-grid-col");
    });
});

describe("a link in the editor", () => {
    const stored = '<p><a href="https://example.test/" class="host-utility fixed inset-0">x</a></p>';
    const withKit = (kit: unknown) => new Editor({ content: stored, extensions: [kit] as never });

    it("keeps a class it arrives with when nothing strips it (the positive control)", () => {
        expect(withKit(StarterKit).getHTML()).toContain("host-utility");
    });

    it("drops the class and keeps the link, as the display belt would", () => {
        const html = withKit(withoutLinkClass(StarterKit)).getHTML();

        expect(html).not.toContain("host-utility");
        expect(html).not.toContain("class=");
        expect(html).toContain('href="https://example.test/"');
    });
});
