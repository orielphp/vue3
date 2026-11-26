import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("vue-sonner", () => ({ toast: { error: vi.fn() } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        http: {
            getClient: () => ({
                request: () => Promise.resolve({ status: 200, data: "{}", headers: {} }),
            }),
        },
        usePage: () => ({ props: {} }),
        useForm: (method: string, url: string, data: Record<string, unknown>) => makeStubForm(method, url, data),
    };
});

import type { OrielNode } from "@/index";
import OrielModal from "@/components/OrielModal.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const chrome = {
    close: "Close",
    loading: "Loading",
    fetchError: "Could not load.",
    fetchRetry: "Try again",
};

function modalNode(modal: Record<string, unknown>, extra: Partial<OrielNode> = {}): OrielNode {
    return {
        type: "action",
        props: { label: "Edit", action: "/users/7", modal },
        children: [{ type: "text-input", props: { name: "name" } }],
        ...extra,
    };
}

const panel = () => document.body.querySelector('[data-slot="dialog-content"]');

afterEach(() => {
    document.body.querySelectorAll('[data-slot="dialog-content"], [data-slot="dialog-overlay"]').forEach((node) => node.remove());
});

it("draws the content above the form and the content footer below it", async () => {
    mount(OrielModal, {
        props: {
            node: modalNode(
                {},
                {
                    slots: {
                        "modal-content": [
                            {
                                type: "text",
                                props: { content: "Rotating the key invalidates" },
                            },
                        ],
                        "modal-content-footer": [{ type: "text", props: { content: "audit log for thirty days" } }],
                    },
                },
            ),
            chrome,
        },
    });
    await flushPromises();

    const content = panel()!.querySelector('[data-slot="modal-content"]')!;
    const form = panel()!.querySelector("form")!;
    const footer = panel()!.querySelector('[data-slot="modal-content-footer"]')!;

    expect(content.textContent).toContain("Rotating the key invalidates");
    expect(footer.textContent).toContain("audit log for thirty days");
    expect(content.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(form.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("draws a content-only modal with its content and no form", async () => {
    mount(OrielModal, {
        props: {
            node: {
                type: "action",
                props: { label: "View", modal: { heading: "Ada" } },
                slots: {
                    "modal-content": [{ type: "text", props: { content: "declares no schema" } }],
                },
            },
            chrome,
        },
    });
    await flushPromises();

    expect(panel()!.querySelector('[data-slot="modal-content"]')!.textContent).toContain("declares no schema");
    expect(panel()!.querySelector("form")).toBeNull();
});

it("draws neither a submit nor a close button when both are turned off, and both otherwise", async () => {
    const count = () => ({
        submits: panel()!.querySelectorAll('button[type="submit"]').length,
        closes: panel()!.querySelectorAll('[data-slot="dialog-close"]').length,
    });

    const off = mount(OrielModal, {
        props: {
            node: modalNode({ submitAction: false, closeButton: false }),
            chrome,
        },
    });
    await flushPromises();
    expect(count()).toEqual({ submits: 0, closes: 0 });
    off.unmount();
    await nextTick();

    mount(OrielModal, { props: { node: modalNode({}), chrome } });
    await flushPromises();
    expect(count()).toEqual({ submits: 1, closes: 1 });
});

it("stays open on Escape when the author turned that dismissal off, with its extra footer action drawn, and closes otherwise", async () => {
    const escape = () =>
        document.dispatchEvent(
            new KeyboardEvent("keydown", {
                key: "Escape",
                bubbles: true,
                cancelable: true,
            }),
        );

    // The playground's undismissable modal: no schema, one extra footer action.
    const guarded = mount(OrielModal, {
        props: {
            node: {
                type: "action",
                props: { label: "Open an undismissable modal", action: "/notify", modal: { heading: "Finish this first", closeByEscaping: false } },
                slots: { "modal-footer-actions": [{ type: "action", props: { label: "Save as draft", action: "/draft" } }] },
            },
            chrome,
        },
    });
    await flushPromises();
    const footerLabels = () => Array.from(panel()!.querySelectorAll('[data-slot="modal-footer-actions"] button'), (button) => button.textContent?.trim());
    // Its Cancel is drawn after the extra action, as v5's footer draws it (ADR-0162).
    expect(footerLabels()).toEqual(["Save as draft", "Cancel"]);
    escape();
    await flushPromises();
    expect(panel()).not.toBeNull();
    expect(footerLabels()).toEqual(["Save as draft", "Cancel"]);
    guarded.unmount();
    await nextTick();

    mount(OrielModal, { props: { node: modalNode({}), chrome } });
    await flushPromises();
    expect(panel()).not.toBeNull();
    escape();
    await flushPromises();
    expect(panel()).toBeNull();
});
