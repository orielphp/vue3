import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { stubXhr } from "./xhr-stub";

enableAutoUnmount(afterEach);

// Lower homes for properties the playground's OrielMarkdownEditorTest browser file proved in
// Chromium, against the real EasyMDE and CodeMirror under happy-dom.

afterEach(() => {
    document.body.innerHTML = "";
});

type CodeMirrorLike = { setSelection(from: { line: number; ch: number }, to: { line: number; ch: number }): void; getValue(): string };

async function mountEditor(stored = "", extra: Record<string, unknown> = {}) {
    const node: OrielNode = { type: "markdown-editor", props: { name: "description", label: "Description", default: stored, ...extra } };
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
    await vi.waitFor(() => expect(document.body.querySelector(".CodeMirror")).not.toBeNull());
    await flushPromises();

    return { wrapper, codemirror: () => (document.body.querySelector(".CodeMirror") as HTMLElement & { CodeMirror: CodeMirrorLike }).CodeMirror };
}

const toolbarButtons = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('.oriel-markdown-field [role="toolbar"] button'));

describe("the markdown editor (OrielMarkdownEditorTest)", () => {
    it("gives every icon-only toolbar button an accessible name, and the toolbar ONE tab stop", async () => {
        await mountEditor();
        const names = toolbarButtons().map((b) => b.getAttribute("aria-label"));

        expect(names).not.toHaveLength(0);
        for (const name of names) {
            expect(typeof name).toBe("string");
            expect(name).not.toBe("");
        }
        expect(document.body.querySelectorAll('.oriel-markdown-field [role="toolbar"] button[tabindex="0"]')).toHaveLength(1);
    });

    it("wraps the selection when a toolbar button is pressed", async () => {
        const { codemirror } = await mountEditor("plain words here");
        codemirror().setSelection({ line: 0, ch: 6 }, { line: 0, ch: 11 });
        document.body.querySelector<HTMLButtonElement>('.oriel-markdown-field [role="toolbar"] button[aria-label="Bold"]')!.click();
        await flushPromises();

        expect(codemirror().getValue()).toBe("plain **words** here");
    });

    it("renders benign markdown through the server preview, formatted", async () => {
        const captured = stubXhr();
        await mountEditor("# Title\n\n**bold** words", { previewUrl: "/markdown/preview" });

        Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Preview")!.click();
        await vi.waitFor(() => expect(captured).toHaveLength(1));
        captured[0]!.respond(200, { html: "<h1>Title</h1>\n<p><strong>bold</strong> words</p>" });
        await flushPromises();

        const pane = document.body.querySelector(".oriel-markdown-preview")!;

        expect(pane.querySelector("h1")).not.toBeNull();
        expect(pane.innerHTML).toContain("<h1>Title</h1>");
        expect(pane.innerHTML).toContain("<strong>bold</strong>");
    });
});
