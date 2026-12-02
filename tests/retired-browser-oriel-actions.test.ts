import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const visit = vi.fn();

vi.mock("@inertiajs/vue3", () => ({
    router: {
        visit: (...args: unknown[]) => visit(...args),
    },
}));

import OrielAction from "@/components/OrielAction.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

beforeEach(() => {
    visit.mockReset();
});

afterEach(() => {
    document.body.querySelectorAll('[data-slot^="alert-dialog"]').forEach((node) => node.remove());
});

const confirmNode = () => ({
    type: "action",
    props: {
        label: "Reset",
        action: "/reset",
        modal: {
            heading: "Reset demo data?",
            description: "This cannot be undone.",
            submitLabel: "Reset",
            cancelLabel: "Keep data",
        },
        confirm: true,
    },
});

it("closes the confirmation on Escape and fires nothing", async () => {
    const wrapper = mount(OrielAction, {
        props: { node: confirmNode() },
        attachTo: document.body,
    });

    await wrapper.get("button").trigger("click");
    await flushPromises();

    const content = document.body.querySelector('[data-slot="alert-dialog-content"]') as HTMLElement;
    expect(content).not.toBeNull();
    expect(document.body.querySelector('[role="alertdialog"]')).not.toBeNull();

    content.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();

    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
    expect(visit).not.toHaveBeenCalled();

    wrapper.unmount();
});

// Vue strips whitespace holding a newline between elements, so without the explicit space the
// accessible name would read as one word.
it("separates a trigger badge from its label in the accessible name", () => {
    const badged = mount(OrielAction, {
        props: {
            node: {
                type: "action",
                props: {
                    label: "Send info notification",
                    action: "/info",
                    badge: "new",
                },
            },
        },
    });
    const plain = mount(OrielAction, {
        props: {
            node: {
                type: "action",
                props: { label: "Send info notification", action: "/info" },
            },
        },
    });

    expect(badged.get('[data-slot="action-badge"]').text()).toBe("new");
    expect(badged.get("button").element.textContent).toBe("Send info notification new");
    expect(plain.find('[data-slot="action-badge"]').exists()).toBe(false);
});
