import { mount } from "@vue/test-utils";
import { beforeEach, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    post: vi.fn(),
}));

// A reactive re-evaluation is a router.post, so the request is under test: the server re-renders
// the same schema either way, and only the `only:` scope decides whether the client receives the
// half it asked about.
vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        router: { post: hoisted.post, reload: vi.fn(), visit: vi.fn() },
        useForm: (method: string, url: string, data: Record<string, unknown>) => makeStubForm(method, url, data),
        usePage: () => ({ props: {} }),
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { orielRegionNameKey } from "@/composables/orielPage";
import { FORM_SCOPE_PROP, REACTIVE_FORM as FORM_MEMBER, REACTIVE_KEY, REACTIVE_REGION } from "@/protocol";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * A form inside a region is not in the envelope: its nodes travel in the sibling `regions.<name>`
 * prop. A re-evaluation scoped to the envelope would be answered with a payload the client did not
 * ask for, so a conditional field inside a region, eager or deferred, would never appear.
 */
const REACTIVE_FORM: OrielNode = {
    type: "form",
    props: {
        action: "/checkout",
        reactive: "/checkout/_oriel/reactive",
    },
    children: [
        { type: "text-input", props: { name: "plan", label: "Plan", live: true } },
    ],
};

beforeEach(() => {
    hoisted.post.mockClear();
});

function reevaluate(region: string | undefined) {
    const wrapper = mount(OrielNodeRenderer, {
        props: { node: REACTIVE_FORM },
        global: region === undefined ? {} : { provide: { [orielRegionNameKey as symbol]: region } },
    });

    const input = wrapper.find('[data-slot="input"]');

    input.setValue("annual");
    input.trigger("input");

    return wrapper;
}

// A page form asks for itself alone under the form scope prop, so the region rides the payload,
// which is how the server knows to build that region's form.
it("names the region the form sits in on its re-evaluation", async () => {
    reevaluate("billing");

    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalled());

    expect(hoisted.post.mock.calls[0]![2]).toMatchObject({ only: [FORM_SCOPE_PROP] });
    expect((hoisted.post.mock.calls[0]![1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).toMatchObject({
        [FORM_MEMBER]: "/checkout",
        [REACTIVE_REGION]: "billing",
    });
});

it("names no region for a form that is in none", async () => {
    // The positive control: without it, "the scope is the region" passes on a form that scopes to
    // whatever it was last handed, and the scoping every shipped page relies on could regress
    // silently.
    reevaluate(undefined);

    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalled());

    // preserveUrl is load-bearing: the endpoint is POST-only, and a visit that made it the
    // browser's location would leave later requests carrying it as Referer, so a failed submit
    // would GET-follow a POST-only route and render a 405 where the messages belong.
    expect(hoisted.post.mock.calls[0]![2]).toMatchObject({ only: [FORM_SCOPE_PROP], preserveUrl: true });
    expect((hoisted.post.mock.calls[0]![1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).not.toHaveProperty(REACTIVE_REGION);
});

// The re-evaluation rebuilds the whole scope, so every table in it re-renders from this request;
// without the page's query, a sorted table beside a reactive form would come back at its default
// order while the address bar said otherwise.
it("carries the page's query string onto the re-evaluation, so a table beside the form keeps its state", async () => {
    window.history.replaceState({}, "", "/checkout?sort=-budget&page=2");

    reevaluate(undefined);

    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalled());

    expect(hoisted.post.mock.calls[0]![0]).toBe("/checkout/_oriel/reactive?sort=-budget&page=2");

    window.history.replaceState({}, "", "/");
});

it("posts to the bare endpoint when the page has no query", async () => {
    window.history.replaceState({}, "", "/checkout");

    reevaluate(undefined);

    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalled());

    expect(hoisted.post.mock.calls[0]![0]).toBe("/checkout/_oriel/reactive");

    window.history.replaceState({}, "", "/");
});

// Renderer R1-03: a field that writes into its form after the form has gone with its page (an
// upload settling, any late answer) asks the server for nothing.
it("sends no re-evaluation for a form that has unmounted", async () => {
    const { orielFormKey } = await import("@/composables/orielForm");
    const wrapper = mount(OrielNodeRenderer, { props: { node: REACTIVE_FORM } });
    const field = wrapper.findAllComponents({ name: "OrielTextInput" })[0]!;
    const form = (field.vm.$ as unknown as { provides: Record<symbol, { setValue: (name: string, value: unknown) => void }> }).provides[orielFormKey as symbol]!;

    form.setValue("plan", "monthly");
    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

    wrapper.unmount();
    form.setValue("plan", "annual");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(hoisted.post).toHaveBeenCalledTimes(1);
});
