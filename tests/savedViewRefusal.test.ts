import { HttpCancelledError, HttpNetworkError, http, router } from "@inertiajs/core";
import type { HttpRequestConfig, HttpResponse } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("vue-sonner", () => ({ toast: { error: hoisted.toastError, warning: hoisted.toastError } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { inlineNotifications, resetInlineBag } from "@/lib/inlineBag";

/**
 * What the reader sees when a saved view's save or delete is refused (D23), through the REAL core
 * router with a recording client, as tests/actionCallRefusal.test.ts does for an action call.
 */

type Pending = { config: HttpRequestConfig; settle: (response: HttpResponse) => void };

const pending: Pending[] = [];
let dialogs = 0;
const attached: { unmount: () => void }[] = [];
let stopListening = () => {};

beforeEach(() => {
    pending.length = 0;
    hoisted.toastError.mockClear();
    resetInlineBag();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/members");

    http.setClient({
        request: (config: HttpRequestConfig) =>
            new Promise<HttpResponse>((resolve) => {
                pending.push({ config, settle: resolve });
                config.signal?.addEventListener("abort", () => resolve(Promise.reject(new HttpCancelledError("cancelled")) as never));
            }),
    });

    dialogs = 0;
    stopListening = router.on("httpException", (event) => {
        dialogs += 1;
        event.preventDefault();
    });

    router.init({
        initialPage: { component: "Page", props: { errors: {} }, url: "/members", version: null, rescuedProps: [], rememberedState: {}, flash: {} },
        resolveComponent: async () => ({}),
        swapComponent: async () => undefined,
    });
});

afterEach(() => {
    router.cancelAll();
    stopListening();

    while (attached.length > 0) {
        attached.pop()!.unmount();
    }

    document.body.innerHTML = "";
});

const sent = () => new Promise((resolve) => setTimeout(resolve, 0));
const toasted = () => hoisted.toastError.mock.calls.map((call) => String(call[0]));
const inPortal = (selector: string) => document.querySelector<HTMLElement>(selector);
const PAGE = "<html><body>error</body></html>";

const TABLE: OrielNode = {
    type: "table",
    props: {
        id: "members",
        columns: [{ key: "name", label: "Name" }],
        rows: [{ _key: "1", name: "Ada Lovelace" }],
        pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
        savedViews: {
            items: [{ key: "admins", label: "Admins first" }],
            save: { url: "/saved-views" },
            delete: { url: "/saved-views/{key}" },
        },
    },
};

async function openMenu() {
    const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: TABLE } });

    attached.push(wrapper);

    const trigger = wrapper.find('[data-slot="table-saved-views-trigger"]');

    await trigger.trigger("pointerdown", { button: 0 });
    await trigger.trigger("click");
    await vi.waitFor(() => expect(inPortal('[data-slot="table-saved-views"]')).not.toBeNull());

    return wrapper;
}

async function startSave() {
    await openMenu();
    inPortal('[data-slot="table-saved-views-save"]')!.click();
    await vi.waitFor(() => expect(inPortal('[data-slot="table-saved-view-label"]')).not.toBeNull());

    const input = inPortal('[data-slot="table-saved-view-label"]') as HTMLInputElement;

    input.value = "Mine";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await flushPromises();
    inPortal('[data-slot="table-saved-view-confirm"]')!.click();
    await sent();
    await flushPromises();

    expect(pending, "the save sent its visit").toHaveLength(1);
}

async function startDelete() {
    await openMenu();
    inPortal('[data-slot="table-saved-view-delete"]')!.click();
    await sent();
    await flushPromises();

    expect(pending, "the delete sent its visit").toHaveLength(1);
}

const confirmDisabled = () => inPortal('[data-slot="table-saved-view-confirm"]')!.hasAttribute("disabled");

describe("saving a view", () => {
    it("answers 403 with the forbidden toast, no dialog, the name kept and the button usable", async () => {
        await startSave();

        expect(confirmDisabled()).toBe(true);

        pending[0]!.settle({ status: 403, data: PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([expect.stringContaining("not allowed")]);
        expect(dialogs).toBe(0);
        expect((inPortal('[data-slot="table-saved-view-label"]') as HTMLInputElement).value).toBe("Mine");
        expect(confirmDisabled()).toBe(false);
    });

    it.each([404, 409])("answers %i with the generic failure toast, no dialog, and the button usable", async (status) => {
        await startSave();

        pending[0]!.settle({ status, data: PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(["Could not save your changes."]);
        expect(dialogs).toBe(0);
        expect(inPortal('[data-slot="table-saved-view-dialog"]')).not.toBeNull();
        expect(confirmDisabled()).toBe(false);
    });

    it("speaks the server's own toast alone when the answer carries core's bag", async () => {
        await startSave();

        pending[0]!.settle({
            status: 409,
            data: JSON.stringify({ message: "Taken.", oriel: { notifications: [{ id: "n1", title: "Name taken" }] } }),
            headers: {},
        });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(inlineNotifications().value.map((notification) => notification.title)).toEqual(["Name taken"]);
        expect(dialogs).toBe(0);
    });

    it.each([419, 429, 500])("keeps Inertia's dialog and draws no toast on a %i", async (status) => {
        await startSave();

        pending[0]!.settle({ status, data: PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(dialogs).toBe(1);
        expect(confirmDisabled()).toBe(false);
    });
});

describe("a saved view call with no connection", () => {
    it.each([["save", startSave], ["delete", startDelete]] as const)("says the %s failed", async (_call, start) => {
        await start();

        pending[0]!.settle(Promise.reject(new HttpNetworkError("Network error", "/saved-views")) as never);
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(["Could not save your changes."]);
    });
});

describe("deleting a view", () => {
    it("answers 403 with the forbidden toast, no dialog, and the menu as it was", async () => {
        await startDelete();

        pending[0]!.settle({ status: 403, data: PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([expect.stringContaining("not allowed")]);
        expect(dialogs).toBe(0);
        expect(inPortal('[data-slot="table-saved-views"]')).not.toBeNull();
        expect(inPortal('[data-slot="table-saved-view-delete"]')).not.toBeNull();
    });

    it.each([404, 409])("answers %i with the generic failure toast and no dialog", async (status) => {
        await startDelete();

        pending[0]!.settle({ status, data: PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(["Could not save your changes."]);
        expect(dialogs).toBe(0);
        expect(inPortal('[data-slot="table-saved-views"]')).not.toBeNull();
    });

    it("speaks the server's own toast alone when the answer carries core's bag", async () => {
        await startDelete();

        pending[0]!.settle({
            status: 403,
            data: JSON.stringify({ message: "No.", oriel: { notifications: [{ id: "n1", title: "Not yours" }] } }),
            headers: {},
        });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(inlineNotifications().value.map((notification) => notification.title)).toEqual(["Not yours"]);
        expect(dialogs).toBe(0);
    });

    it("keeps Inertia's dialog and draws no toast on a 500", async () => {
        await startDelete();

        pending[0]!.settle({ status: 500, data: PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(dialogs).toBe(1);
    });
});
