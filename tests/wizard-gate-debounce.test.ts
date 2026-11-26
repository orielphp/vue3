import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

// Inertia's REAL useForm and laravel-precognition's REAL validator: the defect is in when the
// validator's debounce lets a step gate's request leave, which a stub form cannot see. Only fetch
// (the precognition transport) is hermetic.
vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

vi.mock("vue-sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const node: OrielNode = {
    type: "form",
    props: { action: "/orders", submitLabel: "Create" },
    children: [
        {
            type: "wizard",
            props: { translations: { next: "Next", previous: "Back", hasErrors: "Contains errors", stepProgress: "Step :current of :total", unavailable: "Try again.", cancel: "Cancel" } },
            children: [
                { type: "step", key: "details", props: { label: "Details" }, children: [{ type: "text-input", props: { name: "customer", label: "Customer" } }] },
                { type: "step", key: "items", props: { label: "Items" }, children: [{ type: "text-input", props: { name: "note", label: "Note" } }] },
            ],
        },
    ],
};

function respond(status: 204 | 422): Response {
    return status === 204
        ? new Response(null, { status: 204, headers: { precognition: "true", "precognition-success": "true" } })
        : new Response(JSON.stringify({ message: "Invalid", errors: { customer: ["The customer field is required."] } }), {
              status: 422,
              headers: { precognition: "true", "content-type": "application/json" },
          });
}

describe("the step gate after a refused step", () => {
    // The validator debounces with a leading and a trailing call. A second Next inside the window
    // after a 422 became the trailing call, leaving only once the debounce ran out, so a reader
    // (or a test) reading the requests at once saw the refused check alone.
    it("sends the filled step's check at once, not after the validator's debounce", async () => {
        const statuses: Array<204 | 422> = [422, 204];
        const sent: string[] = [];

        vi.stubGlobal(
            "fetch",
            vi.fn((_url: string, init: RequestInit) => {
                sent.push(String(init.body));

                return Promise.resolve(respond(statuses.shift()!));
            }),
        );

        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        const next = () => wrapper.get('[data-slot="wizard-next"]').trigger("click");

        await next();
        await flushPromises();

        expect(sent).toHaveLength(1);
        expect(wrapper.get('[data-oriel-wizard-step="details"]').attributes("aria-current")).toBe("step");

        await wrapper.find("input").setValue("Grace");
        await next();
        await flushPromises();

        expect(sent).toHaveLength(2);
        expect(wrapper.get('[data-oriel-wizard-step="items"]').attributes("aria-current")).toBe("step");

        wrapper.unmount();
    });
});
