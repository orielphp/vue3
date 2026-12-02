import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

enableAutoUnmount(afterEach);

afterEach(() => {
    document.body.innerHTML = "";
});

type CodeMirrorLike = { getValue(): string; getInputField(): HTMLTextAreaElement; focus(): void; state: { focused: boolean } };

function markdownNode(disabled: boolean): OrielNode {
    return { type: "markdown-editor", props: { name: "description", label: "Description", default: "stored", disabled } };
}

async function mountEditor(disabled: boolean) {
    const wrapper = mount(OrielNodeRenderer, { props: { node: markdownNode(disabled) }, attachTo: document.body });
    await vi.waitFor(() => expect(document.body.querySelector(".CodeMirror")).not.toBeNull());
    await flushPromises();

    return { wrapper, codemirror: () => (document.body.querySelector(".CodeMirror") as HTMLElement & { CodeMirror: CodeMirrorLike }).CodeMirror };
}

// What a keystroke does: CodeMirror reads its hidden textarea on input.
async function type(codemirror: CodeMirrorLike, text: string): Promise<void> {
    const field = codemirror.getInputField();
    codemirror.focus();
    codemirror.state.focused = true;
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 50));
}

// v5 draws a disabled markdown field as prose with no editor; the rich editor here is not editable.
describe("a disabled markdown editor", () => {
    it("takes typing while enabled", async () => {
        const { codemirror } = await mountEditor(false);

        await type(codemirror(), "x");

        expect(codemirror().getValue()).not.toBe("stored");
    });

    it("refuses typing", async () => {
        const { codemirror } = await mountEditor(true);

        await type(codemirror(), "x");

        expect(codemirror().getValue()).toBe("stored");
    });

    it("follows a later change of disabled", async () => {
        const { wrapper, codemirror } = await mountEditor(false);

        await wrapper.setProps({ node: markdownNode(true) });
        await type(codemirror(), "x");

        expect(codemirror().getValue()).toBe("stored");
    });
});
