import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";

// Inertia's REAL useForm: a field that arrives with the page's answer is registered through
// form.defaults(), which a stub form cannot model, so the later round trip's body is only
// observable on the real one. The visits are answered by spies on core's router.
vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();

    return {
        ...actual,
        usePage: () => ({ props: {} }),
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "{}", headers: {} }) }) },
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer, useOrielModals } from "@/index";
import OrielModal from "@/components/OrielModal.vue";
import { substituteRowActionKey } from "@/lib/rowActions";
import { ACTION_SCOPE_PROP, REACTIVE_ACTION, REACTIVE_KEY, REACTIVE_RECORD } from "@/protocol";

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

/** A row's modal whose fields read its record, as the table hands it over once its key is in. */
function renameNode(): OrielNode {
    return {
        type: "action",
        key: "rename",
        props: { label: "Rename", action: "/projects/7/rename", reactive: "/projects/_oriel/reactive", record: "7" },
    };
}

/** What the page answers: the fields drawn against row 7's record. */
function answer(): OrielNode {
    return {
        type: "action",
        key: "rename",
        props: { label: "Rename", action: "/projects/{key}/rename", reactive: "/projects/_oriel/reactive" },
        children: [{ type: "text-input", props: { name: "name", label: "Name", default: "Apollo", live: true } }],
    };
}

const mounted: Array<ReturnType<typeof mount>> = [];

const spies = {} as { post: MockInstance<typeof router.post>; visit: MockInstance<typeof router.visit> };

beforeEach(() => {
    spies.post = vi.spyOn(router, "post").mockImplementation(() => {});
    spies.visit = vi.spyOn(router, "visit").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();

    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    useOrielModals().stack.value.splice(0);
});

async function open(node: OrielNode): Promise<ReturnType<typeof mount>> {
    const wrapper = mount(OrielModal, { props: { node, chrome }, attachTo: document.body });
    mounted.push(wrapper);
    await flushPromises();

    return wrapper;
}

function inputs(): HTMLInputElement[] {
    return [...document.body.querySelectorAll<HTMLInputElement>('[data-slot="input"]')];
}

function respond(node: OrielNode | null, call = 0): void {
    const options = spies.post.mock.calls[call]![2] as {
        onBeforeUpdate: (page: { props: Record<string, unknown> }) => void;
        onSuccess?: (page: { props: Record<string, unknown> }) => void;
    };

    // As Inertia does: onBeforeUpdate as the page updates, then onSuccess.
    options.onBeforeUpdate({ props: { [ACTION_SCOPE_PROP]: node } });
    options.onSuccess?.({ props: { [ACTION_SCOPE_PROP]: node } });
}

it("opens on its loading state and asks for its fields, naming its row", async () => {
    await open(renameNode());

    expect(document.body.textContent).toContain("Loading");
    expect(inputs()).toHaveLength(0);
    expect(spies.post).toHaveBeenCalledTimes(1);

    const [url, body, options] = spies.post.mock.calls[0]!;

    expect(url).toBe("/projects/_oriel/reactive" + window.location.search);
    expect(body).toEqual({ [REACTIVE_KEY]: { state: {}, updated: null, [REACTIVE_ACTION]: "rename", [REACTIVE_RECORD]: "7" } });
    expect(options).toMatchObject({ only: [ACTION_SCOPE_PROP] });
});

it("draws the fields the page answers, focuses the first, and names the row on every later round trip", async () => {
    await open(renameNode());

    respond(answer());
    await nextTick();
    await flushPromises();

    expect(document.body.textContent).not.toContain("Loading");
    expect(inputs()).toHaveLength(1);
    expect(inputs()[0]!.value).toBe("Apollo");
    await vi.waitFor(() => expect(document.activeElement).toBe(inputs()[0]));

    inputs()[0]!.value = "Apollo 11";
    inputs()[0]!.dispatchEvent(new Event("input"));
    await vi.waitFor(() => expect(spies.post).toHaveBeenCalledTimes(2));

    expect(spies.post.mock.calls[1]![1]).toEqual({ [REACTIVE_KEY]: { state: { name: "Apollo 11" }, updated: "name", [REACTIVE_ACTION]: "rename", [REACTIVE_RECORD]: "7" } });
});

// The page answers with no scope for the action when it no longer offers it for this row (the row
// went, or its action is hidden or refused since the page drew). That is an answer, not a failure
// (a failed round trip never reaches onBeforeUpdate), so a retry could only be answered the same
// way: v5's mountAction unmounts an action it cannot resolve rather than offering one.
it("closes when the page answers nothing for its action, rather than offering a retry that cannot succeed", async () => {
    vi.useFakeTimers();

    try {
        const wrapper = await open(renameNode());

        respond(null);
        await vi.advanceTimersByTimeAsync(300);

        expect(document.body.textContent).not.toContain("Could not load.");
        expect(wrapper.emitted("close")).toHaveLength(1);
        expect(wrapper.emitted("closeAll")).toBeUndefined();
    } finally {
        vi.useRealTimers();
    }
});

it("closes likewise on an answer that names another action, and leaves a modal already showing its fields as it was", async () => {
    vi.useFakeTimers();

    try {
        const waiting = await open(renameNode());

        respond({ ...answer(), key: "other" });
        await vi.advanceTimersByTimeAsync(300);

        expect(waiting.emitted("close")).toHaveLength(1);
        waiting.unmount();
    } finally {
        vi.useRealTimers();
    }

    // The positive control: a modal that already has its fields keeps them on a later empty answer.
    spies.post.mockClear();
    const drawn = await open(renameNode());

    respond(answer());
    await flushPromises();
    inputs()[0]!.value = "Apollo 11";
    inputs()[0]!.dispatchEvent(new Event("input"));
    await vi.waitFor(() => expect(spies.post).toHaveBeenCalledTimes(2));
    respond(null, 1);
    await flushPromises();

    expect(inputs()).toHaveLength(1);
    expect(drawn.emitted("close")).toBeUndefined();
});

it("substitutes the row's raw key into the record, where a url takes it encoded", () => {
    const node = substituteRowActionKey({ type: "action", props: { action: "/p/{key}", record: "{key}" } }, "a/b");

    expect(node.props.record).toBe("a/b");
    expect(node.props.action).toBe("/p/a%2Fb");
});

it("opens a modal for an action with no fields yet, rather than visiting", async () => {
    const wrapper = mount(OrielNodeRenderer, { props: { node: renameNode() } });
    mounted.push(wrapper);

    await wrapper.get("button").trigger("click");

    expect(useOrielModals().stack.value).toHaveLength(1);
    expect(spies.post).not.toHaveBeenCalled();
    expect(spies.visit).not.toHaveBeenCalled();
});

it("draws the content and footer actions the page answers with the fields", async () => {
    await open(renameNode());

    respond({
        ...answer(),
        slots: {
            "modal-content": [{ type: "text", props: { content: "Renaming Apollo" } }],
            "modal-footer-actions": [{ type: "action", props: { label: "Peek at Apollo", url: "/peek" } }],
        },
    });
    await nextTick();
    await flushPromises();

    expect(document.body.querySelector('[data-slot="modal-content"]')?.textContent).toContain("Renaming Apollo");
    expect([...document.body.querySelectorAll("a, button")].some((element) => element.textContent?.trim() === "Peek at Apollo")).toBe(true);
});

// The answer's footer actions must not keep the row placeholder, or a nested action in a
// row's modal posts to a literal {key}.
it("names the row in the footer actions the page answers with, as it does in the modal's own", async () => {
    await open(renameNode());

    respond({ ...answer(), slots: { "modal-footer-actions": [{ type: "action", key: "audit", props: { label: "Audit", action: "/projects/{key}/audit" } }] } });
    await nextTick();
    await flushPromises();

    spies.visit.mockClear();
    [...document.body.querySelectorAll("button")].find((element) => element.textContent?.trim() === "Audit")!.click();
    await flushPromises();

    expect(spies.visit.mock.calls[0]?.[0]).toBe("/projects/7/audit");
});

// The answered fields' own slot actions must not keep the placeholder either.
it("names the row in an action inside an answered field's slot", async () => {
    await open(renameNode());

    respond({
        ...answer(),
        children: [{ type: "text-input", props: { name: "name", label: "Name" }, slots: { "after-label": [{ type: "action", props: { label: "Peek", action: "/projects/{key}/peek" } }] } }],
    });
    await nextTick();
    await flushPromises();

    spies.visit.mockClear();
    [...document.body.querySelectorAll("button")].find((element) => element.textContent?.trim() === "Peek")!.click();
    await flushPromises();

    expect(spies.visit.mock.calls[0]?.[0]).toBe("/projects/7/peek");
});

it("offers no submit while its fields are loading, so an empty body never reaches the row's action", async () => {
    await open(renameNode());

    expect([...document.body.querySelectorAll('button[type="submit"]')]).toHaveLength(0);

    respond(answer());
    await nextTick();
    await flushPromises();

    // The positive control: once the fields are in, the submit is.
    expect([...document.body.querySelectorAll('button[type="submit"]')]).toHaveLength(1);
});
