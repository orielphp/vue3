import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    forms: [] as Array<{ submitted: unknown[] }>,
}));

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

// Lower home for the dismissal the playground's OrielWizardTest browser file proved in Chromium.

installConsoleGuard();

const chrome = {
    close: "Close",
    loading: "Loading",
    fetchError: "Could not load.",
    fetchRetry: "Try again",
};

function wizardModal(): OrielNode {
    return {
        type: "action",
        props: { label: "Set up a team", action: "/teams", modal: {} },
        children: [
            {
                type: "wizard",
                props: {
                    translations: { next: "Next", previous: "Back", cancel: "Cancel" },
                    cancelLabel: "Not now",
                },
                children: [
                    {
                        type: "step",
                        key: "team",
                        props: { label: "Team" },
                        children: [{ type: "text-input", props: { name: "name" } }],
                    },
                    {
                        type: "step",
                        key: "plan",
                        props: { label: "Plan" },
                        children: [{ type: "text-input", props: { name: "seats" } }],
                    },
                ],
            },
        ],
    };
}

beforeEach(() => {
    hoisted.forms.length = 0;
    document.body.innerHTML = "";
    vi.useFakeTimers();
});

afterEach(() => vi.useRealTimers());

describe("a modal wizard's first-step cancel", () => {
    it("closes the modal without submitting", async () => {
        const wrapper = mount(OrielModal, {
            props: { node: wizardModal(), chrome },
            attachTo: document.body,
        });
        await nextTick();

        document.body.querySelector<HTMLElement>('[data-slot="wizard-cancel"]')!.click();
        vi.advanceTimersByTime(150);
        await nextTick();

        expect(wrapper.emitted("close")).toHaveLength(1);
        expect(hoisted.forms[0]?.submitted).toEqual([]);
        wrapper.unmount();
    });
});
