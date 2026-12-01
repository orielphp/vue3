import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

enableAutoUnmount(afterEach);

// The rich editor draws through the shared field frame, so the chrome every other field gets
// (hint, hint icon, the extra content positions, the wrapper bag) reaches it too.
afterEach(() => {
    document.body.innerHTML = "";
});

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
