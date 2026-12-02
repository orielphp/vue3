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

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const node: OrielNode = {
    type: "form",
    props: { action: "/members", submitLabel: "Save" },
    children: [{ type: "text-input", props: { name: "name", label: "Name", live: true } }],
};

/**
 * The events, in the order they happened: each validate leaving and landing, and the submit
 * leaving.
 */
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
 * Laravel saves the whole session when a request ends, so a debounced validate finishing on the
 * server after the submit would overwrite the errors or notice the submit flashed for its
 * redirect. These pin the request order that prevents it: the requests, not the DOM.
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
        // The debounce reads setTimeout and Date: fake both, and pass its 600 ms, which is when a trailing call would go.
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const { events, answers } = harness();
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await leaveWith(wrapper, "Ada");
        await leaveWith(wrapper, "Ada L.");
        await wrapper.find("form").trigger("submit");
        answers.shift()!();
        await flushPromises();
        await vi.advanceTimersByTimeAsync(600);
        await flushPromises();

        expect(events).toEqual(["validate:sent", "validate:answered", "submit:sent"]);

        wrapper.unmount();
    });

    // While the submit waits for the validate, a second press must not queue a second submit.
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

    // The validator aborts a validate in flight when the debounced one leaves (same fingerprint),
    // and the aborted request's own `finally` must not clear `validating` while the new one is in
    // flight, or the submit would leave beside it.
    it("waits for the validate that replaced an aborted one", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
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
        await vi.advanceTimersByTimeAsync(600);
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(events).toEqual(["validate:sent#1", "validate:aborted#1", "validate:sent#2"]);

        answers[1]!();
        await flushPromises();

        expect(events.slice(-2)).toEqual(["validate:answered#2", "submit:sent"]);

        wrapper.unmount();
    });

    // A wizard's own submit must show it is waiting.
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
