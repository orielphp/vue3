import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

// The editors' attachment upload, read off the wire: fileAttachmentsUsing()'s method argument
// must reach the request. A multipart body is sent as POST with Laravel's `_method` spoof, since
// PHP parses no multipart body on a real PUT, PATCH or DELETE.
const hoisted = vi.hoisted(() => {
    function anything(calls: "self" | "false" = "self", own: Record<string, unknown> = {}): unknown {
        const target = function () {};
        const proxy: unknown = new Proxy(target, {
            get: (_target, key) => (key === "then" ? undefined : typeof key === "string" && key in own ? own[key] : proxy),
            apply: () => (calls === "false" ? false : proxy),
            construct: () => proxy as object,
        });

        return proxy;
    }

    const Instance = (calls: "self" | "false" = "self", own: () => Record<string, unknown> = () => ({})) =>
        class {
            constructor() {
                return anything(calls, own()) as object;
            }
        };

    return {
        anything,
        Instance,
        // The surface the rich editor labels is a real element, which a callable proxy is not.
        richEditor: Instance("false", () => ({ view: { dom: document.createElement("div") } })),
    };
});

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});
vi.mock("easymde", () => ({ default: hoisted.Instance() }));
vi.mock("@tiptap/core", () => ({ Editor: hoisted.richEditor, Node: hoisted.anything(), Mark: hoisted.anything(), Extension: hoisted.anything(), mergeAttributes: hoisted.anything() }));
vi.mock("@tiptap/starter-kit", () => ({ StarterKit: hoisted.anything() }));
vi.mock("@tiptap/extensions", () => ({ Placeholder: hoisted.anything() }));
vi.mock("@tiptap/extension-subscript", () => ({ Subscript: hoisted.anything() }));
vi.mock("@tiptap/extension-superscript", () => ({ Superscript: hoisted.anything() }));
vi.mock("@tiptap/extension-text-align", () => ({ TextAlign: hoisted.anything() }));
vi.mock("@tiptap/extension-image", () => ({ Image: hoisted.anything() }));
vi.mock("@tiptap/extension-table", () => ({ TableKit: hoisted.anything() }));
vi.mock("@tiptap/extension-highlight", () => ({ Highlight: hoisted.anything() }));
vi.mock("@tiptap/extension-details", () => ({ Details: hoisted.anything(), DetailsSummary: hoisted.anything(), DetailsContent: hoisted.anything() }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { stubXhr } from "./xhr-stub";

async function attach(type: string, method?: string) {
    const captured = stubXhr();
    const node: OrielNode = {
        type,
        props: { name: "body", label: "Body", fileAttachmentsUrl: "/attachments", ...(method === undefined ? {} : { fileAttachmentsMethod: method }) },
    };
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
    await flushPromises();

    const input = document.body.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input, "the attachment input is drawn").not.toBeNull();

    Object.defineProperty(input!, "files", { value: [new File(["x"], "shot.png", { type: "image/png" })], configurable: true });
    input!.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(captured).toHaveLength(1));
    wrapper.unmount();

    return captured[0]!;
}

describe.each(["markdown-editor", "rich-editor"])("the %s attachment request", (type) => {
    it("spoofs a declared PUT as POST with _method", async () => {
        const request = await attach(type, "put");

        expect(request.method.toLowerCase()).toBe("post");
        expect(request.url).toContain("/attachments");
        expect((request.body as FormData).get("_method")).toBe("PUT");
        expect((request.body as FormData).get("file")).toBeInstanceOf(File);
    });

    it("posts plainly, with no _method, when no method is declared", async () => {
        const request = await attach(type);

        expect(request.method.toLowerCase()).toBe("post");
        expect((request.body as FormData).get("_method")).toBeNull();
    });
});

describe.each(["markdown-editor", "rich-editor"])("the %s attachment progress line", (type) => {
    it("names the file being uploaded", async () => {
        const captured = stubXhr();
        const node: OrielNode = { type, props: { name: "body", label: "Body", fileAttachmentsUrl: "/attachments" } };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        await flushPromises();

        const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;

        Object.defineProperty(input, "files", { value: [new File(["x"], "shot.png", { type: "image/png" })], configurable: true });
        input.dispatchEvent(new Event("change"));
        await vi.waitFor(() => expect(captured).toHaveLength(1));

        expect(document.body.textContent).toContain("Attaching shot.png");
        wrapper.unmount();
    });
});
