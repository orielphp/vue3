import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as Array<{ submitted: unknown[] }> }));

vi.mock("vue-sonner", () => ({ toast: { error: vi.fn() } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        router: { visit: vi.fn() },
        usePage: () => ({ props: {} }),
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
    };
});

import type { OrielNode } from "@/index";
import OrielModal from "@/components/OrielModal.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again", cancel: "Abbrechen" };

function formModal(modal: Record<string, unknown> = {}, children?: OrielNode[]): OrielNode {
    return {
        type: "action",
        props: { label: "Edit", action: "/users/7", modal },
        children: children ?? [{ type: "text-input", props: { name: "name" } }],
        slots: { "modal-footer-actions": [{ type: "text", props: { content: "Extra" } }] },
    };
}

function cancelButton(): HTMLButtonElement | null {
    return document.body.querySelector('[data-slot="modal-cancel"]');
}

beforeEach(() => {
    hoisted.forms.length = 0;
    document.body.innerHTML = "";
    vi.useFakeTimers();
});

afterEach(() => vi.useRealTimers());

describe("OrielModal form modal Cancel", () => {
    it("draws the host's Cancel last in the footer, after the extras, and dismisses without submitting", async () => {
        const wrapper = mount(OrielModal, { props: { node: formModal(), chrome }, attachTo: document.body });
        await nextTick();

        const cancel = cancelButton();
        expect(cancel?.textContent?.trim()).toBe("Abbrechen");
        expect(cancel?.getAttribute("type")).toBe("button");
        expect(cancel?.parentElement?.lastElementChild).toBe(cancel);
        expect(cancel?.parentElement?.textContent).toContain("Extra");

        cancel!.click();
        vi.advanceTimersByTime(150);
        await nextTick();

        expect(wrapper.emitted("close")).toHaveLength(1);
        expect(hoisted.forms[0]?.submitted).toEqual([]);
        wrapper.unmount();
    });

    it("takes the author's modalCancelActionLabel() over the host's word", async () => {
        const wrapper = mount(OrielModal, { props: { node: formModal({ cancelLabel: "Keep editing" }), chrome }, attachTo: document.body });
        await nextTick();

        expect(cancelButton()?.textContent?.trim()).toBe("Keep editing");
        wrapper.unmount();
    });

    it("draws no Cancel under modalCancelAction(false) or around a wizard, beside the default as the positive control", async () => {
        const plain = mount(OrielModal, { props: { node: formModal(), chrome }, attachTo: document.body });
        await nextTick();
        expect(cancelButton()).not.toBeNull();
        plain.unmount();

        const removed = mount(OrielModal, { props: { node: formModal({ cancelAction: false }), chrome }, attachTo: document.body });
        await nextTick();
        expect(cancelButton()).toBeNull();
        removed.unmount();

        const wizard = formModal({}, [{ type: "wizard", props: {}, children: [{ type: "step", key: "one", props: { label: "One" }, children: [{ type: "text-input", props: { name: "name" } }] }] }]);
        const withWizard = mount(OrielModal, { props: { node: { ...wizard, slots: undefined }, chrome }, attachTo: document.body });
        await nextTick();
        expect(cancelButton()).toBeNull();
        withWizard.unmount();
    });

    it("draws the Close of a read only modal in its footer, as v5's ViewAction, and none under modalCancelAction(false)", async () => {
        const view: OrielNode = { type: "action", props: { label: "View", modal: { submitAction: false, cancelLabel: "Close" } }, slots: { "modal-content": [{ type: "text", props: { content: "Body" } }] } };
        const wrapper = mount(OrielModal, { props: { node: view, chrome }, attachTo: document.body });
        await nextTick();

        const close = cancelButton();
        expect(close?.textContent?.trim()).toBe("Close");

        close!.click();
        vi.advanceTimersByTime(150);
        await nextTick();

        expect(wrapper.emitted("close")).toHaveLength(1);
        wrapper.unmount();

        const removed = mount(OrielModal, { props: { node: { ...view, props: { ...view.props, modal: { submitAction: false, cancelAction: false } } }, chrome }, attachTo: document.body });
        await nextTick();
        expect(cancelButton()).toBeNull();
        removed.unmount();
    });
});
