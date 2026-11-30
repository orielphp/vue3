import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

// Lower home for a property the playground's OrielUploadTest browser file proved in Chromium, on
// the project form's two upload fields.

afterEach(() => {
    document.body.innerHTML = "";
});

describe("two upload fields on one form (OrielUploadTest)", () => {
    it("renders both drop zones, so a single and a multiple field coexist on one form", async () => {
        const node: OrielNode = {
            type: "stack",
            children: [
                { type: "file-upload", props: { name: "brief_path", label: "Brief", uploadUrl: "/oriel-projects/upload" } },
                { type: "file-upload", props: { name: "attachments", label: "Attachments", multiple: true, uploadUrl: "/oriel-projects/upload" } },
            ],
        };
        mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        await flushPromises();

        expect(document.body.textContent).toContain("Brief");
        expect(document.body.textContent).toContain("Attachments");
        expect(document.body.querySelectorAll('[data-slot="oriel-file-drop"]')).toHaveLength(2);
        expect(document.body.querySelectorAll("input[type=file]")).toHaveLength(2);
        expect(document.body.querySelectorAll("input[type=file][multiple]")).toHaveLength(1);
    });
});
