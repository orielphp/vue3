import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// A nested action whose page judges its parent first posts a mount pass on click and opens
// only on its answer. The harness is nested-parent-data.test.ts's: Inertia's real useForm,
// visits answered by spies on core's router.
const shared = vi.hoisted(() => ({ page: undefined as unknown as { props: { oriel: { effects: Array<Record<string, unknown>> } } } }));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();
    const { reactive } = await import("vue");

    shared.page = reactive({ props: { oriel: { effects: [] } } });

    return { ...actual, usePage: () => shared.page };
});

// The prefill fetch is a non-visit call; held pending so no request leaves the test.
const nonVisit = vi.hoisted(() => ({ getJson: vi.fn(() => new Promise(() => {})) }));

vi.mock("@/lib/nonVisit", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/nonVisit")>()), getJson: nonVisit.getJson }));

import type { OrielNode } from "@/index";
import { OrielModalHost, useOrielModals } from "@/index";
import { resetEffectBookkeeping } from "@/lib/effects";
import { REACTIVE_KEY } from "@/protocol";
import { consoleSpies } from "./console-guard";


type Spy = MockInstance<(url: unknown, data?: unknown, options?: Record<string, unknown>) => void>;

interface VisitOptions {
    only?: string[];
    onStart: () => void;
    onBeforeUpdate: (page: { props: Record<string, unknown> }) => void;
    onFinish: () => void;
}

const spies = {} as { post: Spy; visit: Spy };
const mounted: Array<ReturnType<typeof mount>> = [];

beforeEach(() => {
    resetEffectBookkeeping();
    spies.post = vi.spyOn(router, "post").mockImplementation(() => {}) as unknown as Spy;
    spies.visit = vi.spyOn(router, "visit").mockImplementation(() => {}) as unknown as Spy;
});

afterEach(() => {
    vi.restoreAllMocks();

    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    useOrielModals().stack.value.splice(0);
    shared.page.props.oriel.effects = [];
});

function textInput(name: string, extra: Record<string, unknown> = {}): OrielNode {
    return { type: "text-input", props: { name, label: name, ...extra } };
}

function invoice(footer: OrielNode[]): OrielNode {
    return {
        type: "action",
        key: "invoice",
        props: { label: "Create invoice", action: "/invoices" },
        children: [textInput("title", { default: "March" }), textInput("reference")],
        slots: { "modal-footer-actions": footer },
    };
}

function assign(children: OrielNode[] = [textInput("owner", { default: "nobody" }), { type: "toggle", props: { name: "urgent", label: "urgent" } }]): OrielNode {
    return {
        type: "action",
        key: "assign-owner",
        props: { label: "Assign owner", action: "/invoices/assign", reactive: "/invoices/_oriel/reactive", readsParent: true, opensAfterMount: true },
        children,
    };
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

function input(name: string): HTMLInputElement {
    const label = [...document.body.querySelectorAll("label")].filter((element) => element.textContent?.trim() === name).at(-1);

    return (label === undefined ? null : document.getElementById(label.htmlFor)) as HTMLInputElement;
}

async function type(name: string, value: string): Promise<void> {
    const element = input(name);
    element.value = value;
    element.dispatchEvent(new Event("input"));
    await settle();
}

/** Clicks the nested action and returns its mount pass, the one post it sends. */
async function clickAssign(): Promise<{ url: string; body: Record<string, Record<string, unknown>>; options: VisitOptions }> {
    spies.post.mockClear();
    button("Assign owner").click();
    await settle();

    expect(spies.post).toHaveBeenCalledTimes(1);

    const [url, body, options] = spies.post.mock.calls[0]! as unknown as [string, Record<string, Record<string, unknown>>, VisitOptions];

    return { url, body, options };
}

async function answer(options: VisitOptions, scope: unknown): Promise<void> {
    options.onStart();
    await settle();
    options.onBeforeUpdate({ props: { actionScope: scope } });
    options.onFinish();
    await settle();
}

describe("the mount pass", () => {
    it("posts the modal form's first state with the chain on click, and opens nothing yet", async () => {
        await host(invoice([assign()]));
        await type("title", "April");

        const { url, body, options } = await clickAssign();

        expect(url).toBe("/invoices/_oriel/reactive");
        expect(options.only).toEqual(["actionScope"]);
        expect(body[REACTIVE_KEY]).toEqual({
            state: { owner: "nobody", urgent: false },
            updated: null,
            action: "assign-owner",
            parents: [{ key: "invoice", state: { title: "April", reference: "" } }],
            opening: ["owner", "urgent"],
            mounting: true,
        });
        expect(useOrielModals().stack.value).toHaveLength(1);
    });

    it("names its chain as the request in flight, so a fill effect on the answer finds the parent", async () => {
        const { fillOpenModal, noteDispatch } = await import("@/composables/orielParents");

        await host(invoice([assign()]));
        // A stale chain from an earlier request, which the mount pass must replace.
        noteDispatch([]);
        await clickAssign();

        expect(fillOpenModal("invoice", { title: "April" })).toBe(true);
    });

    it("nests a dotted field's seed as the form's own body nests it", async () => {
        await host(invoice([assign([textInput("team.name", { default: "Ops" }), textInput("note")])]));

        const { body } = await clickAssign();

        expect(body[REACTIVE_KEY]!.state).toEqual({ team: { name: "Ops" }, note: "" });
        expect(body[REACTIVE_KEY]!.opening).toEqual(["team.name", "note"]);
    });

    it("keeps the trigger busy until the answer lands", async () => {
        await host(invoice([assign()]));

        const { options } = await clickAssign();

        options.onStart();
        await settle();

        expect(button("Assign owner").disabled).toBe(true);

        options.onBeforeUpdate({ props: { actionScope: null } });
        options.onFinish();
        await settle();

        expect(button("Assign owner").disabled).toBe(false);
    });

    it("opens the modal drawn from the answer, whose form sends no open pass of its own", async () => {
        await host(invoice([assign()]));

        const { options } = await clickAssign();

        await answer(options, { ...assign(), props: { ...assign().props, reactiveWrites: ["owner"] }, children: [textInput("owner", { default: "Owner of April" }), { type: "toggle", props: { name: "urgent", label: "urgent" } }] });

        expect(useOrielModals().stack.value).toHaveLength(2);
        // The props stay those the page drew it with; the answer supplies the fields.
        expect(useOrielModals().stack.value[1]!.node.props).not.toHaveProperty("reactiveWrites");
        expect(useOrielModals().stack.value[1]!.mounted?.props?.reactiveWrites).toEqual(["owner"]);
        expect(input("owner").value).toBe("Owner of April");
        expect(spies.post).toHaveBeenCalledTimes(1);
    });

    it("declines to open on errors, painting each on its parent's own field", async () => {
        await host(invoice([assign()]));

        const { options } = await clickAssign();

        await answer(options, {
            type: "action",
            key: "assign-owner",
            props: { mountErrors: { "_oriel_parents.0.title": "The title field is required.", _oriel_parents: "The form behind this one needs attention." } },
        });

        expect(useOrielModals().stack.value).toHaveLength(1);
        expect(document.body.textContent).toContain("The title field is required.");
        expect(input("title").getAttribute("aria-invalid")).toBe("true");
        expect(consoleSpies.warn).not.toHaveBeenCalled();
    });

    it("warns in development when an error names no parent field, and still declines", async () => {
        await host(invoice([assign()]));

        const { options } = await clickAssign();

        await answer(options, { type: "action", key: "assign-owner", props: { mountErrors: { elsewhere: "Not today." } } });

        expect(useOrielModals().stack.value).toHaveLength(1);
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining("elsewhere"));
        consoleSpies.warn.mockClear();
    });

    it("opens nothing on a null answer or one for another action", async () => {
        await host(invoice([assign()]));

        await answer((await clickAssign()).options, null);
        await answer((await clickAssign()).options, { ...assign(), key: "someone-else" });

        expect(useOrielModals().stack.value).toHaveLength(1);
    });

    it("clears the parent's earlier errors once a mount returns, as v5 resets its error bag", async () => {
        await host(invoice([assign()]));

        await answer((await clickAssign()).options, { type: "action", key: "assign-owner", props: { mountErrors: { "_oriel_parents.0.title": "The title field is required." } } });
        expect(document.body.textContent).toContain("The title field is required.");

        await answer((await clickAssign()).options, assign());

        expect(useOrielModals().stack.value).toHaveLength(2);
        expect(document.body.textContent).not.toContain("The title field is required.");
    });

    // The answer must not open an orphan modal over nothing, whose submit would post the
    // discarded parent's state.
    it("opens nothing once its parent has closed while the mount pass was in flight", async () => {
        await host(invoice([assign()]));

        const { options } = await clickAssign();

        options.onStart();
        useOrielModals().close(useOrielModals().stack.value[0]!.id);
        await settle();
        options.onBeforeUpdate({ props: { actionScope: assign() } });
        options.onFinish();
        await settle();

        expect(useOrielModals().stack.value).toHaveLength(0);
    });

    it("opens nothing once its parent has begun closing, before its exit transition ends", async () => {
        await host(invoice([assign()]));

        const { options } = await clickAssign();

        options.onStart();
        useOrielModals().beginClose(useOrielModals().stack.value[0]!.id);
        await nextTick();
        options.onBeforeUpdate({ props: { actionScope: assign() } });
        options.onFinish();
        await settle();

        expect(useOrielModals().stack.value.map((modal) => modal.node.key)).not.toContain("assign-owner");
    });

    // A row's nested action withheld until its row is named still mounts first.
    it("sends a withheld row action's mount pass naming its row, with nothing seeded", async () => {
        const withheld: OrielNode = { type: "action", key: "audit", props: { label: "Audit", action: "/projects/7/audit", reactive: "/projects/_oriel/reactive", record: "7", opensAfterMount: true } };

        await host(invoice([withheld]));
        spies.post.mockClear();
        button("Audit").click();
        await settle();

        expect(useOrielModals().stack.value).toHaveLength(1);
        expect((spies.post.mock.calls[0]![1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).toMatchObject({ action: "audit", record: "7", opening: [], mounting: true });
    });

    it("leaves a nested modal without the flag opening at once, the positive control", async () => {
        const plain = { ...assign(), props: { ...assign().props, opensAfterMount: undefined } };

        await host(invoice([plain]));
        spies.post.mockClear();
        button("Assign owner").click();
        await settle();

        expect(useOrielModals().stack.value).toHaveLength(2);
        expect((spies.post.mock.calls[0]![1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).not.toHaveProperty("mounting");
    });
});

describe("an action group's item", () => {
    function group(items: OrielNode[]): OrielNode {
        return { type: "action-group", props: { translations: { openMenu: "Open menu" } }, children: items };
    }

    async function select(label: string): Promise<void> {
        const trigger = document.body.querySelector<HTMLButtonElement>('button[aria-label="Open menu"]')!;

        trigger.click();
        await settle();

        [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((item) => item.textContent?.trim() === label)!.click();
        await settle();
    }

    it("sends the mount pass too, and opens on its answer", async () => {
        await host(invoice([group([assign()])]));
        spies.post.mockClear();

        await select("Assign owner");

        expect(spies.post).toHaveBeenCalledTimes(1);
        expect(useOrielModals().stack.value).toHaveLength(1);

        await answer(spies.post.mock.calls[0]![2] as unknown as VisitOptions, assign());

        expect(useOrielModals().stack.value).toHaveLength(2);
    });

    // An item must not hand its own action url to the modal as a prefill fetch unless it declared
    // one; a button fetches only when it declares prefill().
    it("opens a form modal fetching no prefill it did not declare", async () => {
        const item: OrielNode = { type: "action", props: { label: "Rename", action: "/rename" }, children: [textInput("name")] };

        nonVisit.getJson.mockClear();
        await host(invoice([group([item])]));
        await select("Rename");

        expect(useOrielModals().stack.value.at(-1)!.prefillUrl).toBeUndefined();
        expect(nonVisit.getJson).not.toHaveBeenCalled();
    });

    it("still fetches the prefill it declares, the positive control", async () => {
        const item: OrielNode = { type: "action", props: { label: "Rename", action: "/rename", modal: { prefill: true } }, children: [textInput("name")] };

        nonVisit.getJson.mockClear();
        await host(invoice([group([item])]));
        await select("Rename");

        expect(useOrielModals().stack.value.at(-1)!.prefillUrl).toBe("/rename");
        expect(nonVisit.getJson).toHaveBeenCalledWith("/rename");
    });
});
