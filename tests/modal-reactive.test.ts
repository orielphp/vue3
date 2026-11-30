import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    post: vi.fn(),
    forms: [] as unknown[],
}));

// A modal's re-evaluation is a router.post, so the request is under test: which endpoint, which
// payload, which prop it asks the page for. The answer comes back through the post's
// onBeforeUpdate, which the tests invoke with a page as Inertia would.
vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        router: { post: hoisted.post, reload: vi.fn(), visit: vi.fn() },
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => ({ props: {} }),
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "{}", headers: {} }) }) },
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielForm from "@/components/OrielForm.vue";
import OrielModal from "@/components/OrielModal.vue";
import { ACTION_SCOPE_PROP, FORM_SCOPE_PROP, REACTIVE_ACTION, REACTIVE_FORM, REACTIVE_KEY, REACTIVE_REGION } from "@/protocol";
import { defineComponent, h } from "vue";
import { orielRegionNameKey } from "@/composables/orielPage";
import { useOrielModals } from "@/composables/orielModals";
import type { StubForm } from "./oriel-form-stub";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

/**
 * A row action's modal as the table hands it to the host: its url filled with the row's key, and
 * the page's endpoint on it because its schema reads state.
 */
function refundNode(modal: Record<string, unknown> = {}): OrielNode {
    return {
        type: "action",
        key: "refund",
        props: { label: "Refund", action: "/orders/o2/refund", reactive: "/orders/_oriel/reactive", ...modal },
        children: [{ type: "text-input", props: { name: "reason", label: "Reason", live: true } }],
    };
}

/** What the page answers: the table's TEMPLATE action, `{key}` and all. */
function answer(key = "refund"): OrielNode {
    return {
        type: "action",
        key,
        props: { label: "Refund", action: "/orders/{key}/refund", reactive: "/orders/_oriel/reactive", reactiveWrites: ["note"] },
        children: [
            { type: "text-input", props: { name: "reason", label: "Reason", live: true, default: "other" } },
            { type: "text-input", props: { name: "note", label: "Note", default: "Written by the hook" } },
        ],
    };
}

const mounted: Array<ReturnType<typeof mount>> = [];

beforeEach(() => {
    hoisted.post.mockReset();
    hoisted.forms.length = 0;
});

afterEach(() => {
    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    document.body.innerHTML = "";
});

// The dialog teleports, so its fields live in document.body rather than under
// the wrapper; the component tree is still reachable through findComponent.
async function open(node: OrielNode, extra: Record<string, unknown> = {}): Promise<ReturnType<typeof mount>> {
    const wrapper = mount(OrielModal, { props: { node, chrome, ...extra }, attachTo: document.body });
    mounted.push(wrapper);
    await flushPromises();

    return wrapper;
}

function inputs(): HTMLInputElement[] {
    return [...document.body.querySelectorAll<HTMLInputElement>('[data-slot="input"]')];
}

async function typeReason(value: string): Promise<void> {
    const input = inputs()[0]!;

    input.value = value;
    input.dispatchEvent(new Event("input"));
    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalled());
}

function respond(node: OrielNode | null, call = 0): void {
    const options = hoisted.post.mock.calls[call]![2] as {
        onBeforeUpdate: (page: { props: Record<string, unknown> }) => void;
        onSuccess?: (page: { props: Record<string, unknown> }) => void;
    };

    // As Inertia does: onBeforeUpdate as the page updates, then onSuccess.
    options.onBeforeUpdate({ props: { [ACTION_SCOPE_PROP]: node } });
    options.onSuccess?.({ props: { [ACTION_SCOPE_PROP]: node } });
}

it("posts the modal's own state to the page's endpoint, naming its action, and asks for the action scope alone", async () => {
    await open(refundNode());
    await typeReason("other");

    const [url, body, options] = hoisted.post.mock.calls[0]!;

    expect(url).toBe("/orders/_oriel/reactive" + window.location.search);
    expect(body).toEqual({ [REACTIVE_KEY]: { state: { reason: "other" }, updated: "reason", [REACTIVE_ACTION]: "refund" } });
    // Never the envelope: that would rebuild every page form with none of its
    // own state, which is exactly what a click-through modal must not do.
    expect(options).toMatchObject({ only: [ACTION_SCOPE_PROP], preserveState: true, preserveUrl: true, preserveErrors: true });
});

it("swaps in the answered fields, applies the written value, and keeps the url it opened with", async () => {
    const wrapper = await open(refundNode());

    await typeReason("other");
    respond(answer());
    await nextTick();
    await flushPromises();

    expect(inputs()).toHaveLength(2);
    expect(inputs()[1]!.value).toBe("Written by the hook");
    // The page answers with the table's template; the modal keeps the row's own
    // url, so the submit still goes to the row the reader opened.
    expect(wrapper.findComponent(OrielForm).props("action")).toBe("/orders/o2/refund");
});

it("ignores an answer for another action, and an answer of nothing", async () => {
    await open(refundNode());

    await typeReason("other");
    respond(answer("estimate"));
    respond(null);
    await nextTick();

    expect(inputs()).toHaveLength(1);
});

it("submits the modal's fields and nothing its re-evaluation carried", async () => {
    await open(refundNode());

    await typeReason("other");
    respond(answer());
    await nextTick();

    document.body.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await nextTick();

    const form = hoisted.forms[0] as StubForm & { transformer?: (data: Record<string, unknown>) => Record<string, unknown> };
    const sent = form.transformer ? form.transformer(form.data()) : form.data();

    expect(form.submitted).toHaveLength(1);
    expect(form.url).toBe("/orders/o2/refund");
    expect(sent).not.toHaveProperty(REACTIVE_KEY);
    expect(sent).not.toHaveProperty(REACTIVE_ACTION);
    expect(sent).toMatchObject({ reason: "other" });
});

// A round trip the submit abandoned on the client still runs on the server, and Laravel's session,
// saved whole at the end of that request, would overwrite what the submit flashed for its
// redirect.
it("waits for its own round trip in flight before it submits, rather than abandoning it", async () => {
    hoisted.post.mockImplementation((_url: string, _body: unknown, options: { onStart?: () => void }) => options.onStart?.());

    await open(refundNode());
    await typeReason("other");

    document.body.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();

    const form = hoisted.forms[0] as StubForm;

    expect(form.submitted).toHaveLength(0);

    (hoisted.post.mock.calls[0]![2] as { onFinish: () => void }).onFinish();
    await flushPromises();

    expect(form.submitted).toHaveLength(1);
});

it("re-evaluates once as it opens holding prefilled values, and not otherwise", async () => {
    await open(refundNode({ modal: { prefill: { reason: "other" } } }));

    expect(hoisted.post).toHaveBeenCalledOnce();
    expect(hoisted.post.mock.calls[0]![1]).toEqual({ [REACTIVE_KEY]: { state: { reason: "other" }, updated: null, [REACTIVE_ACTION]: "refund" } });

    hoisted.post.mockReset();
    await open(refundNode());

    expect(hoisted.post).not.toHaveBeenCalled();
});

it("leaves an unwired modal's form without an endpoint", async () => {
    const node = refundNode();
    delete node.props!.reactive;
    node.children = [{ type: "text-input", props: { name: "reason", label: "Reason" } }];

    const wrapper = await open(node);

    expect(wrapper.findComponent(OrielForm).props("reactive")).toBeUndefined();
    expect(wrapper.findComponent(OrielForm).props("reactiveAction")).toBeUndefined();
});

it("keeps a page form's re-evaluation on its own form scope, naming its form and no action", async () => {
    // The positive control for the scope assertions above: the page form's own round trip names
    // the form rather than an action, and asks for that form alone.
    const wrapper = mount(OrielNodeRenderer, {
        props: {
            node: {
                type: "form",
                props: { action: "/accounts", reactive: "/accounts/_oriel/reactive" },
                children: [{ type: "text-input", props: { name: "plan", label: "Plan", live: true } }],
            },
        },
    });

    const input = wrapper.find('[data-slot="input"]');
    await input.setValue("annual");
    await input.trigger("input");
    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalled());

    const [, body, options] = hoisted.post.mock.calls[0]!;

    expect(options).toMatchObject({ only: [FORM_SCOPE_PROP] });
    expect((body as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).not.toHaveProperty(REACTIVE_ACTION);
    expect((body as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).toMatchObject({ [REACTIVE_FORM]: "/accounts" });
});

it("names the region its action was opened from", async () => {
    await open(refundNode(), { region: "orders" });
    await typeReason("other");

    expect((hoisted.post.mock.calls[0]![1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).toMatchObject({ [REACTIVE_REGION]: "orders", [REACTIVE_ACTION]: "refund" });
});

it("names no region for an action in the page's own content", async () => {
    await open(refundNode());
    await typeReason("other");

    expect((hoisted.post.mock.calls[0]![1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).not.toHaveProperty(REACTIVE_REGION);
});

it("stamps a modal with the region of the component that opened it", () => {
    const opener = defineComponent({
        setup() {
            const { open: openModal, stack } = useOrielModals();
            openModal(refundNode());

            return () => h("span", String(stack.value.at(-1)?.region));
        },
    });

    const inRegion = mount(opener, { global: { provide: { [orielRegionNameKey as symbol]: "orders" } } });
    const inContent = mount(opener);

    expect(inRegion.text()).toBe("orders");
    expect(inContent.text()).toBe("undefined");

    useOrielModals().closeAll();
});

it("drops the fields a previous entry revealed when the form resets for the next one", async () => {
    await open(refundNode({ modal: { keepOpen: true } }));

    await typeReason("other");
    respond(answer());
    await nextTick();
    await flushPromises();

    expect(inputs()).toHaveLength(2);

    document.body.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await nextTick();
    await flushPromises();

    expect(inputs()).toHaveLength(1);
});

it("overwrites a field it already draws with a value the hook wrote", async () => {
    await open(refundNode());

    await typeReason("other");

    const written = answer();
    written.children![0]!.props!.default = "server";
    written.props!.reactiveWrites = ["reason"];
    respond(written);
    await nextTick();
    await flushPromises();

    expect((hoisted.forms[0] as StubForm).reason).toBe("server");
});

it("sends no debounced re-evaluation once the modal has closed, or once its submit has started", async () => {
    vi.useFakeTimers();

    try {
        const debounced = refundNode({ modal: { keepOpen: true } });
        debounced.children = [{ type: "text-input", props: { name: "reason", label: "Reason", live: true, liveDebounce: 500 } }];

        const closed = mount(OrielModal, { props: { node: debounced, chrome }, attachTo: document.body });
        await vi.runOnlyPendingTimersAsync();
        const first = inputs()[0]!;
        first.value = "other";
        first.dispatchEvent(new Event("input"));
        await nextTick();
        closed.unmount();
        vi.advanceTimersByTime(600);

        expect(hoisted.post).not.toHaveBeenCalled();

        document.body.innerHTML = "";
        hoisted.forms.length = 0;
        const submitting = mount(OrielModal, { props: { node: debounced, chrome }, attachTo: document.body });
        mounted.push(submitting);
        await vi.runOnlyPendingTimersAsync();
        const second = inputs()[0]!;
        second.value = "other";
        second.dispatchEvent(new Event("input"));
        await nextTick();

        const form = hoisted.forms[0] as StubForm;
        form.submit = (options?: unknown) => {
            form.submitted.push(options ?? null);
        };
        document.body.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
        await nextTick();
        vi.advanceTimersByTime(600);

        expect(form.submitted).toHaveLength(1);
        expect(hoisted.post).not.toHaveBeenCalled();
    } finally {
        vi.useRealTimers();
    }
});

it("reads a seconds debounce in seconds, so '2s' waits two seconds rather than two milliseconds", async () => {
    vi.useFakeTimers();

    try {
        const debounced = refundNode();
        debounced.children = [{ type: "text-input", props: { name: "reason", label: "Reason", live: true, liveDebounce: "2s" } }];

        mounted.push(mount(OrielModal, { props: { node: debounced, chrome }, attachTo: document.body }));
        await vi.runOnlyPendingTimersAsync();
        const input = inputs()[0]!;
        input.value = "other";
        input.dispatchEvent(new Event("input"));
        await nextTick();

        vi.advanceTimersByTime(1000);
        expect(hoisted.post).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1100);
        expect(hoisted.post).toHaveBeenCalledTimes(1);
    } finally {
        vi.useRealTimers();
    }
});

/** OrielExportTest "disables a column's label when its box is cleared, from the page's round trip", the renderer half. */
it("draws a column's label disabled once the answer to clearing its box arrives", async () => {
    const exportNode = (enabled: boolean): OrielNode => ({
        type: "action",
        key: "export",
        props: { label: "Export", action: "/projects/export", reactive: "/projects/_oriel/reactive" },
        children: [
            { type: "checkbox", props: { name: "columnMap.status.isEnabled", label: "Status enabled", default: true, live: true } },
            { type: "text-input", props: { name: "columnMap.status.label", label: "Status label", placeholder: "Status", disabled: !enabled } },
        ],
    });

    await open(exportNode(true));
    const label = () => document.body.querySelector<HTMLInputElement>('input[placeholder="Status"]')!;
    expect(label().disabled).toBe(false);

    document.body.querySelector<HTMLElement>('[role="checkbox"]')!.click();
    await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
    expect((hoisted.post.mock.calls[0]![1] as Record<string, { updated: string }>)[REACTIVE_KEY]!.updated).toBe("columnMap.status.isEnabled");

    respond(exportNode(false));
    await nextTick();
    await flushPromises();

    expect(label().disabled).toBe(true);
});
