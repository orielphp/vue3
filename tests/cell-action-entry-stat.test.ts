import { HttpCancelledError, http, router } from "@inertiajs/core";
import type { HttpRequestConfig, HttpResponse } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielModal from "@/components/OrielModal.vue";

/**
 * D35: an Entry's and a Stat's cell action with a closure is a routed action node whose address is
 * the page's call route (core's CellActionOnEntryAndStatTest pins the wire shape: an `action` prop
 * holding an action node whose own `action` is that address, `{key}` kept where a row's modal names
 * its record). Clicking it sends the call through the REAL core router with a recording client.
 */
type Pending = { config: HttpRequestConfig; settle: (response: HttpResponse) => void };

const pending: Pending[] = [];

beforeEach(() => {
    pending.length = 0;
    document.body.innerHTML = "";
    window.history.replaceState({}, "", "/cae-entry");

    http.setClient({
        request: (config: HttpRequestConfig) =>
            new Promise<HttpResponse>((resolve, reject) => {
                pending.push({ config, settle: resolve });
                config.signal?.addEventListener("abort", () => reject(new HttpCancelledError("cancelled")));
            }),
    });

    router.init({
        initialPage: { component: "Page", props: { errors: {} }, url: "/cae-entry", version: null, rescuedProps: [], rememberedState: {}, flash: {} },
        resolveComponent: async () => ({}),
        swapComponent: async () => undefined,
    });
});

afterEach(() => {
    router.cancelAll();
});

const sent = () => new Promise((resolve) => setTimeout(resolve, 0));

function go(address: string, key: string): OrielNode {
    return { type: "action", key, props: { label: "Go", action: address }, children: [] };
}

async function press(root: ParentNode, selector = "button"): Promise<string> {
    const button = root.querySelector<HTMLButtonElement>(selector);

    expect(button, `${selector} is drawn`).not.toBeNull();

    button!.click();
    await sent();
    await flushPromises();

    expect(pending, "the click sent its call").toHaveLength(1);
    expect(pending[0]!.config.method).toBe("post");

    return new URL(pending[0]!.config.url, "http://localhost").pathname;
}

describe("a routed cell action on an entry and on a stat", () => {
    it("posts an entry's action to the call route with its address", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: {
                node: { type: "text-entry", props: { label: "Name", value: "Apollo", action: go("/cae-entry/_oriel/call/entry", "entry") } },
            },
        });

        expect(await press(wrapper.element, '[data-slot="entry-action"] button')).toBe("/cae-entry/_oriel/call/entry");
    });

    it("posts a stat's action to the call route with its address", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: { node: { type: "stat", props: { label: "Open", value: "1", action: go("/cae-stat/_oriel/call/stat", "stat") } } },
        });

        expect(await press(wrapper.element)).toBe("/cae-stat/_oriel/call/stat");
    });

    it("posts an entry's action in a row's view modal with the row's key where the address names it", async () => {
        const opener: OrielNode = {
            type: "action",
            key: "view",
            props: { label: "View", action: "/cae-projects/_oriel/call/view/5", record: "5", formless: true, modal: { heading: "View" } },
            children: [],
        };
        const template: OrielNode = {
            type: "action",
            key: "view",
            props: { label: "View", action: "/cae-projects/_oriel/call/view/{key}" },
            children: [],
            slots: {
                "modal-content": [
                    {
                        type: "infolist",
                        props: {},
                        children: [{ type: "text-entry", props: { label: "Name", value: "Apollo", action: go("/cae-projects/_oriel/call/modal-entry/{key}", "modal-entry") } }],
                    },
                ],
            },
        };

        mount(OrielModal, {
            attachTo: document.body,
            props: { node: opener, mounted: template, chrome: { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" } },
        });
        await sent();
        await flushPromises();

        expect(await press(document.body, '[data-slot="entry-action"] button')).toBe("/cae-projects/_oriel/call/modal-entry/5");
    });
});
