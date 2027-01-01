import { HttpCancelledError, HttpNetworkError, http, router } from "@inertiajs/core";
import type { HttpRequestConfig, HttpResponse } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const hoisted = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("vue-sonner", () => ({ toast: { error: hoisted.toastError, warning: hoisted.toastError } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielModal from "@/components/OrielModal.vue";
import { fireOrielBulkAction } from "@/composables/orielAction";
import { inlineNotifications, resetInlineBag } from "@/lib/inlineBag";

/**
 * What the reader sees when a drawn action's call is refused (D18), through the REAL core router
 * with a recording client: which callback a failing status reaches, and whether Inertia's error
 * dialog opens, is Inertia's, and a stub repeats what its author believed.
 */

type Pending = { config: HttpRequestConfig; settle: (response: HttpResponse) => void };

const pending: Pending[] = [];
// Inertia opens its error dialog unless this event is prevented, and an onHttpException that
// returns false never fires it. Recorded and prevented, since the dialog's iframe cannot load here.
let dialogs = 0;

beforeEach(() => {
    pending.length = 0;
    hoisted.toastError.mockClear();
    resetInlineBag();
    document.body.innerHTML = "";
    window.history.replaceState({}, "", "/blog/posts/1");

    http.setClient({
        request: (config: HttpRequestConfig) =>
            new Promise<HttpResponse>((resolve) => {
                pending.push({ config, settle: resolve });
                config.signal?.addEventListener("abort", () => resolve(Promise.reject(new HttpCancelledError("cancelled")) as never));
            }),
    });

    dialogs = 0;
    router.on("httpException", (event) => {
        dialogs += 1;
        event.preventDefault();
    });

    router.init({
        initialPage: { component: "Page", props: { errors: {} }, url: "/blog/posts/1", version: null, rescuedProps: [], rememberedState: {}, flash: {} },
        resolveComponent: async () => ({}),
        swapComponent: async () => undefined,
    });
});

afterEach(() => {
    router.cancelAll();
});

const sent = () => new Promise((resolve) => setTimeout(resolve, 0));
const dialogOpen = () => dialogs > 0;
const FORBIDDEN_PAGE = "<html><body>403 Forbidden</body></html>";
const toasted = () => hoisted.toastError.mock.calls.map((call) => String(call[0]));

const callNode: OrielNode = { type: "action", key: "unpublish", props: { label: "Unpublish", action: "/blog/posts/1/_oriel/call/unpublish" }, children: [] };

async function press() {
    const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: callNode } });

    wrapper.find("button").element.click();
    await sent();
    await flushPromises();

    expect(pending, "the click sent its call").toHaveLength(1);

    return wrapper;
}

describe("a header, row or group action call (an Inertia visit)", () => {
    it("answers 403 with the forbidden toast, no dialog, and a usable button", async () => {
        const wrapper = await press();

        expect(wrapper.find("button").attributes("disabled")).toBeDefined();

        pending[0]!.settle({ status: 403, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([expect.stringContaining("not allowed")]);
        expect(dialogOpen()).toBe(false);
        expect(wrapper.find("button").attributes("disabled")).toBeUndefined();
    });

    it("speaks the server's own toast alone when the 403 carries core's bag", async () => {
        await press();

        pending[0]!.settle({
            status: 403,
            data: JSON.stringify({ message: "No.", oriel: { notifications: [{ id: "n1", title: "Not yours" }] } }),
            headers: {},
        });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(inlineNotifications().value.map((notification) => notification.title)).toEqual(["Not yours"]);
        expect(dialogOpen()).toBe(false);
    });

    it.each([404, 409])("answers %i with the generic failure toast, no dialog, and a usable button (D22)", async (status) => {
        const wrapper = await press();

        pending[0]!.settle({ status, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(["Could not save your changes."]);
        expect(dialogOpen()).toBe(false);
        expect(wrapper.find("button").attributes("disabled")).toBeUndefined();
    });

    it.each([404, 409])("speaks the server's own toast alone when the %i carries core's bag (D22)", async (status) => {
        await press();

        pending[0]!.settle({
            status,
            data: JSON.stringify({ message: "Gone.", oriel: { notifications: [{ id: "n1", title: "Already handled" }] } }),
            headers: {},
        });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(inlineNotifications().value.map((notification) => notification.title)).toEqual(["Already handled"]);
        expect(dialogOpen()).toBe(false);
    });

    it.each([419, 429, 500])("keeps Inertia's dialog and draws no toast on a %i", async (status) => {
        await press();

        pending[0]!.settle({ status, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(dialogOpen()).toBe(true);
    });
});

describe("a bulk action call", () => {
    it("answers 403 with the forbidden toast, no dialog, and processing off again", async () => {
        const processing = ref(false);

        fireOrielBulkAction({ action: "/blog/posts/bulk-destroy" }, { mode: "explicit", records: ["1"] } as never, processing);
        await sent();

        expect(processing.value).toBe(true);

        pending[0]!.settle({ status: 403, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([expect.stringContaining("not allowed")]);
        expect(dialogOpen()).toBe(false);
        expect(processing.value).toBe(false);
    });
});

describe("a modal's submit", () => {
    const modalAction: OrielNode = {
        type: "action",
        key: "rename",
        props: { label: "Rename", action: "/blog/posts/1/_oriel/call/rename", modal: { heading: "Rename" } },
        children: [{ type: "text-input", props: { name: "title", label: "Title" } }],
    };
    const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

    it("answers 403 with the forbidden toast and no dialog, and the modal stays open", async () => {
        const wrapper = mount(OrielModal, { attachTo: document.body, props: { node: modalAction, chrome } });

        await sent();
        await flushPromises();

        document.body.querySelector("form")!.requestSubmit();
        await sent();
        await flushPromises();

        expect(pending, "the submit sent its call").toHaveLength(1);

        pending[0]!.settle({ status: 403, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([expect.stringContaining("not allowed")]);
        expect(dialogOpen()).toBe(false);
        expect(wrapper.emitted("close")).toBeUndefined();
        expect(document.body.querySelector("form")).not.toBeNull();
    });

    it.each([
        [404, ["Could not save your changes."], false],
        [409, ["Could not save your changes."], false],
        [500, [], true],
    ])("answers %i with toasts %j, dialog %s, and the modal stays open (D22)", async (status, toasts, dialog) => {
        const wrapper = mount(OrielModal, { attachTo: document.body, props: { node: modalAction, chrome } });

        await sent();
        await flushPromises();

        document.body.querySelector("form")!.requestSubmit();
        await sent();
        await flushPromises();

        pending[0]!.settle({ status, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(toasts);
        expect(dialogOpen()).toBe(dialog);
        expect(wrapper.emitted("close")).toBeUndefined();
    });
});

describe("a bulk action call, failures other than a refusal (D22)", () => {
    it.each([404, 409])("answers %i with the generic failure toast and processing off again", async (status) => {
        const processing = ref(false);

        fireOrielBulkAction({ action: "/blog/posts/bulk-destroy" }, { mode: "explicit", records: ["1"] } as never, processing);
        await sent();

        pending[0]!.settle({ status, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(["Could not save your changes."]);
        expect(dialogOpen()).toBe(false);
        expect(processing.value).toBe(false);
    });

    it("keeps Inertia's dialog on a 500", async () => {
        const processing = ref(false);

        fireOrielBulkAction({ action: "/blog/posts/bulk-destroy" }, { mode: "explicit", records: ["1"] } as never, processing);
        await sent();

        pending[0]!.settle({ status: 500, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(dialogOpen()).toBe(true);
    });
});

describe("a call made with no connection", () => {
    const dropped = () => Promise.reject(new HttpNetworkError("Network error", "/blog")) as never;
    let leaked = 0;
    let stop = () => {};

    // An application's own networkError listener must not speak a second time.
    beforeEach(() => {
        leaked = 0;
        stop = router.on("networkError", (event) => {
            leaked += 1;
            event.preventDefault();
        });
    });

    afterEach(() => stop());

    it("says a bulk action failed, with processing off again", async () => {
        const processing = ref(false);

        fireOrielBulkAction({ action: "/blog/posts/bulk-destroy" }, { mode: "explicit", records: ["1"] } as never, processing);
        await sent();

        pending[0]!.settle(dropped());
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(["Could not save your changes."]);
        expect(leaked).toBe(0);
        expect(processing.value).toBe(false);
    });

    it("says an action failed and leaves its button usable", async () => {
        const wrapper = await press();

        pending[0]!.settle(dropped());
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(["Could not save your changes."]);
        expect(leaked).toBe(0);
        expect(wrapper.find("button").attributes("disabled")).toBeUndefined();
    });

    it("leaves an error that is not the network's to Inertia", async () => {
        await press();

        pending[0]!.settle(Promise.reject(new TypeError("broken page")) as never);
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(leaked).toBe(1);
    });
});

describe("a page form's submit (D21, D22)", () => {
    const pageForm: OrielNode = {
        type: "form",
        props: { action: "/blog/posts", method: "post", submitLabel: "Save" },
        children: [{ type: "text-input", props: { name: "title", label: "Title" } }],
    };

    async function submit() {
        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: pageForm } });

        await flushPromises();

        const input = wrapper.find("input");

        await input.setValue("My typed title");
        wrapper.find("form").element.requestSubmit();
        await sent();
        await flushPromises();

        expect(pending, "the submit sent its visit").toHaveLength(1);

        return { wrapper, input };
    }

    it("answers 403 with the forbidden toast, no dialog, the typed value kept and the button usable", async () => {
        const { wrapper, input } = await submit();

        pending[0]!.settle({ status: 403, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([expect.stringContaining("not allowed")]);
        expect(dialogOpen()).toBe(false);
        expect((input.element as HTMLInputElement).value).toBe("My typed title");
        expect(wrapper.find("button[type=submit]").attributes("disabled")).toBeUndefined();
    });

    it("speaks the server's own toast alone when the 403 carries core's bag", async () => {
        await submit();

        pending[0]!.settle({
            status: 403,
            data: JSON.stringify({ message: "No.", oriel: { notifications: [{ id: "n1", title: "Not yours" }] } }),
            headers: {},
        });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(inlineNotifications().value.map((notification) => notification.title)).toEqual(["Not yours"]);
        expect(dialogOpen()).toBe(false);
    });

    it.each([404, 409])("answers %i with the generic failure toast and no dialog", async (status) => {
        const { input } = await submit();

        pending[0]!.settle({ status, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(["Could not save your changes."]);
        expect(dialogOpen()).toBe(false);
        expect((input.element as HTMLInputElement).value).toBe("My typed title");
    });

    it("says the submit failed with no connection, the typed value kept", async () => {
        const { input } = await submit();

        pending[0]!.settle(Promise.reject(new HttpNetworkError("Network error", "/blog/posts")) as never);
        await sent();
        await flushPromises();

        expect(toasted()).toEqual(["Could not save your changes."]);
        expect((input.element as HTMLInputElement).value).toBe("My typed title");
    });

    it("keeps Inertia's dialog and draws no toast on a 500", async () => {
        await submit();

        pending[0]!.settle({ status: 500, data: FORBIDDEN_PAGE, headers: {} });
        await sent();
        await flushPromises();

        expect(toasted()).toEqual([]);
        expect(dialogOpen()).toBe(true);
    });
});
