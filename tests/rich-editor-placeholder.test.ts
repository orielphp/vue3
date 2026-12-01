import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

enableAutoUnmount(afterEach);

// oriel.css draws the placeholder from `p.is-editor-empty[data-placeholder]`, a class and an
// attribute that only Tiptap's Placeholder extension writes, so their presence on the empty
// paragraph is what makes the hint paint.
afterEach(() => {
    document.body.innerHTML = "";
});

function editor(props: Record<string, unknown>): OrielNode {
    return { type: "rich-editor", props: { name: "body", label: "Body", placeholder: "Write the brief", ...props } };
}

async function surface(node: OrielNode): Promise<HTMLElement> {
    mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
    await vi.waitFor(() => expect(document.body.querySelector(".ProseMirror")).not.toBeNull());
    await flushPromises();

    return document.body.querySelector<HTMLElement>(".ProseMirror")!;
}

describe("the rich editor's placeholder", () => {
    it("marks the empty paragraph with the placeholder the stylesheet paints", async () => {
        const root = await surface(editor({}));

        const empty = root.querySelector("p.is-editor-empty");
        expect(empty, "the empty paragraph carries is-editor-empty").not.toBeNull();
        expect(empty!.getAttribute("data-placeholder")).toBe("Write the brief");
    });

    it("drops the mark once the editor holds content", async () => {
        const root = await surface(editor({ default: "<p>Written</p>" }));

        expect(root.textContent).toContain("Written");
        expect(root.querySelector(".is-editor-empty")).toBeNull();
    });
});

// Tiptap loads on demand, and until it mounts the surface is an empty bordered box, so the
// editor's 10rem minimum arriving later pushed everything below it down (Lighthouse CLS on the
// post edit page). The pending box holds that minimum.
describe("the rich editor before Tiptap mounts", () => {
    it("holds the editor's minimum box, and drops it once the editor is in", async () => {
        mount(OrielNodeRenderer, { props: { node: editor({}) }, attachTo: document.body });

        const pending = document.body.querySelector<HTMLElement>('[data-slot="rich-editor-pending"]');
        expect(pending).not.toBeNull();
        expect(pending!.className).toBe("oriel-prose min-h-40 px-3 py-2");
        expect(pending!.getAttribute("aria-hidden")).toBe("true");

        await vi.waitFor(() => expect(document.body.querySelector(".ProseMirror")).not.toBeNull());
        await flushPromises();

        expect(document.body.querySelector('[data-slot="rich-editor-pending"]')).toBeNull();
        expect(document.body.querySelector(".ProseMirror")!.className).toContain("oriel-prose min-h-40 px-3 py-2");
    });
});
