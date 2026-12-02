import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HttpCancelledError, http, router } from "@inertiajs/core";
import type { HttpRequestConfig, HttpResponse } from "@inertiajs/core";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { orielFollowUp } from "@/composables/orielDeferred";
import { useOrielPoll } from "@/composables/orielPoll";

/**
 * What Inertia's own router cancels when the reader navigates, pinned against the REAL core router
 * with a recording HTTP client, because the page lane, the deferred registry and the form's owed
 * re-evaluations are built on the rule and a mocked router can only repeat what its author
 * believed.
 *
 * Since 3.7 a visit cancels the async requests aimed at the page being left and no others. The
 * page-form reactive posts go to another path, so they survive a visit; 3.6 cancelled them. Before
 * 3.10 it cancelled them when the visit started; from 3.10 (inertiajs/inertia#3333 and #3344) only
 * when its response replaces the page, so the renderer cancels its own follow-ups at the start
 * itself (`orielFollowUp`), which these tests assert on every version.
 */

const { version } = JSON.parse(readFileSync(resolve(__dirname, "../node_modules/@inertiajs/core/package.json"), "utf8")) as { version: string };
const minor = Number(version.split(".")[1]);
const cancelsAtStart = minor < 10;

type Pending = { config: HttpRequestConfig; settle: (response: HttpResponse) => void; fail: (error: Error) => void };

const pending: Pending[] = [];
const cancelled: string[] = [];

function page(url: string) {
    return {
        component: "Page",
        props: { errors: {}, region: "old" },
        url,
        version: null,
        rescuedProps: [],
        rememberedState: {},
        flash: {},
    };
}

beforeEach(() => {
    pending.length = 0;
    cancelled.length = 0;
    window.history.replaceState({}, "", "/a");

    http.setClient({
        request: (config: HttpRequestConfig) =>
            new Promise<HttpResponse>((resolve, reject) => {
                pending.push({ config, settle: resolve, fail: reject });
                config.signal?.addEventListener("abort", () => {
                    cancelled.push(config.url);
                    reject(new HttpCancelledError("cancelled"));
                });
            }),
    });

    router.init({ initialPage: page("/a"), resolveComponent: async () => ({}), swapComponent: async () => undefined });
});

afterEach(() => {
    router.cancelAll();
});

const sent = () => new Promise((resolve) => setTimeout(resolve, 0));

const aimedAt = (path: string) => pending.filter((entry) => new URL(entry.config.url, "http://localhost").pathname === path);

describe("a visit to another path", () => {
    it("cancels the renderer's follow-up of the page being left when it starts", async () => {
        router.reload(orielFollowUp({ only: ["region"] }));
        await sent();
        expect(aimedAt("/a")).toHaveLength(1);

        router.visit("/b");
        await sent();

        expect(cancelled.map((url) => new URL(url, "http://localhost").pathname)).toContain("/a");
    });

    it("leaves the renderer's follow-up running when a partial reload of the same page starts", async () => {
        router.reload(orielFollowUp({ only: ["region"] }));
        await sent();

        router.reload({ only: ["other"] });
        await sent();

        expect(cancelled).toEqual([]);
    });

    it("leaves the renderer's follow-up running when a prefetch of another path starts", async () => {
        router.reload(orielFollowUp({ only: ["region"] }));
        await sent();

        router.prefetch("/c");
        await sent();

        // Positive control: the prefetch was sent, so its start ran.
        expect(aimedAt("/c")).toHaveLength(1);
        expect(cancelled).toEqual([]);

        aimedAt("/c")[0]!.settle({ status: 200, data: JSON.stringify(page("/c")), headers: { "x-inertia": "true" } });
        await sent();
    });

    // The library fact the renderer stopped relying on: a plain async reload is cancelled when the
    // visit starts before 3.10, and only once the visit's response replaces the page from 3.10.
    it(`cancels a plain async reload of the page being left ${cancelsAtStart ? "when the visit starts" : "only when the visit's page replaces it"}`, async () => {
        router.reload({ only: ["region"] });
        await sent();

        router.visit("/b");
        await sent();

        expect(cancelled.map((url) => new URL(url, "http://localhost").pathname)).toEqual(cancelsAtStart ? ["/a"] : []);

        aimedAt("/b")[0]!.settle({ status: 200, data: JSON.stringify(page("/b")), headers: { "x-inertia": "true" } });
        await sent();

        expect(cancelled.map((url) => new URL(url, "http://localhost").pathname)).toEqual(["/a"]);
    });

    it("leaves an async post to a different path running, which is how the reactive endpoint's round trips behave", async () => {
        router.post("/a/reactive", {}, { async: true, only: ["region"] });
        await sent();
        expect(aimedAt("/a/reactive")).toHaveLength(1);

        router.visit("/b");
        await sent();

        // POSITIVE CONTROL: the same visit cancelled the reload in the test above.
        expect(cancelled.map((url) => new URL(url, "http://localhost").pathname)).not.toContain("/a/reactive");
    });

    it("cancels the renderer's follow-up when a post to another path starts, which is how a reactive round trip still owes the follow-ups", async () => {
        router.reload(orielFollowUp({ only: ["region"] }));
        await sent();

        router.post("/a/reactive", {}, { async: true, only: ["region"] });
        await sent();

        expect(cancelled.map((url) => new URL(url, "http://localhost").pathname)).toEqual(["/a"]);
    });

    it(`${cancelsAtStart ? "cancels" : "no longer cancels"} a plain async reload when a post to another path answers with the same page`, async () => {
        router.reload({ only: ["region"] });
        await sent();

        router.post("/a/reactive", {}, { async: true, only: ["region"], preserveUrl: true });
        await sent();
        aimedAt("/a/reactive")[0]!.settle({ status: 200, data: JSON.stringify(page("/a")), headers: { "x-inertia": "true" } });
        await sent();

        expect(cancelled.map((url) => new URL(url, "http://localhost").pathname)).toEqual(cancelsAtStart ? ["/a"] : []);
    });
});

describe("two async posts to the reactive endpoint", () => {
    it("both stay in flight and apply in arrival order, so Inertia gives no ordering and the page lane does", async () => {
        const applied: string[] = [];

        router.post("/a/reactive", { n: 1 }, { async: true, only: ["region"], onSuccess: () => void applied.push("first") });
        router.post("/a/reactive", { n: 2 }, { async: true, only: ["region"], onSuccess: () => void applied.push("second") });
        await sent();

        expect(aimedAt("/a/reactive")).toHaveLength(2);
        expect(cancelled).toEqual([]);

        const answer = { status: 200, data: JSON.stringify(page("/a")), headers: { "x-inertia": "true" } };
        pending[1]!.settle(answer);
        await sent();
        pending[0]!.settle(answer);
        await sent();

        expect(applied).toEqual(["second", "first"]);
    });
});

describe("a cancel that arrives after the response", () => {
    it("does nothing, so an older answer lands before the visit that superseded it", async () => {
        let cancel: (() => void) | undefined;
        let cancels = 0;

        router.reload({ only: ["region"], onCancelToken: (token) => (cancel = () => token.cancel()), onCancel: () => cancels++ });
        await sent();

        pending[0]!.settle({ status: 200, data: JSON.stringify(page("/a")), headers: { "x-inertia": "true" } });
        await sent();
        cancel?.();
        await sent();

        expect(cancel).toBeDefined();
        expect(cancels).toBe(0);
    });

    it("still cancels a request that has no response yet", async () => {
        let cancel: (() => void) | undefined;
        let cancels = 0;

        router.reload({ only: ["region"], onCancelToken: (token) => (cancel = () => token.cancel()), onCancel: () => cancels++ });
        await sent();
        cancel?.();
        await sent();

        expect(cancels).toBe(1);
    });
});

// The poll's backoff rests on which callback a failing server reaches (renderer R4-02, T2-01):
// onError is Inertia's validation callback, a non-422 status runs onHttpException and a dead
// connection onNetworkError. Pinned here with the real poll, so tests/orielPoll.test.ts's stub
// repeats Inertia rather than its author.
describe("a poll tick the server fails", () => {
    function poller() {
        let controller: ReturnType<typeof useOrielPoll> | undefined;
        const wrapper = mount(defineComponent({
            setup() {
                controller = useOrielPoll("live", ref(1000));

                return () => h("div");
            },
        }));

        return { wrapper, controller: controller! };
    }

    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([
        ["a 500", (entry: Pending) => entry.settle({ status: 500, data: "Server Error", headers: {} })],
        ["a dropped connection", (entry: Pending) => entry.fail(new Error("Network Error"))],
    ])("backs off on %s, without Inertia's error dialog", async (_, fail) => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        const { wrapper, controller } = poller();

        vi.advanceTimersByTime(1000);
        await sent();
        expect(aimedAt("/a")).toHaveLength(1);

        fail(pending[0]!);
        await sent();

        expect(controller.backoff).toBe(2);
        expect(controller.inFlight).toBe(false);
        expect(document.querySelector("dialog, iframe")).toBeNull();

        wrapper.unmount();
    });

    it("never reaches onError for either, which Inertia keeps for validation errors", async () => {
        const reached: string[] = [];
        const record = { onError: () => void reached.push("onError"), onHttpException: () => (reached.push("onHttpException"), false), onNetworkError: () => (reached.push("onNetworkError"), false) };

        router.reload({ only: ["region"], ...record });
        router.reload({ only: ["region"], async: true, ...record });
        await sent();
        pending[0]!.settle({ status: 500, data: "Server Error", headers: {} });
        pending[1]!.fail(new Error("Network Error"));
        await sent();

        expect(reached.sort()).toEqual(["onHttpException", "onNetworkError"]);
    });
});
