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

/** OrielWizardTest "walks the multi-step modal end to end", the renderer half (the submit route is the server's). */
describe("a modal wizard walked to its end", () => {
    it("owns the footer, steps through its gates and submits the modal's action from the last step", async () => {
        vi.useRealTimers();
        const node = wizardModal();
        const steps = (node.children![0]!.children as OrielNode[]);
        steps.splice(1, 0, { type: "step", key: "people", props: { label: "People" }, children: [{ type: "text-input", props: { name: "lead" } }] });

        const wrapper = mount(OrielModal, { props: { node, chrome }, attachTo: document.body });
        await nextTick();

        const form = hoisted.forms[0] as unknown as { validate: (config: Record<string, () => void>) => void; submitted: unknown[]; url: string };
        form.validate = (config) => {
            config.onPrecognitionSuccess!();
            config.onFinish!();
        };

        const q = (selector: string) => document.body.querySelector<HTMLElement>(selector);
        const current = () => q('[aria-current="step"]')?.dataset.orielWizardStep;

        // The wizard draws Next in the form, and neither its submit nor the modal's own yet.
        expect(q('form [data-slot="wizard-next"]')).not.toBeNull();
        expect(q('form [data-slot="wizard-submit"]')).toBeNull();
        expect(current()).toBe("team");

        q('form [data-slot="wizard-next"]')!.click();
        await nextTick();
        expect(current()).toBe("people");

        q('form [data-slot="wizard-next"]')!.click();
        await nextTick();
        expect(current()).toBe("plan");
        expect(q('form [data-slot="wizard-next"]')).toBeNull();
        expect(q('form [data-slot="wizard-submit"]')).not.toBeNull();
        expect(form.submitted).toEqual([]);

        q('form [data-slot="wizard-submit"]')!.click();
        await nextTick();

        expect(form.url).toBe("/teams");
        expect(form.submitted).toHaveLength(1);
        wrapper.unmount();
    });
});
