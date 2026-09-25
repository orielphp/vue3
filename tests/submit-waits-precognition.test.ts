import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

// Inertia's REAL useForm and laravel-precognition's REAL validator: the defect is
// in when the validator's request leaves relative to the submit, which a stub
// form cannot see. Only fetch (the precognition transport) and the visit (a spy
// on core's router) are hermetic.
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
    props: { action: "/members", submitLabel: "Save" },
    children: [{ type: "text-input", props: { name: "name", label: "Name", live: true } }],
};

/** The events, in the order they happened: each validate leaving and landing, and the submit leaving. */
function harness() {
    const events: string[] = [];
    const answers: Array<() => void> = [];

    vi.stubGlobal(
        "fetch",
        vi.fn(() => {
            events.push("validate:sent");

            return new Promise<Response>((resolve) => {
                answers.push(() => {
                    events.push("validate:answered");
                    resolve(new Response(null, { status: 204, headers: { precognition: "true", "precognition-success": "true" } }));
                });
            });
        }),
    );

    vi.spyOn(router, "post").mockImplementation((_url, _data, options) => {
        events.push("submit:sent");
        options?.onStart?.({} as never);
        options?.onFinish?.({} as never);
    });

    return { events, answers };
}

async function leaveWith(wrapper: ReturnType<typeof mount>, value: string): Promise<void> {
    const input = wrapper.find("input");

    await input.setValue(value);
    await input.trigger("blur");
}

/**
 * Laravel saves the whole session when a request ends, so a validate finishing
 * on the server after the submit overwrote the errors or the notice the submit
 * had flashed for its redirect (the ADR-0048 amendment's filing, "a Precognition
 * validate is debounced, so one can leave after the submit"). The submit's
 * refusal is the thing that vanished; these pin the request order that prevents
 * it (rule 9: the requests, not the DOM).
 */
describe("a submit beside a Precognition validate", () => {
    it("waits for the validate in flight to land before it leaves", async () => {
        const { events, answers } = harness();
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await leaveWith(wrapper, "Ada");
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(events).toEqual(["validate:sent"]);

        answers.shift()!();
        await flushPromises();

        expect(events).toEqual(["validate:sent", "validate:answered", "submit:sent"]);

        wrapper.unmount();
    });

    it("sends at once when no validate is in flight", async () => {
        const { events } = harness();
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(events).toEqual(["submit:sent"]);

        wrapper.unmount();
    });

    // The validator debounces with a leading AND a trailing call (600ms here), so
    // a second blur inside the window schedules a validate that would leave after
    // the submit had. It is dropped: the submit carries the latest values and the
    // server validates all of them.
    it("never lets a debounced validate leave after it", async () => {
        const { events, answers } = harness();
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await leaveWith(wrapper, "Ada");
        await leaveWith(wrapper, "Ada L.");
        await wrapper.find("form").trigger("submit");
        answers.shift()!();
        await flushPromises();
        await new Promise((resolve) => setTimeout(resolve, 700));
        await flushPromises();

        expect(events).toEqual(["validate:sent", "validate:answered", "submit:sent"]);

        wrapper.unmount();
    });

    // The review's F2: while the submit waited for the validate, the button
    // stayed enabled and a second press queued a second submit.
    it("sends once however often Save is pressed while it waits, and shows it is waiting", async () => {
        const { events, answers } = harness();
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await leaveWith(wrapper, "Ada");
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(wrapper.find('button[type="submit"]').attributes("disabled")).toBeDefined();

        await wrapper.find("form").trigger("submit");
        answers.shift()!();
        await flushPromises();

        expect(events).toEqual(["validate:sent", "validate:answered", "submit:sent"]);

        wrapper.unmount();
    });

    it("sends no validate while it is in flight, and validates again once it has landed", async () => {
        const { events, answers } = harness();
        let finish = (): void => {};

        vi.spyOn(router, "post").mockImplementation((_url, _data, options) => {
            events.push("submit:sent");
            options?.onStart?.({} as never);
            finish = () => options?.onFinish?.({} as never);
        });

        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await wrapper.find("form").trigger("submit");
        await flushPromises();
        await leaveWith(wrapper, "Ada");

        expect(events).toEqual(["submit:sent"]);

        finish();
        await flushPromises();
        await leaveWith(wrapper, "Ada L.");
        answers.shift()?.();

        expect(events).toEqual(["submit:sent", "validate:sent", "validate:answered"]);

        wrapper.unmount();
    });

    // The second pass's F8: the validator aborts a validate in flight when the
    // debounced one leaves (same fingerprint), and the aborted request's own
    // `finally` cleared `validating` while the new one was still in flight, so
    // the submit left beside it.
    it("waits for the validate that replaced an aborted one", async () => {
        const events: string[] = [];
        const answers: Array<() => void> = [];

        vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
            const index = events.filter((event) => event.startsWith("validate:sent")).length + 1;

            events.push(`validate:sent#${index}`);

            return new Promise<Response>((resolve, reject) => {
                init.signal?.addEventListener("abort", () => {
                    events.push(`validate:aborted#${index}`);
                    reject(new DOMException("Aborted", "AbortError"));
                });
                answers.push(() => {
                    events.push(`validate:answered#${index}`);
                    resolve(new Response(null, { status: 204, headers: { precognition: "true", "precognition-success": "true" } }));
                });
            });
        });
        vi.spyOn(router, "post").mockImplementation((_url, _data, options) => {
            events.push("submit:sent");
            options?.onStart?.({} as never);
            options?.onFinish?.({} as never);
        });

        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await leaveWith(wrapper, "Ada");
        await leaveWith(wrapper, "Ada L.");
        await new Promise((resolve) => setTimeout(resolve, 700));
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(events).toEqual(["validate:sent#1", "validate:aborted#1", "validate:sent#2"]);

        answers[1]!();
        await flushPromises();

        expect(events.slice(-2)).toEqual(["validate:answered#2", "submit:sent"]);

        wrapper.unmount();
    });

    // The second pass's F9: a wizard's own submit said nothing while it waited.
    it("disables a wizard's own submit while it waits", async () => {
        const { answers } = harness();
        const wizard: OrielNode = {
            type: "form",
            props: { action: "/members", submitLabel: "Save" },
            children: [{ type: "wizard", props: { label: "Join" }, children: [{ type: "step", key: "one", props: { label: "One" }, children: [node.children![0]!] }] }],
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node: wizard }, attachTo: document.body });

        await leaveWith(wrapper, "Ada");
        await wrapper.find('[data-slot="wizard-submit"]').trigger("click");
        await flushPromises();

        expect(wrapper.find('[data-slot="wizard-submit"]').attributes("disabled")).toBeDefined();

        answers.shift()!();
        wrapper.unmount();
    });

    // A submit waiting on a validate when its form goes away is dropped: sent
    // later it would post from a page the reader has left.
    it("sends nothing when its form unmounts while it waits", async () => {
        const { events, answers } = harness();
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await leaveWith(wrapper, "Ada");
        await wrapper.find("form").trigger("submit");
        await flushPromises();
        wrapper.unmount();
        answers.shift()!();
        await flushPromises();

        expect(events).toEqual(["validate:sent", "validate:answered"]);
    });
});
