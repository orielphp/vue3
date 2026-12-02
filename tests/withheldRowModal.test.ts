import { HttpCancelledError, http, router } from "@inertiajs/core";
import type { HttpRequestConfig, HttpResponse } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("vue-sonner", () => ({ toast: { error: hoisted.toastError } }));

import type { OrielNode } from "@/index";
import OrielModal from "@/components/OrielModal.vue";

/**
 * A row's modal withheld until its row is named: it opens on a spinner and its first round trip
 * brings its fields. Driven through the REAL core router with a recording client, because which
 * callback a failing answer reaches (onHttpException for a status, onNetworkError for a dead
 * connection, neither onError) is Inertia's, and a stub repeats what its author believed.
 */

const REACTIVE = "/projects/_oriel/reactive";
const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

type Pending = { config: HttpRequestConfig; settle: (response: HttpResponse) => void; fail: (error: Error) => void };

const pending: Pending[] = [];

const withheld: OrielNode = {
    type: "action",
    key: "audit",
    props: { label: "Audit", action: "/projects/7/audit", reactive: REACTIVE, record: "7", modal: { heading: "Audit" } },
    children: [],
};

beforeEach(() => {
    pending.length = 0;
    hoisted.toastError.mockClear();
    document.body.innerHTML = "";
    window.history.replaceState({}, "", "/projects");

    http.setClient({
        request: (config: HttpRequestConfig) =>
            new Promise<HttpResponse>((resolve, reject) => {
                pending.push({ config, settle: resolve, fail: reject });
                config.signal?.addEventListener("abort", () => reject(new HttpCancelledError("cancelled")));
            }),
    });

    router.init({
        initialPage: { component: "Page", props: { errors: {} }, url: "/projects", version: null, rescuedProps: [], rememberedState: {}, flash: {} },
        resolveComponent: async () => ({}),
        swapComponent: async () => undefined,
    });
});

afterEach(() => {
    router.cancelAll();
    vi.useRealTimers();
});

const sent = () => new Promise((resolve) => setTimeout(resolve, 0));

const roundTrips = () => pending.filter((entry) => new URL(entry.config.url, "http://localhost").pathname === REACTIVE);

async function open() {
    const wrapper = mount(OrielModal, { props: { node: withheld, chrome } });

    await sent();
    await flushPromises();

    expect(roundTrips(), "the mount pass names the row").toHaveLength(1);

    return wrapper;
}

const spinner = () => document.body.textContent?.includes("Loading") ?? false;
const panel = () => document.body.textContent?.includes("Could not load.") ?? false;

describe("a withheld row modal whose round trip fails", () => {
    it("closes on a 403 with the refusal toast, and never leaves the spinner", async () => {
        const wrapper = await open();

        expect(spinner()).toBe(true);

        vi.useFakeTimers({ toFake: ["setTimeout"] });
        roundTrips()[0]!.settle({ status: 403, data: JSON.stringify({ message: "No." }), headers: {} });
        await vi.advanceTimersByTimeAsync(300);

        expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("not allowed"));
        expect(wrapper.emitted("close")).toHaveLength(1);
        expect(document.querySelector("dialog, iframe")).toBeNull();
    });

    it("closes on a 404 without a toast", async () => {
        const wrapper = await open();

        vi.useFakeTimers({ toFake: ["setTimeout"] });
        roundTrips()[0]!.settle({ status: 404, data: "Not Found", headers: {} });
        await vi.advanceTimersByTimeAsync(300);

        expect(hoisted.toastError).not.toHaveBeenCalled();
        expect(wrapper.emitted("close")).toHaveLength(1);
    });

    it.each([
        ["a 500", (entry: Pending) => entry.settle({ status: 500, data: "Server Error", headers: {} })],
        ["a dead network", (entry: Pending) => entry.fail(new Error("Network Error"))],
    ])("shows the retry panel on %s, and the retry asks again", async (_name, fail) => {
        const wrapper = await open();

        fail(roundTrips()[0]!);
        await sent();
        await flushPromises();

        expect(panel()).toBe(true);
        expect(spinner()).toBe(false);
        expect(wrapper.emitted("close")).toBeUndefined();
        // Inertia's own error dialog stays away: the panel is the answer.
        expect(document.querySelector("dialog, iframe")).toBeNull();

        const retry = Array.from(document.body.querySelectorAll("button")).find((button) => button.textContent?.includes("Try again"));
        retry!.click();
        await sent();
        await flushPromises();

        expect(roundTrips()).toHaveLength(2);
        expect(panel()).toBe(false);
        expect(spinner()).toBe(true);
    });
});
