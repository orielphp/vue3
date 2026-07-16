import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

// Real-component test (ADR-0009 layer 2, the mock boundary lesson). It mounts
// the real OrielToaster, the real vendored Toaster, and the real vue-sonner.
// Only usePage is stubbed, to feed the page props the toaster reads; nothing on
// the toast() -> <Toaster> rendering seam is mocked. So a notification present
// at mount must produce a real <li data-sonner-toast> in the DOM.
//
// The previous version of this file mocked BOTH vue-sonner and the vendored
// Toaster (render: () => null), so it only proved toast.success() was called
// and never that a toast rendered. That is exactly the seam where the
// fresh-mount rendering defect lived, and why it stayed green while broken.
const state = vi.hoisted(() => ({ notifications: [] as Array<Record<string, unknown>> }));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => ({ props: { oriel: { notifications: state.notifications } } }),
}));

import OrielToaster from "../src/components/OrielToaster.vue";

// Let vue-sonner settle: the vendored Toaster subscribes on mount and appends
// toasts to a reactive list, which renders on the following ticks.
async function settle(): Promise<void> {
    await nextTick();
    await flushPromises();
    await nextTick();
    await flushPromises();
}

function mountToaster() {
    return mount(OrielToaster, { attachTo: document.body });
}

function renderedToasts(): Element[] {
    return Array.from(document.querySelectorAll("[data-sonner-toast]"));
}

beforeEach(() => {
    state.notifications = [];
    document.body.innerHTML = "";
});

describe("OrielToaster (real rendering)", () => {
    it("renders a real toast for a notification present at mount", async () => {
        state.notifications = [{ id: "1", title: "Message sent", body: "Thanks", status: "success" }];

        const wrapper = mountToaster();
        await settle();

        const toasts = renderedToasts();
        expect(toasts, "a toast element should render on a fresh mount").toHaveLength(1);
        expect(toasts[0]!.getAttribute("data-type")).toBe("success");
        expect(document.body.textContent).toContain("Message sent");
        expect(document.body.textContent).toContain("Thanks");

        wrapper.unmount();
    });

    it("maps the Filament status vocabulary onto the rendered toast type, danger to error", async () => {
        state.notifications = [
            { id: "1", title: "Saved", status: "success" },
            { id: "2", title: "Careful", status: "warning" },
            { id: "3", title: "Failed", status: "danger" },
            { id: "4", title: "Heads up", status: "info" },
        ];

        const wrapper = mountToaster();
        await settle();

        // vue-sonner stacks newest first, so assert the multiset of rendered
        // types rather than their DOM order. danger maps to error.
        const types = renderedToasts()
            .map((el) => el.getAttribute("data-type"))
            .sort();
        expect(types).toEqual(["error", "info", "success", "warning"]);

        wrapper.unmount();
    });

    it("shows each notification once, guarding a repeated id", async () => {
        state.notifications = [
            { id: "dup", title: "First" },
            { id: "dup", title: "Second" },
        ];

        const wrapper = mountToaster();
        await settle();

        const toasts = renderedToasts();
        expect(toasts).toHaveLength(1);
        expect(document.body.textContent).toContain("First");
        expect(document.body.textContent).not.toContain("Second");

        wrapper.unmount();
    });
});
