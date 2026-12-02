import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer, orielFormKey } from "@/index";
import { makeStubFormContext } from "./oriel-form-context";


// The rich editor draws through the shared field frame, so the chrome every other field gets
// (hint, hint icon, the extra content positions, the wrapper bag) reaches it too.
const text = (key: string): OrielNode => ({ type: "text", key, props: { content: key } });

describe("the rich editor's field chrome", () => {
    it("draws the hint, the extra content positions and the wrapper attributes, beside its label and helper text", async () => {
        const node: OrielNode = {
            type: "rich-editor",
            props: {
                name: "body",
                label: "Body",
                helperText: "Keep it short",
                hint: "Markdown pasted is kept",
                hintIcon: "info",
                hintIconTooltip: "About pasting",
                extraFieldWrapperAttributes: { "data-probe": "rich-wrapper" },
            },
            slots: {
                "above-label": [text("above-label")],
                "above-content": [text("above-content")],
                "before-content": [text("before-content")],
                "after-content": [text("after-content")],
                "below-content": [text("below-content")],
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        await vi.waitFor(() => expect(document.body.querySelector(".ProseMirror")).not.toBeNull());
        await flushPromises();

        const field = wrapper.find('[data-slot="field"]');
        expect(field.attributes("data-probe")).toBe("rich-wrapper");

        for (const shown of ["Body", "Keep it short", "Markdown pasted is kept", "above-label", "above-content", "before-content", "after-content", "below-content"]) {
            expect(field.text()).toContain(shown);
        }

        expect(field.find('[data-slot="field-hint-icon"] .sr-only').text()).toBe("About pasting");

        // The order a reader meets them in: content positions frame the editor surface.
        const html = field.html();
        expect(html.indexOf("above-content")).toBeLessThan(html.indexOf("ProseMirror"));
        expect(html.indexOf("ProseMirror")).toBeLessThan(html.indexOf("after-content"));
    });
});

describe("the rich editor surface's description and validity (R2-07)", () => {
    it("names the helper text, then the error, and marks the surface invalid once an error arrives", async () => {
        const { context, errors } = makeStubFormContext({ body: "" });
        const node: OrielNode = { type: "rich-editor", props: { name: "body", label: "Body", helperText: "Keep it short" } };

        mount(OrielNodeRenderer, { props: { node }, attachTo: document.body, global: { provide: { [orielFormKey]: context } } });
        await vi.waitFor(() => expect(document.body.querySelector(".ProseMirror")).not.toBeNull());
        await flushPromises();

        const surface = document.body.querySelector(".ProseMirror") as HTMLElement;
        const description = document.body.querySelector('[data-slot="field-description"]') as HTMLElement;

        // The positive control: with no error the surface is described by the helper text alone.
        expect(surface.getAttribute("aria-describedby")).toBe(description.id);
        expect(surface.hasAttribute("aria-invalid")).toBe(false);

        errors.body = "The body field is required.";
        await flushPromises();

        const error = document.body.querySelector('[data-slot="field-error"]') as HTMLElement;

        expect(error.textContent).toContain("The body field is required.");
        expect(surface.getAttribute("aria-describedby")).toBe(`${description.id} ${error.id}`);
        expect(surface.getAttribute("aria-invalid")).toBe("true");

        delete errors.body;
        await flushPromises();

        expect(surface.getAttribute("aria-describedby")).toBe(description.id);
        expect(surface.hasAttribute("aria-invalid")).toBe(false);
    });
});

describe("the rich editor toolbar's state read (R2-11)", () => {
    it("reads the active state once per transaction, so a typed character costs no more than a caret move", async () => {
        const { context } = makeStubFormContext({ body: "<p>hello</p>" });
        const node: OrielNode = { type: "rich-editor", props: { name: "body", label: "Body" } };

        mount(OrielNodeRenderer, { props: { node }, attachTo: document.body, global: { provide: { [orielFormKey]: context } } });
        await vi.waitFor(() => expect(document.body.querySelector(".ProseMirror")).not.toBeNull());
        await flushPromises();

        const editor = (document.body.querySelector(".ProseMirror") as unknown as { editor: { isActive: (name: string) => boolean; commands: { setTextSelection: (position: number) => boolean; insertContent: (text: string) => boolean } } }).editor;
        const spy = vi.spyOn(editor, "isActive");

        editor.commands.setTextSelection(2);
        const caretMove = spy.mock.calls.length;
        spy.mockClear();

        editor.commands.insertContent("x");
        const typed = spy.mock.calls.length;

        expect(caretMove).toBeGreaterThan(0);
        expect(typed).toBe(caretMove);
    });
});
