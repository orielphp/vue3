import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// R4-12: a reactive endpoint that already carries a query takes the page's query merged on, never a
// second "?" spliced in.
vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();

    return {
        ...actual,
        usePage: () => ({ props: {} }),
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "{}", headers: {} }) }) },
    };
});

import type { OrielNode } from "@/index";
import { useOrielModals } from "@/index";
import OrielModal from "@/components/OrielModal.vue";
import { ACTION_SCOPE_PROP } from "@/protocol";

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

const mounted: Array<ReturnType<typeof mount>> = [];

const spies = {} as { post: MockInstance<typeof router.post> };

beforeEach(() => {
    spies.post = vi.spyOn(router, "post").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();

    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    useOrielModals().stack.value.splice(0);
});

function respond(node: OrielNode | null, call = 0): void {
    const options = spies.post.mock.calls[call]![2] as {
        onBeforeUpdate: (page: { props: Record<string, unknown> }) => void;
        onSuccess?: (page: { props: Record<string, unknown> }) => void;
        onFinish?: () => void;
    };

    options.onBeforeUpdate({ props: { [ACTION_SCOPE_PROP]: node } });
    options.onSuccess?.({ props: { [ACTION_SCOPE_PROP]: node } });
    options.onFinish?.();
}


const url = (call: number): string => spies.post.mock.calls[call]![0] as string;

describe("a reactive endpoint that carries a query", () => {
    it("takes the page's query merged on, at the mount pass and at a field's round trip", async () => {
        window.history.replaceState({}, "", "/projects/1?a=1");

        const node: OrielNode = { type: "action", key: "retitle", props: { label: "Retitle", action: "/tasks/7/retitle", reactive: "/projects/_oriel/reactive?x=1", record: "7" } };
        mounted.push(mount(OrielModal, { props: { node, chrome }, attachTo: document.body }));
        await flushPromises();

        expect(url(0)).toBe("/projects/_oriel/reactive?x=1&a=1");

        respond({
            type: "action",
            key: "retitle",
            props: { label: "Retitle" },
            children: [{ type: "text-input", props: { name: "title", label: "Title", default: "Brief", live: true } }],
        });
        await nextTick();
        await flushPromises();

        const input = document.body.querySelector<HTMLInputElement>('[data-slot="input"]')!;

        input.value = "Brief 2";
        input.dispatchEvent(new Event("input"));
        await vi.waitFor(() => expect(spies.post).toHaveBeenCalledTimes(2));

        expect(url(1)).toBe("/projects/_oriel/reactive?x=1&a=1");
    });

    it("still splices nothing but the page's query onto a query free endpoint", async () => {
        window.history.replaceState({}, "", "/projects/1?a=1");

        const node: OrielNode = { type: "action", key: "retitle", props: { label: "Retitle", action: "/tasks/7/retitle", reactive: "/projects/_oriel/reactive", record: "7" } };
        mounted.push(mount(OrielModal, { props: { node, chrome }, attachTo: document.body }));
        await flushPromises();

        expect(url(0)).toBe("/projects/_oriel/reactive?a=1");
    });
});
