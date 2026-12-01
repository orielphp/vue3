import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

// Lower homes for properties the playground's OrielRichEditorTest browser file proved in Chromium,
// on the project form's editor (the default toolbar) loaded with the stored body.

const wrappers: VueWrapper[] = [];

function tearDown() {
    wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    delete (window as { __xss?: boolean }).__xss;
}

afterEach(tearDown);

const HOSTILE_BODY = "<p>visible text</p>"
    + "<script>window.__xss = true</script>"
    + '<img src=x onerror="window.__xss = true">'
    + '<a href="javascript:window.__xss = true">click me</a>'
    + '<iframe src="https://evil.test"></iframe>'
    + '<p style="position:fixed;inset:0;background:red">overlay</p>'
    + '<p class="fixed inset-0 z-50 bg-red-500">utility overlay</p>';

async function mountEditor(stored = ""): Promise<Editor> {
    const node: OrielNode = { type: "rich-editor", props: { name: "body", label: "Body", default: stored } };
    wrappers.push(mount(OrielNodeRenderer, { props: { node }, attachTo: document.body }));
    await vi.waitFor(() => expect(document.body.querySelector(".ProseMirror")).not.toBeNull());
    await flushPromises();

    return (document.body.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;
}

const surface = () => document.body.querySelector<HTMLElement>(".oriel-rich-editor .ProseMirror")!;
const toolbars = () => Array.from(document.body.querySelectorAll('.oriel-rich-field [role="toolbar"]'));

describe("the rich editor on the project form (OrielRichEditorTest)", () => {
    it("names every toolbar control and keeps the toolbar to ONE tab stop", async () => {
        await mountEditor();
        const bar = document.body.querySelector('.oriel-rich-field [role="toolbar"]')!;
        const buttons = Array.from(bar.querySelectorAll("button"));

        expect(buttons.length).toBeGreaterThan(0);
        expect(buttons.filter((b) => (b.getAttribute("aria-label") ?? "").length > 0)).toHaveLength(buttons.length);
        expect(buttons.filter((b) => b.getAttribute("tabindex") === "0")).toHaveLength(1);
        expect(bar.getAttribute("aria-label")).toBe("Formatting");
    });

    it("shows the cell operations only while the caret is inside a table", async () => {
        const editor = await mountEditor("<p>no table yet</p>");

        expect(toolbars()).toHaveLength(1);

        editor.commands.setTextSelection(1);
        document.body.querySelector<HTMLButtonElement>('.oriel-rich-field [role="toolbar"] button[aria-label="Table"]')!.click();
        await flushPromises();

        const table = toolbars().find((b) => b.getAttribute("aria-label") === "Table");

        expect(toolbars()).toHaveLength(2);
        expect(surface().querySelectorAll("table td, table th")).toHaveLength(9);
        expect(table!.querySelectorAll("button")).toHaveLength(11);
        expect(Array.from(table!.querySelectorAll("button")).filter((b) => (b.getAttribute("aria-label") ?? "").length > 0)).toHaveLength(11);

        // Out of the table again, the docked toolbar goes: the absence beside its presence above.
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
        await flushPromises();

        expect(toolbars()).toHaveLength(1);
    });

    it("LOADS A HOSTILE PAYLOAD BACK INTO THE EDITOR INERT, where no server sanitizer runs", async () => {
        await mountEditor(HOSTILE_BODY);

        expect(surface().textContent).toContain("visible text");
        expect(surface().querySelectorAll("script")).toHaveLength(0);
        expect(surface().querySelectorAll("iframe")).toHaveLength(0);
        expect(Array.from(surface().querySelectorAll("*")).filter((el) => Array.from(el.attributes).some((a) => a.name.toLowerCase().startsWith("on")))).toHaveLength(0);
        expect(Array.from(surface().querySelectorAll("a")).filter((a) => (a.getAttribute("href") ?? "").toLowerCase().startsWith("javascript:"))).toHaveLength(0);
        expect((window as { __xss?: boolean }).__xss).toBeUndefined();
    });

    it("drops a stored link whose scheme the DISPLAY belt would strip, and keeps one it renders", async () => {
        await mountEditor('<p>Call <a href="tel:+15551234567">the office</a> or read the <a href="https://example.test/handbook">handbook</a>.</p>');

        const hrefs = Array.from(surface().querySelectorAll("a")).map((a) => a.getAttribute("href") ?? "");

        expect(hrefs.filter((href) => href.toLowerCase().startsWith("tel:"))).toHaveLength(0);
        expect(hrefs.filter((href) => href.toLowerCase().startsWith("https:"))).toHaveLength(1);
        expect(hrefs).toHaveLength(1);
        expect(surface().textContent).toContain("the office");
    });

    it("submits an HTML STRING, not a document, and the alignment travels as a class", async () => {
        const editor = await mountEditor("<p>starting text</p>");
        editor.commands.setTextSelection(1);
        document.body.querySelector<HTMLButtonElement>('.oriel-rich-field [role="toolbar"] button[aria-label="Align centre"]')!.click();
        await flushPromises();

        const submitted = surface().innerHTML;

        expect(submitted).toContain("oriel-align-center");
        expect(submitted).not.toContain("text-align");
        expect(submitted).not.toContain("style=");
        expect(typeof editor.getHTML()).toBe("string");
        expect(editor.getHTML()).toBe('<p class="oriel-align-center">starting text</p>');
    });

    // ProseMirror's focus handler queues a 20 ms selection sync. CI once ran it after the file's
    // environment was gone ("document is not defined"): an editor the teardown leaves alive keeps it armed.
    it("leaves no editor alive for ProseMirror's queued selection sync once the file tears down", async () => {
        const editor = await mountEditor("<p>text</p>");
        vi.useFakeTimers({ toFake: ["setTimeout"] });

        try {
            editor.view.dom.dispatchEvent(new FocusEvent("focus"));
            tearDown();
            vi.stubGlobal("document", undefined);

            expect(() => vi.runOnlyPendingTimers()).not.toThrow();
        } finally {
            vi.unstubAllGlobals();
            vi.useRealTimers();
        }
    });
});
