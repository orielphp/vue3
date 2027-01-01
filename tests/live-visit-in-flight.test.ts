import { HttpCancelledError, http, router } from "@inertiajs/core";
import type { HttpRequestConfig, HttpResponse } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it } from "vitest";

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

/**
 * A live GET form's visits through Inertia's REAL router and form with a recording client: which
 * request a change made during a visit sends, and that it replaces the one in flight.
 */

const requests: HttpRequestConfig[] = [];

beforeEach(() => {
    requests.length = 0;
    window.history.replaceState({}, "", "/dash");

    http.setClient({
        request: (config: HttpRequestConfig) =>
            new Promise<HttpResponse>((_resolve, reject) => {
                requests.push(config);
                config.signal?.addEventListener("abort", () => reject(new HttpCancelledError("cancelled")));
            }),
    });

    router.init({
        initialPage: { component: "Page", props: { errors: {} }, url: "/dash", version: null, rescuedProps: [], rememberedState: {}, flash: {} },
        resolveComponent: async () => ({}),
        swapComponent: async () => undefined,
    });
});

afterEach(() => {
    router.cancelAll();
});

// The form's own debounce is a real 150ms timer.
async function debounced(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 180));
    await flushPromises();
}

const addressed = (request: HttpRequestConfig) => decodeURIComponent(new URL(String(request.url), "http://localhost").search);

it("replaces the visit in flight with one carrying both changes, and names no empty field", async () => {
    const node: OrielNode = {
        type: "form",
        props: { action: "/dash?sort=name", method: "get", live: true, statePath: "filters" },
        children: ["name", "city", "team"].map((name) => ({ type: "text-input", props: { name, label: name } })),
    };
    const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node } });
    await flushPromises();
    const inputs = wrapper.findAll("input");

    await inputs[0]!.setValue("Ada");
    await debounced();

    expect(requests.map(addressed)).toEqual(["?sort=name&filters[name]=Ada"]);

    await inputs[1]!.setValue("Oslo");
    await debounced();

    expect(requests.map(addressed)).toEqual(["?sort=name&filters[name]=Ada", "?sort=name&filters[name]=Ada&filters[city]=Oslo"]);
    expect(requests.map((request) => request.signal?.aborted)).toEqual([true, false]);
    wrapper.unmount();
});
