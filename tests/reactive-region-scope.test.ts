import { mount } from "@vue/test-utils";
import { beforeEach, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    post: vi.fn(),
}));

// A reactive re-evaluation is a router.post, so the request IS the thing under
// test here (standing rule 9): the server re-renders the same schema either way,
// and only the `only:` scope decides whether the client ever receives the half
// it asked about.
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
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * ADR-0070 D5 found this, and it is PRE-EXISTING rather than caused by
 * deferral: a re-evaluation was scoped to `only: ["envelope"]` unconditionally,
 * and a form inside an ADR-0039 region is not in the envelope — its nodes travel
 * in the sibling `regions.<name>` prop. The server therefore re-evaluated the
 * schema correctly and answered with a payload the client had not asked for, so
 * a conditional field inside a region never appeared. An EAGER region had the
 * identical hole; nothing about it needed a deferred one.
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

it("scopes a reactive re-evaluation to the region the form sits in", async () => {
    reevaluate("billing");

    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalled());

    expect(hoisted.post.mock.calls[0]![2]).toMatchObject({ only: ["regions.billing"] });
});

it("still scopes to the envelope for a form that is in no region", async () => {
    // The positive control the assertion above needs. Without it, "the scope is
    // the region" passes just as happily on a form that scopes to whatever it
    // was last handed, and the ADR-0021 D5 behaviour every shipped page relies
    // on would be free to regress silently.
    reevaluate(undefined);

    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalled());

    // preserveUrl is load-bearing, not cosmetic: the endpoint is POST-only, and a
    // visit that made it the browser's location left every later request carrying
    // it as Referer, so a FAILED submit GET-followed a POST-only route and rendered
    // a 405 where the messages belonged (ADR-0048 amendment 2026-09-03).
    expect(hoisted.post.mock.calls[0]![2]).toMatchObject({ only: ["envelope"], preserveUrl: true });
});

// ADR-0099's adversarial review, finding 6, PRE-EXISTING since ADR-0048: the
// re-evaluation rebuilds the whole scope, so every table in it re-renders from
// this request, and the endpoint carried none of the page's query. A sorted table
// beside a reactive form came back at its default order while the address bar
// still said otherwise.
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
