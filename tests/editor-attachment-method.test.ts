import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

// The editors' attachment upload, read off the wire: fileAttachmentsUsing()'s method argument
// must reach the request. A multipart body is sent as POST with Laravel's `_method` spoof, since
// PHP parses no multipart body on a real PUT, PATCH or DELETE.
const hoisted = vi.hoisted(() => {
    function anything(calls: "self" | "false" = "self"): unknown {
        const target = function () {};
        const proxy: unknown = new Proxy(target, {
            get: (_target, key) => (key === "then" ? undefined : proxy),
            apply: () => (calls === "false" ? false : proxy),
            construct: () => proxy as object,
        });

        return proxy;
    }

    return {
        anything,
        Instance: (calls: "self" | "false" = "self") =>
            class {
                constructor() {
                    return anything(calls) as object;
                }
            },
    };
});

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});
vi.mock("easymde", () => ({ default: hoisted.Instance() }));
vi.mock("@tiptap/core", () => ({ Editor: hoisted.Instance("false"), Node: hoisted.anything(), Mark: hoisted.anything(), Extension: hoisted.anything(), mergeAttributes: hoisted.anything() }));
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

afterEach(() => {
    document.body.innerHTML = "";
});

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
