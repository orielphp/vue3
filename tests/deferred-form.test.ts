import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const hoisted = vi.hoisted(() => ({
    post: vi.fn(),
    reload: vi.fn(),
    forms: [] as Array<{ submitted: unknown[]; keys: string[]; errors: Record<string, string>; failNext: Record<string, string> | null }>,
    sent: [] as Array<{ method: string; url: string; data: unknown }>,
}));

// A stub form whose defaults() widens the posted key set the way Inertia's does,
// so a field that arrives late is visible in what the form would send.
vi.mock("@inertiajs/vue3", () => ({
    router: { post: hoisted.post, reload: hoisted.reload, visit: vi.fn(), get: vi.fn() },
    usePage: () => ({ props: {} }),
    useForm: (_method: string, _url: string, data: Record<string, unknown>) => {
        const keys = Object.keys(data);
        const form = reactive({
            ...data,
            errors: {} as Record<string, string>,
            processing: false,
            submitted: [] as unknown[],
            failNext: null as Record<string, string> | null,
            keys,
            transform: () => {},
            defaults: (fields: Record<string, unknown>) => {
                for (const [key, value] of Object.entries(fields)) {
                    if (!keys.includes(key)) {
                        keys.push(key);
                    }

                    (form as Record<string, unknown>)[key] = value;
                }
            },
            data: () => Object.fromEntries(keys.map((key) => [key, (form as Record<string, unknown>)[key]])),
            setError: (errors: Record<string, string>) => {
                Object.assign(form.errors, errors);
            },
            clearErrors: (...fields: string[]) => {
                for (const key of fields) {
                    delete form.errors[key];
                }
            },
            validate: () => {},
            submit(options?: unknown) {
                form.submitted.push(form.data());
                const callbacks = options as { onSuccess?: () => void; onError?: () => void } | undefined;

                if (form.failNext !== null) {
                    Object.assign(form.errors, form.failNext);
                    form.failNext = null;
                    callbacks?.onError?.();

                    return;
                }

                callbacks?.onSuccess?.();
            },
            reset: () => {},
            setValidationTimeout: () => {},
        });

        hoisted.forms.push(form as unknown as (typeof hoisted.forms)[number]);

        return form;
    },
    http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
}));

vi.mock("@/lib/nonVisit", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/nonVisit")>();

    return {
        ...actual,
        sendJson: (method: string, url: string, data: unknown) => {
            hoisted.sent.push({ method, url, data });

            return Promise.resolve({ ok: true, data: {} });
        },
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { createOrielDeferredRegistry, orielDeferredKey, type OrielDeferredRegistry } from "@/composables/orielDeferred";
import { orielEnvelopePropKey } from "@/composables/orielPage";
import { FORM_SCOPE_PROP, REACTIVE_FORM, REACTIVE_KEY } from "@/protocol";

/**
 * A layout container deferred inside a page form, renderer half. The property under test is the
 * request the form makes, above all the submit it does not send while a section is still withheld.
 */

type VisitOptions = {
    only?: string[];
    headers?: Record<string, string>;
    onCancelToken?: (token: { cancel: () => void }) => void;
    onBeforeUpdate?: (page?: { props: Record<string, unknown> }) => void;
    onCancel?: () => void;
    onFinish?: () => void;
    onSuccess?: (page: { props: Record<string, unknown> }) => void;
};

const REACTIVE_URL = "/projects/1/_oriel/reactive";

function budgetSection(arrived: boolean): OrielNode {
    return arrived
        ? {
            type: "section",
            key: "budget",
            props: { heading: "Budget" },
            children: [{ type: "text-input", props: { name: "budget", label: "Budget", default: "1200" } }],
        }
        : { type: "section", key: "budget", props: { heading: "Budget", withheld: "visible" } };
}

function formNode(arrived: boolean, props: Record<string, unknown> = { reactive: REACTIVE_URL }, extra: OrielNode[] = []): OrielNode {
    return {
        type: "form",
        props: { action: "/projects/1", submitLabel: "Save", ...props },
        children: [
            { type: "text-input", props: { name: "name", label: "Name", default: "Atlas" } },
            budgetSection(arrived),
            ...extra,
        ],
    };
}

const mounted: Array<{ unmount: () => void }> = [];

function mountForm(node: OrielNode, registry: OrielDeferredRegistry = createOrielDeferredRegistry()) {
    const wrapper = mount(OrielNodeRenderer, {
        props: { node },
        attachTo: document.body,
        global: { provide: { [orielDeferredKey as symbol]: registry, [orielEnvelopePropKey as symbol]: "envelope" } },
    });

    mounted.push(wrapper);

    return wrapper;
}

/** Flushes promises and one macrotask: the page's lane sends its next round trip after one. */
async function settle(): Promise<void> {
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await flushPromises();
}

function postOptions(index: number): VisitOptions {
    return hoisted.post.mock.calls[index]![2] as VisitOptions;
}

/**
 * Answers the form's scoped round trip at `index` in Inertia's order: before the
 * update, then the page update itself, which every reader of the response sees
 * (the registry's response count, and a hold watching it) before success.
 */
async function answer(index: number, node: OrielNode, registry?: OrielDeferredRegistry): Promise<void> {
    postOptions(index).onBeforeUpdate?.({ props: { [FORM_SCOPE_PROP]: node } });
    registry?.responded();
    await flushPromises();
    postOptions(index).onSuccess?.({ props: { [FORM_SCOPE_PROP]: node } });
    await flushPromises();
    postOptions(index).onFinish?.();
    await settle();
}

function submitted(): unknown[] {
    return hoisted.forms[hoisted.forms.length - 1]!.submitted;
}

beforeEach(() => {
    hoisted.post.mockReset();
    // A visit Inertia starts calls onStart synchronously inside router.post.
    hoisted.post.mockImplementation((_url: string, _body: unknown, options: { onStart?: () => void }) => options.onStart?.());
    hoisted.reload.mockReset();
    hoisted.forms = [];
    hoisted.sent = [];
    window.history.replaceState({}, "", "/projects/1/edit");
    // The placeholder's own observer never fires in these tests, so every ask
    // below is the HOLD's, not the viewport's.
    vi.stubGlobal("IntersectionObserver", class {
        observe(): void {}
        disconnect(): void {}
    });
});

afterEach(() => {
    // A form left mounted keeps its lane: a round trip it queued would leave in
    // the next test and be counted there.
    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    vi.unstubAllGlobals();
});

describe("a submit pressed before a withheld section arrives", () => {
    it("is held, asks for the section at once through the form's own re-evaluation, and is sent once it arrives", async () => {
        const registry = createOrielDeferredRegistry();
        const wrapper = mountForm(formNode(false), registry);

        await wrapper.find("form").trigger("submit");

        expect(submitted()).toHaveLength(0);
        expect(wrapper.find('button[type="submit"]').attributes("disabled")).toBeDefined();

        await flushPromises();

        // The follow-up is the re-evaluation, naming no field and carrying the loaded set, so the
        // section is built against the reader's entries. It names this form and asks for it alone,
        // so no other form on the page is rebuilt.
        expect(hoisted.reload).not.toHaveBeenCalled();
        expect(hoisted.post).toHaveBeenCalledTimes(1);
        expect(hoisted.post.mock.calls[0]![0]).toBe(REACTIVE_URL);
        expect(hoisted.post.mock.calls[0]![1]).toEqual({ [REACTIVE_KEY]: { state: { name: "Atlas" }, updated: null, [REACTIVE_FORM]: "/projects/1" } });
        expect(postOptions(0)).toMatchObject({
            only: [FORM_SCOPE_PROP],
            headers: { "X-Oriel-Loaded": "budget" },
            async: true,
            preserveState: true,
            preserveUrl: true,
            preserveErrors: true,
        });
        expect(submitted()).toHaveLength(0);

        await answer(0, formNode(true), registry);

        // Sent exactly once, and carrying the field that arrived.
        expect(submitted()).toEqual([{ name: "Atlas", budget: "1200" }]);
        expect(wrapper.find('button[type="submit"]').attributes("disabled")).toBeUndefined();
    });

    it("is sent at once when nothing inside the form is withheld", async () => {
        // The positive control: without it, "held" passes just as happily on a
        // form that never sends anything.
        const wrapper = mountForm(formNode(true));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(submitted()).toEqual([{ name: "Atlas", budget: "1200" }]);
        expect(hoisted.post).not.toHaveBeenCalled();
        expect(hoisted.reload).not.toHaveBeenCalled();
    });

    it("never holds for a withheld container inside an action's modal, which is another form's", async () => {
        // The positive control is the first test above: the same section directly in the form is
        // held. Beneath an action it posts to the action's own route, so waiting for it would hold
        // a submit for something this form never sends.
        const modalSection: OrielNode = { type: "section", key: "audit-details", props: { heading: "Details", withheld: "visible" } };
        const action: OrielNode = { type: "action", key: "audit", props: { label: "Audit", action: "/projects/1/audit" }, children: [modalSection] };
        const wrapper = mountForm(formNode(true, { reactive: REACTIVE_URL }, [action]));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(submitted()).toEqual([{ name: "Atlas", budget: "1200" }]);
        expect(hoisted.post).not.toHaveBeenCalled();
        expect(hoisted.reload).not.toHaveBeenCalled();
    });

    it("asks through the plain scope reload when the form has nothing reactive", async () => {
        const wrapper = mountForm(formNode(false, {}));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(hoisted.post).not.toHaveBeenCalled();
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect(hoisted.reload.mock.calls[0]![0]).toMatchObject({ only: ["envelope"], headers: { "X-Oriel-Loaded": "budget" } });
        expect(submitted()).toHaveLength(0);
    });

    it("is dropped with nothing sent when the follow-up fails, and the next press asks again", async () => {
        const wrapper = mountForm(formNode(false));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        // A failure: Inertia finishes the request with no update and no cancel.
        postOptions(0).onFinish?.();
        await settle();

        expect(submitted()).toHaveLength(0);
        expect(wrapper.find('button[type="submit"]').attributes("disabled")).toBeUndefined();

        await wrapper.find("form").trigger("submit");
        await settle();

        expect(hoisted.post).toHaveBeenCalledTimes(2);
        expect(submitted()).toHaveLength(0);
    });

    it("keeps holding through a cancelled follow-up, and asks again only at the next response", async () => {
        // Asking again on the cancel itself would race the same-scope visit that cancelled it,
        // which fills the section anyway.
        const registry = createOrielDeferredRegistry();
        const wrapper = mountForm(formNode(false), registry);

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        postOptions(0).onCancel?.();
        postOptions(0).onFinish?.();
        await settle();

        expect(hoisted.post).toHaveBeenCalledTimes(1);
        expect(wrapper.find('button[type="submit"]').attributes("disabled")).toBeDefined();

        // A response that still withholds the section: now it is asked again.
        registry.responded();
        await settle();

        expect(hoisted.post).toHaveBeenCalledTimes(2);

        postOptions(1).onBeforeUpdate?.();
        await wrapper.setProps({ node: formNode(true) });
        postOptions(1).onFinish?.();
        await settle();

        expect(submitted()).toEqual([{ name: "Atlas", budget: "1200" }]);
    });

    it("sends its follow-up async, so it never interrupts a visit the reader started", async () => {
        // A sync visit interrupts every sync visit in flight.
        const wrapper = mountForm(formNode(false));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(postOptions(0)).toMatchObject({ async: true });
    });

    it("asks for a section that only appears once another has arrived", async () => {
        // A nested deferred section is named by no key until the outer one arrives; the hold must
        // ask for it rather than drop the submit.
        const inner = (arrived: boolean): OrielNode => arrived
            ? { type: "section", key: "inner", props: { heading: "Inner" }, children: [{ type: "text-input", props: { name: "code", label: "Code", default: "C" } }] }
            : { type: "section", key: "inner", props: { heading: "Inner", withheld: "visible" } };
        const outer = (arrived: boolean, innerArrived: boolean): OrielNode => ({
            type: "form",
            props: { action: "/x", submitLabel: "Save", reactive: REACTIVE_URL },
            children: [
                { type: "text-input", props: { name: "name", label: "Name", default: "Atlas" } },
                arrived
                    ? { type: "section", key: "outer", props: { heading: "Outer" }, children: [inner(innerArrived)] }
                    : { type: "section", key: "outer", props: { heading: "Outer", withheld: "visible" } },
            ],
        });
        const wrapper = mountForm(outer(false, false));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        postOptions(0).onBeforeUpdate?.();
        await wrapper.setProps({ node: outer(true, false) });
        postOptions(0).onFinish?.();
        await settle();

        expect(submitted()).toHaveLength(0);
        expect(hoisted.post).toHaveBeenCalledTimes(2);
        expect(postOptions(1).headers).toEqual({ "X-Oriel-Loaded": "outer,inner" });

        postOptions(1).onBeforeUpdate?.();
        await wrapper.setProps({ node: outer(true, true) });
        postOptions(1).onFinish?.();
        await settle();

        expect(submitted()).toEqual([{ name: "Atlas", code: "C" }]);
    });

    it("asks for a withheld table by its id, the key its own follow-up names", async () => {
        const table: OrielNode = { type: "table", key: "orders-table", props: { id: "orders", columns: [{ key: "ref", label: "Ref" }], emptyStateHeading: "None", translations: { loading: "Loading..." }, withheld: "load" } };
        const wrapper = mountForm(formNode(true, { reactive: REACTIVE_URL }, [table]));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        // The table asks for itself through the scope reload, and the hold rides
        // that request rather than naming a key nothing answers.
        const named = [...hoisted.reload.mock.calls, ...hoisted.post.mock.calls.map((call) => [call[2]])]
            .map((call) => String((call[0] as VisitOptions).headers?.["X-Oriel-Loaded"]));

        expect(named.some((loaded) => loaded.split(",").includes("orders"))).toBe(true);
        expect(named.some((loaded) => loaded.includes("orders-table"))).toBe(false);
        expect(submitted()).toHaveLength(0);
    });

    it("is sent once however many times it is pressed while held", async () => {
        const wrapper = mountForm(formNode(false));

        await wrapper.find("form").trigger("submit");
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(hoisted.post).toHaveBeenCalledTimes(1);

        postOptions(0).onBeforeUpdate?.();
        await wrapper.setProps({ node: formNode(true) });
        postOptions(0).onFinish?.();
        await settle();

        expect(submitted()).toHaveLength(1);
    });

    it("asks for a withheld tab the reader never opened", async () => {
        const tabs: OrielNode = {
            type: "tabs",
            props: { label: "Detail", translations: { hasErrors: "Contains errors" } },
            children: [
                { type: "tab", key: "overview", props: { label: "Overview" }, children: [{ type: "text", props: { content: "Overview" } }] },
                { type: "tab", key: "notes", props: { label: "Notes", withheld: "visible" } },
            ],
        };
        const wrapper = mountForm({
            type: "form",
            props: { action: "/projects/1", submitLabel: "Save", reactive: REACTIVE_URL },
            children: [{ type: "text-input", props: { name: "name", label: "Name", default: "Atlas" } }, tabs],
        });

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(submitted()).toHaveLength(0);
        expect(postOptions(0).headers).toEqual({ "X-Oriel-Loaded": "notes" });
    });
});

describe("a submit held for a section nothing can ask for", () => {
    it("is sent at once, without the section, so the server answers", async () => {
        // A form outside a page has no registry to ask through, so the hold has nothing to wait
        // for: holding would drop the submit silently and leave the reader with no answer.
        const wrapper = mount(OrielNodeRenderer, { props: { node: formNode(false) }, attachTo: document.body });

        mounted.push(wrapper);

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(submitted()).toEqual([{ name: "Atlas" }]);
        expect(hoisted.post).not.toHaveBeenCalled();
        expect(hoisted.reload).not.toHaveBeenCalled();
        expect(wrapper.find('button[type="submit"]').attributes("disabled")).toBeUndefined();
    });
});

describe("a section withheld again by the response to a failed submit", () => {
    it("keeps its field's value and error, draws no orphan notice meanwhile, and does not re-seed it on return", async () => {
        const wrapper = mountForm(formNode(true));
        const form = hoisted.forms[hoisted.forms.length - 1]!;
        const budget = () => wrapper.findAll('input[data-slot="input"]')[1]!;

        await budget().setValue("");
        form.failNext = { budget: "The budget field is required." };
        await wrapper.find("form").trigger("submit");

        expect(wrapper.text()).toContain("The budget field is required.");

        // The redirect after the 422 is a full response, so the section is withheld again and its
        // field is not on the page.
        await wrapper.setProps({ node: formNode(false) });

        expect(form.errors).toEqual({ budget: "The budget field is required." });
        expect(wrapper.find('[data-slot="oriel-form-orphan-errors"]').exists()).toBe(false);

        // It returns with the server's default; the reader's entry stands, and
        // the refusal is drawn beside the field again.
        await wrapper.setProps({ node: formNode(true) });

        expect((budget().element as HTMLInputElement).value).toBe("");
        expect(wrapper.text()).toContain("The budget field is required.");
    });

    it("still clears the verdict of a field whose container is gone rather than withheld", async () => {
        // The control: a field that truly vanishes keeps the ordinary rule.
        const wrapper = mountForm(formNode(true));
        const form = hoisted.forms[hoisted.forms.length - 1]!;

        form.failNext = { budget: "The budget field is required." };
        await wrapper.find("form").trigger("submit");

        const gone = formNode(true);
        gone.children = gone.children!.slice(0, 1);
        await wrapper.setProps({ node: gone });
        await settle();

        // A rebuild the form did not send drops a field the reader sees, so the
        // form keeps drawing it and asks for itself; its answer is what drops
        // the field, and with it the verdict.
        expect(form.errors).toEqual({ budget: "The budget field is required." });
        expect(hoisted.post).toHaveBeenCalledTimes(1);

        await answer(0, gone);

        expect(form.errors).toEqual({});
    });
});

describe("a closed deferred tab whose field the server refused", () => {
    it("is asked for as soon as the refusal lands, so its tab can say it holds the error", async () => {
        // The redirect after the 422 withholds the tab again with its field parked (so no orphan
        // notice); the strip has no fields to mark and a hidden panel never intersects, so without
        // the hold asking, the message would be drawn nowhere.
        const tabs = (arrived: boolean): OrielNode => ({
            type: "tabs",
            props: { label: "Detail", translations: { hasErrors: "Contains errors" } },
            children: [
                { type: "tab", key: "overview", props: { label: "Overview" }, children: [{ type: "text-input", props: { name: "name", label: "Name", default: "Atlas" } }] },
                arrived
                    ? { type: "tab", key: "notes", props: { label: "Notes" }, children: [{ type: "text-input", props: { name: "notes_text", label: "Notes", default: "" } }] }
                    : { type: "tab", key: "notes", props: { label: "Notes", withheld: "visible" } },
            ],
        });
        const node = (arrived: boolean): OrielNode => ({ type: "form", props: { action: "/x", submitLabel: "Save", reactive: REACTIVE_URL }, children: [tabs(arrived)] });
        const wrapper = mountForm(node(true));
        const form = hoisted.forms[hoisted.forms.length - 1]!;

        form.failNext = { notes_text: "The notes field is required." };
        await wrapper.find("form").trigger("submit");
        await wrapper.setProps({ node: node(false) });
        await flushPromises();

        expect(hoisted.post).toHaveBeenCalledTimes(1);
        expect(postOptions(0).headers).toEqual({ "X-Oriel-Loaded": "notes" });

        postOptions(0).onBeforeUpdate?.();
        await wrapper.setProps({ node: node(true) });
        postOptions(0).onFinish?.();
        await flushPromises();

        expect(wrapper.find("[data-oriel-tab-error]").exists()).toBe(true);
    });
});

describe("a keyed node sharing a withheld section's key", () => {
    it("does not cancel the section's parked fields", async () => {
        // A tab keyed "budget" must not replace the section's field names: the last keyed node
        // walked would win and clear the refusal again.
        const tab: OrielNode = { type: "tabs", props: { label: "More", translations: { hasErrors: "Contains errors" } }, children: [{ type: "tab", key: "budget", props: { label: "Budget" }, children: [{ type: "text", props: { content: "About budgets" } }] }] };
        const wrapper = mountForm(formNode(true, { reactive: REACTIVE_URL }, [tab]));
        const form = hoisted.forms[hoisted.forms.length - 1]!;

        form.failNext = { budget: "The budget field is required." };
        await wrapper.find("form").trigger("submit");
        await wrapper.setProps({ node: formNode(false, { reactive: REACTIVE_URL }, [tab]) });

        expect(form.errors).toEqual({ budget: "The budget field is required." });
    });
});

describe("the ADR-0068 save that sends the same body", () => {
    it("is held the same way, and sent once the section arrives", async () => {
        const saving = (arrived: boolean) => formNode(arrived, { reactive: REACTIVE_URL, save: { url: "/projects/1/save" } }, [
            { type: "toggle", props: { name: "featured", label: "Featured", savesOnChange: true } },
        ]);
        const wrapper = mountForm(saving(false));

        await wrapper.find('[role="switch"]').trigger("click");
        await flushPromises();

        expect(hoisted.sent).toHaveLength(0);
        expect(hoisted.post).toHaveBeenCalledTimes(1);

        await answer(0, saving(true));

        expect(hoisted.sent).toHaveLength(1);
        expect(hoisted.sent[0]!.data).toMatchObject({ budget: "1200", featured: true });
    });
});

describe("the placeholder of a section inside a form", () => {
    let observers: IntersectionObserverCallback[] = [];

    beforeEach(() => {
        observers = [];
        vi.stubGlobal("IntersectionObserver", class {
            constructor(callback: IntersectionObserverCallback) {
                observers.push(callback);
            }

            observe(): void {}
            disconnect(): void {}
        });
    });

    it("asks through the form's re-evaluation when the form is reactive", async () => {
        mountForm(formNode(false));

        observers[0]!([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
        await flushPromises();

        expect(hoisted.reload).not.toHaveBeenCalled();
        expect(hoisted.post.mock.calls[0]![0]).toBe(REACTIVE_URL);
        expect(postOptions(0).headers).toEqual({ "X-Oriel-Loaded": "budget" });
    });

    it("asks through the plain reload when it is not", async () => {
        mountForm(formNode(false, {}));

        observers[0]!([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
        await flushPromises();

        expect(hoisted.post).not.toHaveBeenCalled();
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
    });
});
