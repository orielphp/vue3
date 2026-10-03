import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi, type MockInstance } from "vitest";

// ADR-0113 in the renderer. Inertia's REAL useForm, so a nested modal's submit body is the one it
// would send; the visits are answered by spies on core's router, and the page's shared bag is a
// reactive object the tests push effects into.
const shared = vi.hoisted(() => ({ page: undefined as unknown as { props: { oriel: { effects: Array<Record<string, unknown>> } } } }));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();
    const { reactive } = await import("vue");

    shared.page = reactive({ props: { oriel: { effects: [] } } });

    return { ...actual, usePage: () => shared.page };
});

import type { OrielNode } from "@/index";
import { OrielModalHost, useOrielModals } from "@/index";
import { resetEffectBookkeeping } from "@/lib/effects";
import { REACTIVE_KEY } from "@/protocol";
import { installConsoleGuard } from "./console-guard";

const consoleSpies = installConsoleGuard();

type Spy = MockInstance<(url: unknown, data?: unknown, options?: Record<string, unknown>) => void>;

const spies = {} as { post: Spy; visit: Spy; put: Spy };
const mounted: Array<ReturnType<typeof mount>> = [];

beforeEach(() => {
    resetEffectBookkeeping();
    spies.post = vi.spyOn(router, "post").mockImplementation(() => {}) as unknown as Spy;
    spies.visit = vi.spyOn(router, "visit").mockImplementation(() => {}) as unknown as Spy;
    spies.put = vi.spyOn(router, "put").mockImplementation(() => {}) as unknown as Spy;
});

afterEach(() => {
    vi.restoreAllMocks();

    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    useOrielModals().stack.value.splice(0);
    shared.page.props.oriel.effects = [];
    document.body.innerHTML = "";
});

function textInput(name: string, extra: Record<string, unknown> = {}): OrielNode {
    return { type: "text-input", props: { name, label: name, ...extra } };
}

function invoice(footer: OrielNode[], key: string | null = "invoice"): OrielNode {
    return {
        type: "action",
        ...(key === null ? {} : { key }),
        props: { label: "Create invoice", action: "/invoices" },
        children: [textInput("title", { default: "March" }), textInput("reference")],
        slots: { "modal-footer-actions": footer },
    };
}

const draft: OrielNode = { type: "action", props: { label: "Save draft", action: "/drafts" } };

function generate(extra: Record<string, unknown> = {}): OrielNode {
    return {
        type: "action",
        key: "generate-reference",
        props: { label: "Generate reference", action: "/invoices/reference", ...extra },
        children: [textInput("prefix", { default: "INV" })],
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
    const found = [...document.body.querySelectorAll<HTMLButtonElement>("button")].filter((element) => element.textContent?.trim() === label);

    return found.at(-1)!;
}

// Labelled by field name in these fixtures, and the first match is the outermost modal's.
function input(name: string): HTMLInputElement {
    const label = [...document.body.querySelectorAll("label")].find((element) => element.textContent?.trim() === name);

    return (label === undefined ? null : document.getElementById(label.htmlFor)) as HTMLInputElement;
}

async function type(name: string, value: string): Promise<void> {
    const element = input(name);
    element.value = value;
    element.dispatchEvent(new Event("input"));
    await settle();
}

describe("a footer action inside a form modal", () => {
    // Pre-existing: the footer renders inside the parent's <form>, and a <button> with no type is a
    // submit button, so the click also submitted the parent form, whose visit cancelled the action's.
    it("fires its own visit and does not submit the parent form", async () => {
        await host(invoice([draft]));

        button("Save draft").click();
        await settle();

        expect(spies.visit.mock.calls.map((call) => call[0])).toEqual(["/drafts"]);
        expect(spies.post).not.toHaveBeenCalled();
    });

    it("leaves the parent's own submit submitting, the positive control", async () => {
        await host(invoice([draft]));

        button("Submit").click();
        await settle();

        expect(spies.post.mock.calls.map((call) => call[0])).toEqual(["/invoices"]);
    });
});

describe("the request path", () => {
    it("posts the open parent's current values, keyed, with a footer action's click", async () => {
        await host(invoice([draft]));
        await type("title", "April");

        button("Save draft").click();
        await settle();

        const [url, options] = spies.visit.mock.calls.at(-1)! as [string, { data?: Record<string, unknown>; method: string }];

        expect(url).toBe("/drafts");
        expect(options.method).toBe("post");
        expect(options.data).toEqual({ _oriel_parents: [{ key: "invoice", state: { title: "April", reference: "" } }] });
    });

    it("sends nothing from a page-level action, a GET, or under a parent with no key", async () => {
        const getDraft: OrielNode = { type: "action", props: { label: "Preview", action: "/drafts/preview", method: "get" } };

        await host(invoice([getDraft]), invoice([draft], null));

        button("Save draft").click();
        button("Preview").click();
        await settle();

        const bodies = spies.visit.mock.calls.map((call) => (call[1] as { data?: unknown }).data);

        expect(spies.visit.mock.calls.map((call) => call[0])).toEqual(["/drafts", "/drafts/preview"]);
        expect(bodies).toEqual([undefined, undefined]);
    });

    it("carries the chain on a nested modal's submit, and paints the parent's failures on the parent", async () => {
        await host(invoice([generate()]));
        await type("title", "");

        button("Generate reference").click();
        await settle();

        expect(useOrielModals().stack.value).toHaveLength(2);

        document.body.querySelectorAll("form")[1]!.dispatchEvent(new Event("submit"));
        await settle();

        const [url, body, options] = spies.post.mock.calls.at(-1)! as [string, Record<string, unknown>, { onError: (errors: Record<string, string>) => void }];

        expect(url).toBe("/invoices/reference");
        expect(body).toEqual({ prefix: "INV", _oriel_parents: [{ key: "invoice", state: { title: "", reference: "" } }] });

        options.onError({ "_oriel_parents.0.title": "The title field is required.", _oriel_parents: "The form behind this one needs attention." });
        await settle();

        const [parentForm, nestedForm] = [...document.body.querySelectorAll("form")];

        expect(parentForm!.textContent).toContain("The title field is required.");
        expect(nestedForm!.textContent).toContain("The form behind this one needs attention.");
        expect(nestedForm!.textContent).not.toContain("The title field is required.");
    });
});

describe("the fill-modal effect", () => {
    it("fills the open parent's drawn fields, and only those", async () => {
        await host(invoice([draft]));
        button("Save draft").click();
        await settle();

        shared.page.props.oriel.effects = [{ id: "fill-1", type: "fill-modal", target: "invoice", values: { reference: "INV-42", ghost: "x" } }];
        await settle();

        expect(input("reference").value).toBe("INV-42");
        expect(input("ghost")).toBeNull();
    });

    it("warns and does nothing when no open modal carries the key", async () => {
        await host(invoice([draft]));
        button("Save draft").click();
        await settle();

        shared.page.props.oriel.effects = [{ id: "fill-2", type: "fill-modal", target: "elsewhere", values: { reference: "X" } }];
        await settle();

        expect(input("reference").value).toBe("");
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('"elsewhere", which names no open modal'));
        consoleSpies.warn.mockClear();
    });
});

describe("the review's findings", () => {
    it("fills only the modal in the requesting action's chain, not another carrying the same key", async () => {
        // The second is opened beside the first, from the page, with the same key: a row action
        // opened for two rows through click-through modals shares one.
        await host(invoice([draft]), invoice([]));

        [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((element) => element.textContent?.trim() === "Save draft")!.click();
        await settle();

        shared.page.props.oriel.effects = [{ id: "fill-3", type: "fill-modal", target: "invoice", values: { reference: "INV-7" } }];
        await settle();

        const references = [...document.body.querySelectorAll("form")].map((form) => (form.querySelectorAll<HTMLInputElement>("input")[1] as HTMLInputElement).value);

        expect(references).toEqual(["INV-7", ""]);
    });

    it("fills the parent after its nested modal's own submit, the path a handler's fill answers", async () => {
        await host(invoice([generate()]));

        button("Generate reference").click();
        await settle();

        document.body.querySelectorAll("form")[1]!.dispatchEvent(new Event("submit"));
        await settle();

        shared.page.props.oriel.effects = [{ id: "fill-4", type: "fill-modal", target: "invoice", values: { reference: "INV-9" } }];
        await settle();

        expect((document.body.querySelectorAll("form")[0]!.querySelectorAll<HTMLInputElement>("input")[1] as HTMLInputElement).value).toBe("INV-9");
    });

    it("sends no parent state on a nested modal submitted as a GET", async () => {
        await host(invoice([generate({ method: "get" })]));

        button("Generate reference").click();
        await settle();

        document.body.querySelectorAll("form")[1]!.dispatchEvent(new Event("submit"));
        await settle();

        const calls = [...spies.visit.mock.calls, ...spies.post.mock.calls];
        const bodies = calls.map((call) => JSON.stringify(call));

        expect(bodies.some((body) => body.includes("/invoices/reference"))).toBe(true);
        expect(bodies.some((body) => body.includes("_oriel_parents"))).toBe(false);
    });

    it("keeps a nested modal in its parent's region, so its re-evaluation names that scope", async () => {
        mounted.push(mount(OrielModalHost, { attachTo: document.body }));
        useOrielModals().stack.value.push({ id: "side-1", node: invoice([generate({ reactive: "/invoices/_oriel/reactive", readsParent: true })]), region: "side" });
        await settle();
        spies.post.mockClear();

        button("Generate reference").click();
        await settle();

        const [, body] = spies.post.mock.calls.at(-1)! as [string, Record<string, Record<string, unknown>>];

        expect(useOrielModals().stack.value.map((modal) => modal.region)).toEqual(["side", "side"]);
        expect(body[REACTIVE_KEY]!.region).toBe("side");
    });

    it("names on the open pass the fields still at their first paint, leaving a prefilled one out", async () => {
        const nested: OrielNode = {
            ...generate({ reactive: "/invoices/_oriel/reactive", readsParent: true, modal: { prefill: { prefix: "PRE" } } }),
            children: [textInput("prefix", { default: "INV" }), textInput("note", { live: true }), { type: "toggle", props: { name: "urgent", label: "urgent" } }],
        };

        await host(invoice([nested]));
        spies.post.mockClear();

        button("Generate reference").click();
        await settle();

        const [, body] = spies.post.mock.calls.at(-1)! as [string, Record<string, Record<string, unknown>>];

        expect(body[REACTIVE_KEY]!.opening).toEqual(["note", "urgent"]);
    });

    it("names a field still at a BigInt first paint as untouched, every digit compared", async () => {
        const page = document.createElement("script");
        page.type = "application/json";
        page.dataset.page = "app";
        page.textContent = '{"component":"Page","props":{},"preserveBigIntegers":true}';
        document.head.appendChild(page);
        onTestFinished(() => page.remove());

        const nested: OrielNode = {
            ...generate({ reactive: "/invoices/_oriel/reactive", readsParent: true }),
            children: [{ type: "hidden", props: { name: "owner_id", default: 9007199254740993n } }, textInput("note", { live: true })],
        };

        await host(invoice([nested]));
        spies.post.mockClear();

        button("Generate reference").click();
        await settle();

        const [, body] = spies.post.mock.calls.at(-1)! as [string, Record<string, Record<string, unknown>>];

        expect(body[REACTIVE_KEY]!.opening).toEqual(["owner_id", "note"]);
    });

    it("keeps naming them on a pass that leaves before the open pass answers, and stops once one does", async () => {
        const nested: OrielNode = {
            ...generate({ reactive: "/invoices/_oriel/reactive", readsParent: true }),
            children: [textInput("prefix", { default: "INV" }), textInput("note", { live: true })],
        };

        await host(invoice([nested]));
        spies.post.mockClear();

        button("Generate reference").click();
        await settle();

        const note = [...document.body.querySelectorAll<HTMLInputElement>("input")].at(-1)!;
        note.value = "typed";
        note.dispatchEvent(new Event("input"));
        await vi.waitFor(() => expect(spies.post.mock.calls.length).toBe(2));

        const named = spies.post.mock.calls[1]! as [string, Record<string, Record<string, unknown>>, { onBeforeUpdate: (page: { props: Record<string, unknown> }) => void }];

        expect(named[1][REACTIVE_KEY]!.opening).toEqual(["prefix"]);

        named[2].onBeforeUpdate({ props: { actionScope: nested } });
        await settle();

        note.value = "typed again";
        note.dispatchEvent(new Event("input"));
        await vi.waitFor(() => expect(spies.post.mock.calls.length).toBe(3));

        expect((spies.post.mock.calls[2]![1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]).not.toHaveProperty("opening");
    });

});

describe("the second round's findings", () => {
    it("fills a nested modal after its own form validated, which used to re-note a shorter chain", async () => {
        const suggest: OrielNode = { type: "action", props: { label: "Suggest", action: "/suggest" } };
        const nested: OrielNode = { ...generate(), children: [textInput("prefix", { default: "INV", live: true })], slots: { "modal-footer-actions": [suggest] } };

        await host(invoice([nested]));
        button("Generate reference").click();
        await settle();

        button("Suggest").click();
        await settle();

        // A live field's blur validates, and Inertia's validate() runs the form's transform.
        const prefix = [...document.body.querySelectorAll<HTMLInputElement>("input")].at(-1)!;
        prefix.dispatchEvent(new Event("focus"));
        prefix.dispatchEvent(new Event("blur"));
        prefix.dispatchEvent(new FocusEvent("focusout"));
        await settle();

        shared.page.props.oriel.effects = [{ id: "fill-5", type: "fill-modal", target: "generate-reference", values: { prefix: "SUGG" } }];
        await settle();

        expect([...document.body.querySelectorAll<HTMLInputElement>("input")].at(-1)!.value).toBe("SUGG");
    });

    it("applies a later pass's write to a prefilled field when the open pass never answered", async () => {
        const nested: OrielNode = {
            ...generate({ reactive: "/invoices/_oriel/reactive", readsParent: true, modal: { prefill: { prefix: "PRE" } } }),
            children: [textInput("prefix", { default: "INV" }), textInput("note", { live: true })],
        };

        await host(invoice([nested]));
        spies.post.mockClear();

        button("Generate reference").click();
        await settle();

        const note = [...document.body.querySelectorAll<HTMLInputElement>("input")].at(-1)!;
        note.value = "typed";
        note.dispatchEvent(new Event("input"));
        await vi.waitFor(() => expect(spies.post.mock.calls.length).toBeGreaterThan(1));

        const options = spies.post.mock.calls.at(-1)![2] as { onBeforeUpdate: (page: { props: Record<string, unknown> }) => void };

        options.onBeforeUpdate({ props: { actionScope: { ...nested, props: { ...nested.props, reactiveWrites: ["prefix"] }, children: [textInput("prefix", { default: "SET" }), textInput("note", { live: true })] } } });
        await settle();

        expect([...document.body.querySelectorAll<HTMLInputElement>("input")].at(-2)!.value).toBe("SET");
    });
});

describe("pins the mutation pass asked for", () => {
    it("carries the whole chain, nearest first, from an action two modals deep", async () => {
        const deeper: OrielNode = { type: "action", props: { label: "Deeper", action: "/deeper" } };

        await host(invoice([{ ...generate(), slots: { "modal-footer-actions": [deeper] } }]));
        button("Generate reference").click();
        await settle();

        button("Deeper").click();
        await settle();

        const options = spies.visit.mock.calls.at(-1)![1] as { data: Record<string, Array<{ key: string }>> };

        expect(options.data._oriel_parents!.map((entry) => entry.key)).toEqual(["generate-reference", "invoice"]);
    });

    it("leaves a prefilled field unnamed on the open pass even when it holds the seed", async () => {
        const nested: OrielNode = {
            ...generate({ reactive: "/invoices/_oriel/reactive", readsParent: true, modal: { prefill: { prefix: "INV" } } }),
            children: [textInput("prefix", { default: "INV" }), textInput("note")],
        };

        await host(invoice([nested]));
        spies.post.mockClear();

        button("Generate reference").click();
        await settle();

        const [, body] = spies.post.mock.calls.at(-1)! as [string, Record<string, Record<string, unknown>>];

        expect(body[REACTIVE_KEY]!.opening).toEqual(["note"]);
    });
});

describe("the scope path", () => {
    it("re-evaluates a modal reading its parent as it opens, carrying the chain", async () => {
        await host(invoice([generate({ reactive: "/invoices/_oriel/reactive", readsParent: true })]));
        await type("title", "April");
        spies.post.mockClear();

        button("Generate reference").click();
        await settle();

        const [, body] = spies.post.mock.calls.at(-1)! as [string, Record<string, Record<string, unknown>>];

        expect(body[REACTIVE_KEY]).toMatchObject({ action: "generate-reference", parents: [{ key: "invoice", state: { title: "April", reference: "" } }] });
    });

    // Pre-existing (ADR-0102): the answer was read in onSuccess, and Inertia calls onError instead
    // when the page already holds errors under preserveErrors, so after any failed visit every
    // modal answer was dropped. Inertia calls onBeforeUpdate either way.
    it("applies a modal's answer when the visit reports the page's earlier errors", async () => {
        await host(invoice([generate({ reactive: "/invoices/_oriel/reactive", readsParent: true })]));
        spies.post.mockClear();

        button("Generate reference").click();
        await settle();

        const options = spies.post.mock.calls.at(-1)![2] as {
            onBeforeUpdate?: (page: { props: Record<string, unknown> }) => void;
            onError?: (errors: Record<string, string>) => void;
        };
        const answer = { ...generate({ reactive: "/invoices/_oriel/reactive", readsParent: true }), children: [textInput("prefix", { default: "APR" })] };
        const answered = { ...answer, props: { ...answer.props, reactiveWrites: ["prefix"] } };

        options.onBeforeUpdate?.({ props: { actionScope: answered, errors: { title: "The title field is required." } } });
        options.onError?.({ title: "The title field is required." });
        await settle();

        expect([...document.body.querySelectorAll<HTMLInputElement>("input")].at(-1)!.value).toBe("APR");
    });

    it("does not re-evaluate on open a reactive modal that reads no parent, the positive control's pair", async () => {
        await host(invoice([generate({ reactive: "/invoices/_oriel/reactive" })]));
        spies.post.mockClear();

        button("Generate reference").click();
        await settle();

        expect(spies.post).not.toHaveBeenCalled();
    });
});

describe("the chain follows the opener, not the stack", () => {
    it("leaves a modal opened beside the parent out of its chain", async () => {
        // Both are opened from the page, as a click-through modal lets a reader do: the second is
        // on top of the stack but was not opened from inside the first.
        await host(invoice([]), { type: "action", key: "beside", props: { label: "Beside", action: "/beside" }, slots: { "modal-footer-actions": [draft] }, children: [textInput("note")] });

        button("Save draft").click();
        await settle();

        const options = spies.visit.mock.calls.at(-1)![1] as { data?: Record<string, unknown> };

        expect(options.data).toEqual({ _oriel_parents: [{ key: "beside", state: { note: "" } }] });
    });
});

