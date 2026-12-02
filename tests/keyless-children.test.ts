import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[], page: { props: {} as Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => hoisted.page,
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

const form = (action: string, field: string): OrielNode => ({
    type: "form",
    props: { action, submitLabel: `Send ${field}` },
    children: [{ type: "text-input", props: { name: field, label: field } }],
});

const grid = (children: OrielNode[]): OrielNode => ({ type: "grid", props: {}, children });

beforeEach(() => {
    hoisted.forms.length = 0;
});

// A keyless child is patched by position unless the renderer keys it; a position handed another
// form's node, or a node of another type, must not be drawn by the old instance.
describe("keyless children of a node", () => {
    it("submits a form to its own action when the keyless form above it goes", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: grid([form("/a", "first"), form("/b", "second")]) } });

        await wrapper.setProps({ node: grid([form("/b", "second")]) });
        await wrapper.get("form").trigger("submit");

        const sent = (hoisted.forms as StubForm[]).filter((each) => each.submitted.length > 0);

        expect(hoisted.forms).toHaveLength(2);
        expect(sent.map((each) => each.url)).toEqual(["/b"]);
    });

    it("keeps a form's instance, and what the reader typed, when a node of another type is added above it", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: grid([form("/a", "first")]) } });
        await wrapper.get("input").setValue("typed");

        await wrapper.setProps({ node: grid([{ type: "text", props: { content: "Notice" } }, form("/a", "first")]) });

        expect(hoisted.forms).toHaveLength(1);
        expect((wrapper.get("input").element as HTMLInputElement).value).toBe("typed");
    });
});
