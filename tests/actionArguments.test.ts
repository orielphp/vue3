import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// An action's arguments arrive sealed by the server and are opaque here. Every POST the
// action makes posts the seal back under `_oriel_arguments`, each parent's entry in the chain
// carries its own on the request path, and a second submit (v5's `makeModalSubmitAction()`)
// submits its modal's form with its seal in place of the modal's. What the client sends is
// the behaviour, so the requests are what these pins read.
const shared = vi.hoisted(() => ({ page: undefined as unknown as { props: { oriel: { effects: Array<Record<string, unknown>> } } } }));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();
    const { reactive } = await import("vue");

    shared.page = reactive({ props: { oriel: { effects: [] } } });

    return { ...actual, usePage: () => shared.page };
});

const nonVisit = vi.hoisted(() => ({ getJson: vi.fn(() => new Promise(() => {})) }));

vi.mock("@/lib/nonVisit", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/nonVisit")>()), getJson: nonVisit.getJson }));

import type { OrielNode } from "@/index";
import { OrielModalHost, OrielNodeRenderer, useOrielModals } from "@/index";
import { fireOrielBulkAction } from "@/composables/orielAction";
import { resetEffectBookkeeping } from "@/lib/effects";
import { REACTIVE_KEY } from "@/protocol";

type Spy = MockInstance<(url: unknown, data?: unknown, options?: Record<string, unknown>) => void>;

const spies = {} as { post: Spy; visit: Spy };
const mounted: Array<ReturnType<typeof mount>> = [];

beforeEach(() => {
    resetEffectBookkeeping();
    spies.post = vi.spyOn(router, "post").mockImplementation(() => {}) as unknown as Spy;
    spies.visit = vi.spyOn(router, "visit").mockImplementation(() => {}) as unknown as Spy;
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();

    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    useOrielModals().stack.value.splice(0);
    shared.page.props.oriel.effects = [];
});

// The modal leaves the stack when its 150 ms exit transition (CLOSE_TRANSITION_MS) has run.
async function afterCloseTransition(): Promise<void> {
    await vi.advanceTimersByTimeAsync(150);
}

async function settle(): Promise<void> {
    await nextTick();
    await flushPromises();
    await nextTick();
}

async function host(...open: OrielNode[]): Promise<void> {
    mounted.push(mount(OrielModalHost, { attachTo: document.body }));

    for (const node of open) {
        useOrielModals().open(node);
    }

    await settle();
}

function button(label: string): HTMLButtonElement {
    return [...document.body.querySelectorAll<HTMLButtonElement>("button")].filter((element) => element.textContent?.trim() === label).at(-1)!;
}

function lastVisit(): { url: string; data: Record<string, unknown> | undefined; method: string } {
    const [url, options] = spies.visit.mock.calls.at(-1)! as [string, { data?: Record<string, unknown>; method: string }];

    return { url, data: options.data, method: options.method };
}

function textInput(name: string): OrielNode {
    return { type: "text-input", props: { name, label: name } };
}

function create(footer: OrielNode[] = [], sealed = "SEAL-CREATE"): OrielNode {
    return {
        type: "action",
        key: "new-task",
        props: { label: "New task", action: "/tasks", arguments: sealed },
        children: [textInput("title")],
        slots: { "modal-footer-actions": footer },
    };
}

const another: OrielNode = {
    type: "action",
    key: "createAnother",
    props: { label: "Create another", color: "gray", variant: "button", submitsModal: true, arguments: "SEAL-ANOTHER", keepsModalOpen: true },
};

describe("an action's own request", () => {
    it("posts its seal with a plain click, and a confirmation's confirmed visit", async () => {
        mounted.push(mount(OrielNodeRenderer, { props: { node: { type: "action", props: { label: "Notify", action: "/notify", arguments: "SEAL-A" } } }, attachTo: document.body }));
        mounted.push(mount(OrielNodeRenderer, { props: { node: { type: "action", props: { label: "Delete", action: "/delete", arguments: "SEAL-B", confirm: true, modal: { heading: "Sure?", submitLabel: "Yes" } } } }, attachTo: document.body }));

        button("Notify").click();
        await settle();
        expect(lastVisit()).toEqual({ url: "/notify", method: "post", data: { _oriel_arguments: "SEAL-A" } });

        button("Delete").click();
        await settle();
        button("Yes").click();
        await settle();
        expect(lastVisit()).toEqual({ url: "/delete", method: "post", data: { _oriel_arguments: "SEAL-B" } });
    });

    it("posts nothing on a GET, and nothing for an action the server sealed nothing for", async () => {
        mounted.push(mount(OrielNodeRenderer, { props: { node: { type: "action", props: { label: "Look", action: "/look", method: "get", arguments: "SEAL-G" } } }, attachTo: document.body }));
        mounted.push(mount(OrielNodeRenderer, { props: { node: { type: "action", props: { label: "Plain", action: "/plain" } } }, attachTo: document.body }));

        button("Look").click();
        await settle();
        expect(lastVisit()).toEqual({ url: "/look", method: "get", data: undefined });

        button("Plain").click();
        await settle();
        expect(lastVisit()).toEqual({ url: "/plain", method: "post", data: undefined });
    });

    it("posts its seal from a group item, and from a bulk action beside the selection", async () => {
        mounted.push(mount(OrielNodeRenderer, { props: { node: { type: "action-group", props: { label: "More" }, children: [{ type: "action", props: { label: "Pin", action: "/pin", arguments: "SEAL-P" } }] } }, attachTo: document.body }));

        button("More").click();
        await settle();
        [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((item) => item.textContent?.trim() === "Pin")!.click();
        await settle();
        expect(lastVisit()).toEqual({ url: "/pin", method: "post", data: { _oriel_arguments: "SEAL-P" } });

        fireOrielBulkAction({ action: "/bulk", arguments: "SEAL-K" }, { records: ["1"], mode: "explicit" } as never, { value: false } as never);
        expect(lastVisit()).toMatchObject({ url: "/bulk", data: { records: ["1"], mode: "explicit", _oriel_arguments: "SEAL-K" } });
    });

    it("posts its seal with its modal's submit", async () => {
        await host(create());

        button("Submit").click();
        await settle();

        const [url, body] = spies.post.mock.calls.at(-1)! as [string, Record<string, unknown>];

        expect(url).toBe("/tasks");
        expect(body).toEqual({ title: "", _oriel_arguments: "SEAL-CREATE" });
    });
});

// The opener's extras must reach the submit as the same object, since a create-option opener
// re-mints its token in it between two submits.
describe("an opener's extras beside the seal", () => {
    it("posts the opener's extras as they stand at each submit, and the seal beside them", async () => {
        const extras: Record<string, unknown> = { _oriel_option_token: "T1" };

        mounted.push(mount(OrielModalHost, { attachTo: document.body }));
        useOrielModals().open(create(), undefined, undefined, extras);
        await settle();

        button("Submit").click();
        await settle();

        const first = spies.post.mock.calls.at(-1)! as [string, Record<string, unknown>, { onStart: () => void; onFinish: () => void; onError: (errors: Record<string, string>) => void }];

        first[2].onStart();
        first[2].onError({ title: "Required." });
        first[2].onFinish();
        await settle();
        extras._oriel_option_token = "T2";
        button("Submit").click();
        await settle();

        expect(spies.post.mock.calls.map((call) => call[1])).toEqual([
            { title: "", _oriel_option_token: "T1", _oriel_arguments: "SEAL-CREATE" },
            { title: "", _oriel_option_token: "T2", _oriel_arguments: "SEAL-CREATE" },
        ]);
    });
});

describe("a parent's seal in the chain", () => {
    const nested: OrielNode = { type: "action", key: "suggest", props: { label: "Suggest", action: "/suggest", arguments: "SEAL-N" } };

    it("rides the nested action's request under each parent's entry", async () => {
        await host(create([nested]));

        button("Suggest").click();
        await settle();

        expect(lastVisit().data).toEqual({ _oriel_parents: [{ key: "new-task", state: { title: "" }, arguments: "SEAL-CREATE" }], _oriel_arguments: "SEAL-N" });
    });

    it("stays off the page's re-evaluation, where the page reads the parent's declaration", async () => {
        const reader: OrielNode = { type: "action", key: "reader", props: { label: "Reader", action: "/reader", reactive: "/p/_oriel/reactive", readsParent: true }, children: [textInput("note")] };

        await host(create([reader]));
        button("Reader").click();
        await settle();

        const passes = spies.post.mock.calls.map((call) => (call[1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).filter((body) => body !== undefined);

        expect(passes.length).toBeGreaterThan(0);
        expect(passes.every((body) => JSON.stringify(body.parents) === JSON.stringify([{ key: "new-task", state: { title: "" } }]))).toBe(true);
    });
});

describe("a second submit", () => {
    function modalCount(): number {
        return useOrielModals().stack.value.length;
    }

    it("submits its modal's form once, with its own seal in place of the modal's, and keeps the modal open", async () => {
        await host(create([another]));

        button("Create another").click();
        await settle();

        expect(spies.post).toHaveBeenCalledTimes(1);

        const [url, body, options] = spies.post.mock.calls.at(-1)! as [string, Record<string, unknown>, { onSuccess: (page: unknown) => void; onFinish: () => void }];

        expect(url).toBe("/tasks");
        expect(body).toEqual({ title: "", _oriel_arguments: "SEAL-ANOTHER" });

        options.onSuccess({ props: {} });
        options.onFinish();
        await settle();

        expect(modalCount()).toBe(1);
    });

    it("leaves the modal's own submit posting the modal's seal after it, and closing", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await host(create([another]));

        button("Create another").click();
        await settle();

        const first = spies.post.mock.calls.at(-1)![2] as { onSuccess: (page: unknown) => void; onFinish: () => void };

        first.onSuccess({ props: {} });
        first.onFinish();
        await settle();

        button("Submit").click();
        await settle();

        const [, body, options] = spies.post.mock.calls.at(-1)! as [string, Record<string, unknown>, { onSuccess: (page: unknown) => void; onFinish: () => void }];

        expect(body).toEqual({ title: "", _oriel_arguments: "SEAL-CREATE" });

        options.onSuccess({ props: {} });
        options.onFinish();
        await settle();
        await afterCloseTransition();

        expect(modalCount()).toBe(0);
    });

    it("leaves the modal's own submit on its way closing, whatever is pressed meanwhile", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await host(create([another]));

        button("Submit").click();
        await settle();

        const options = spies.post.mock.calls.at(-1)![2] as { onStart: () => void; onSuccess: (page: unknown) => void; onFinish: () => void };

        options.onStart();
        await settle();
        button("Create another").click();
        await settle();
        options.onSuccess({ props: {} });
        options.onFinish();
        await settle();
        await afterCloseTransition();

        expect(spies.post).toHaveBeenCalledTimes(1);
        expect(modalCount()).toBe(0);
    });

    // A plain submit queued behind the modal's round trip keeps its own seal and closes, whatever
    // is pressed while it waits.
    it("leaves a plain submit queued behind a round trip its own, whatever is pressed while it waits", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        type Options = { onStart?: () => void; onFinish?: () => void; onSuccess?: (page: unknown) => void };

        spies.post.mockImplementation(((url: unknown, _data: unknown, options?: Options) => {
            if (url === "/tasks") {
                options?.onStart?.();
            }
        }) as never);
        await host({ ...create([another]), props: { ...create([another]).props, reactive: "/p/_oriel/reactive", readsParent: true } });

        const trip = spies.post.mock.calls.find((call) => String(call[0]).startsWith("/p/_oriel/reactive"))![2] as Options;
        const submits = () => spies.post.mock.calls.filter((call) => call[0] === "/tasks");

        trip.onStart?.();
        await settle();
        button("Submit").click();
        await settle();

        expect(button("Create another").disabled).toBe(true);

        button("Create another").click();
        await settle();
        trip.onFinish?.();
        await settle();

        expect(submits()).toHaveLength(1);
        expect(submits()[0]![1]).toEqual({ title: "", _oriel_arguments: "SEAL-CREATE" });

        const options = submits()[0]![2] as Options;

        options.onSuccess?.({ props: {} });
        options.onFinish?.();
        await settle();
        await afterCloseTransition();

        expect(modalCount()).toBe(0);
    });

    it("submits again from the second submit once its first submit is answered, create another twice", async () => {
        await host(create([another]));

        for (const round of [1, 2]) {
            button("Create another").click();
            await settle();

            expect(spies.post).toHaveBeenCalledTimes(round);

            const options = spies.post.mock.calls.at(-1)![2] as { onStart: () => void; onSuccess: (page: unknown) => void; onFinish: () => void };

            options.onStart();
            options.onSuccess({ props: {} });
            options.onFinish();
            await settle();
        }

        expect(spies.post.mock.calls.map((call) => (call[1] as Record<string, unknown>)._oriel_arguments)).toEqual(["SEAL-ANOTHER", "SEAL-ANOTHER"]);
        expect(modalCount()).toBe(1);
    });

    // A submit queued behind the modal's round trip sends nothing once the reader closes the
    // modal, as a submit waiting on a validate is dropped.
    it("sends nothing for a submit queued behind a round trip once the reader closes the modal", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        await host({ ...create([another]), props: { ...create([another]).props, reactive: "/p/_oriel/reactive", readsParent: true } });

        const trip = spies.post.mock.calls.find((call) => String(call[0]).startsWith("/p/_oriel/reactive"))![2] as { onStart?: () => void; onFinish?: () => void };
        const submits = () => spies.post.mock.calls.filter((call) => call[0] === "/tasks");

        trip.onStart?.();
        await settle();
        button("Submit").click();
        await settle();
        [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((element) => element.getAttribute("aria-label")?.toLowerCase().includes("close"))!.click();
        await settle();
        await afterCloseTransition();
        await settle();

        expect(modalCount()).toBe(0);

        trip.onFinish?.();
        await settle();

        expect(submits()).toHaveLength(0);
    });

    it("drops a second submit's seal with its body even when its visit never starts", async () => {
        await host(create([another]));

        // The spy answers nothing, as a visit an onBefore listener prevented: no onStart, no
        // onFinish.
        button("Create another").click();
        await settle();
        button("Submit").click();
        await settle();

        expect(spies.post.mock.calls.map((call) => (call[1] as Record<string, unknown>)._oriel_arguments)).toEqual(["SEAL-ANOTHER", "SEAL-CREATE"]);
    });

    it("sends nothing on a second press while its submit is on the way", async () => {
        await host(create([another]));

        button("Create another").click();
        await settle();

        const options = spies.post.mock.calls.at(-1)![2] as { onStart: () => void };

        options.onStart();
        await settle();

        button("Create another").click();
        button("Submit").click();
        await settle();

        expect(spies.post).toHaveBeenCalledTimes(1);
    });
});

describe("a confirmation opened by its host", () => {
    it("opens its dialog on mount when told, says when it closes, and posts on confirm as a click's would", async () => {
        const closed = vi.fn();
        mounted.push(mount(OrielNodeRenderer, { props: { node: { type: "action", props: { label: "Ping", action: "/ping/7", confirm: true, modal: { heading: "Ping?", submitLabel: "Yes" } } } }, attachTo: document.body }));
        await settle();
        expect(document.body.textContent).not.toContain("Ping?");

        const { default: OrielAction } = await import("@/components/OrielAction.vue");
        mounted.push(mount(OrielAction, { props: { node: { type: "action", props: { label: "Ping", action: "/ping/7", confirm: true, modal: { heading: "Ping?", submitLabel: "Yes" } } }, opened: true, onConfirmationClosed: closed }, attachTo: document.body }));
        await settle();
        expect(document.body.textContent).toContain("Ping?");

        button("Yes").click();
        await settle();
        expect(lastVisit()).toEqual({ url: "/ping/7", method: "post", data: undefined });
        expect(closed).toHaveBeenCalledTimes(1);
    });
});
