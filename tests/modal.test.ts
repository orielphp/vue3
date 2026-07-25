import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// OrielModal owns the prefill fetch (ADR-0018 amendment A2). useHttp is spied so
// the fetch (or its absence) is observable; useForm is the shared stub, since the
// ready branch mounts a real OrielForm.
const hoisted = vi.hoisted(() => ({
    httpGet: vi.fn((_url: string) => Promise.resolve({})),
    forms: [] as unknown[],
    toastError: vi.fn(),
}));

// The Part B treatments raise a toast beside the fetch-error state, so the toast
// surface is spied. Only vue-sonner's imperative call is mocked here; the
// toaster's own rendering has its own real-component suite.
vi.mock("vue-sonner", () => ({ toast: { error: hoisted.toastError } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        http: {
            getClient: () => ({
                request: ({ url }: { url: string }) =>
                    hoisted.httpGet(url).then((data: unknown) => ({ status: 200, data: JSON.stringify(data), headers: {} })),
            }),
        },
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

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

function editNode(): OrielNode {
    return { type: "action", props: { label: "Edit", action: "/users/7" }, children: [{ type: "text-input", props: { name: "name" } }] };
}

beforeEach(() => {
    hoisted.httpGet.mockClear();
    hoisted.httpGet.mockImplementation(() => Promise.resolve({}));
    hoisted.forms.length = 0;
    hoisted.toastError.mockClear();
});

/** Rejects the way Inertia's client rejects: an error carrying the response. */
function httpFailure(status: number, headers: Record<string, string> = {}): () => Promise<never> {
    return () => Promise.reject({ response: { status, data: JSON.stringify({ message: "no" }), headers } });
}

describe("OrielModal prefill fetch", () => {
    it("makes no request when opened without a prefill url (a create modal opens instantly)", () => {
        mount(OrielModal, { props: { node: editNode(), chrome } });

        expect(hoisted.httpGet).not.toHaveBeenCalled();
    });

    it("fetches the prefill url exactly once on open (an edit modal)", () => {
        mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });

        expect(hoisted.httpGet).toHaveBeenCalledOnce();
        expect(hoisted.httpGet).toHaveBeenCalledWith("/users/7");
    });
});

describe("OrielModal animated close (ADR-0018 unified close amendment)", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("defers the close emit until the exit transition has run, and is idempotent", async () => {
        const wrapper = mount(OrielModal, { props: { node: editNode(), chrome, closing: false } });

        // A server close effect marks this entry closing (the same path a user
        // dismissal takes). The modal must not leave the stack yet: close is
        // deferred so the vendored exit animation can play.
        await wrapper.setProps({ closing: true });
        expect(wrapper.emitted("close")).toBeUndefined();

        // A repeat close for the same modal (a click racing the flashed effect)
        // schedules no second removal.
        await wrapper.setProps({ closing: false });
        await wrapper.setProps({ closing: true });

        vi.advanceTimersByTime(150);
        await nextTick();

        expect(wrapper.emitted("close")).toHaveLength(1);
    });
});

// ---- ADR-0035 Part B: the prefill fetch stops swallowing a failure ----

describe("OrielModal prefill failures (ADR-0035 Part B)", () => {
    async function mountFailing(status: number, headers: Record<string, string> = {}) {
        hoisted.httpGet.mockImplementation(httpFailure(status, headers));

        const wrapper = mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
        await flushPromises();
        await nextTick();

        return wrapper;
    }

    it("says the session expired on a 419, and still shows its fetch-error state", async () => {
        await mountFailing(419);

        // Both, deliberately: the form genuinely has no values, so the error
        // state is right, and the toast is what says WHICH failure it was. Before
        // Part B an expired session read as a broken endpoint and the reader
        // retried forever. The dialog is portalled, so the error state is read off
        // the document rather than the wrapper.
        expect(document.body.textContent).toContain("Could not load.");
        expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("expired"));
    });

    it("says the same on a 401, the status a read actually gets", async () => {
        await mountFailing(401);

        expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("expired"));
    });

    it("says to wait on a 429", async () => {
        await mountFailing(429, { "retry-after": "30" });

        expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("Too many requests"));
    });

    it("stays quiet on a 500 and on a dead network, showing only the fetch-error state", async () => {
        await mountFailing(500);

        expect(document.body.textContent).toContain("Could not load.");
        expect(hoisted.toastError).not.toHaveBeenCalled();

        hoisted.httpGet.mockImplementation(() => Promise.reject(new Error("Network Error")));

        mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
        await flushPromises();
        await nextTick();

        expect(document.body.textContent).toContain("Could not load.");
        expect(hoisted.toastError).not.toHaveBeenCalled();
    });
});
