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
    // Each response held until the test releases it, so the order is the test's, not the event loop's.
    it.each([
        ["the refused check answers before the second Next", false],
        ["the second Next is pressed while the refused check is still in flight", true],
    ])("sends the second check at once when %s", async (_order, earlyPress) => {
        const sent: Array<(status: 204 | 422) => void> = [];

        vi.stubGlobal(
            "fetch",
            vi.fn(() => new Promise<Response>((resolve) => sent.push((status) => resolve(respond(status))))),
        );

        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        const next = () => wrapper.get('[data-slot="wizard-next"]').trigger("click");
        const current = () => wrapper.get('[aria-current="step"]').attributes("data-oriel-wizard-step");

        await next();
        await flushPromises();
        expect(sent).toHaveLength(1);

        await wrapper.find("input").setValue("Grace");

        if (earlyPress) {
            await next();
            await flushPromises();
            expect(sent).toHaveLength(1);
        }

        sent[0]!(422);
        await flushPromises();
        expect(current()).toBe("details");

        await next();
        await flushPromises();
        expect(sent).toHaveLength(2);

        sent[1]!(204);
        await flushPromises();
        expect(current()).toBe("items");

        wrapper.unmount();
    });
    // A live field's check is the validator's leading call, so a Next inside its window was the
    // trailing call: it waited the window out before the fix, and a validator reset after the gate's
    // call (rather than before) would cancel it outright.
    it("sends the step's check at once right after a live field's own check", async () => {
        const sent: string[] = [];

        vi.stubGlobal(
            "fetch",
            vi.fn((_url: string, init: RequestInit) => {
                sent.push(String(init.body));

                return Promise.resolve(respond(204));
            }),
        );

        const live: OrielNode = structuredClone(node);
        live.children![0]!.children![0]!.children!.push({ type: "toggle", props: { name: "gift", label: "Gift", live: true } });

        const wrapper = mount(OrielNodeRenderer, { props: { node: live }, attachTo: document.body });

        await wrapper.find('[role="switch"]').trigger("click");
        await flushPromises();
        expect(sent).toHaveLength(1);

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await flushPromises();

        expect(sent).toHaveLength(2);
        expect(wrapper.get('[aria-current="step"]').attributes("data-oriel-wizard-step")).toBe("items");

        wrapper.unmount();
    });
});
