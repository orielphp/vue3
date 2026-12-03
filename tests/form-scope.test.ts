import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, reactive, type PropType } from "vue";

const hoisted = vi.hoisted(() => ({
    post: vi.fn(),
    reload: vi.fn(),
    forms: [] as Array<{ submitted: unknown[] } & Record<string, unknown>>,
}));

// The deferred-form stub: defaults() widens the posted key set the way
// Inertia's does, so a field that arrives late is part of what would be sent.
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
            setError: () => {},
            clearErrors: (...fields: string[]) => {
                for (const key of fields) {
                    delete form.errors[key];
                }
            },
            validate: () => {},
            submit(options?: { onSuccess?: () => void }) {
                form.submitted.push(form.data());
                options?.onSuccess?.();
            },
            reset: () => {},
            setValidationTimeout: () => {},
        });

        hoisted.forms.push(form as unknown as (typeof hoisted.forms)[number]);

        return form;
    },
    http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielForm from "@/components/OrielForm.vue";
import { createOrielDeferredRegistry, orielDeferredKey, type OrielDeferredRegistry } from "@/composables/orielDeferred";
import { orielEnvelopePropKey } from "@/composables/orielPage";
import { FORM_SCOPE_PROP, REACTIVE_FORM, REACTIVE_KEY } from "@/protocol";
import { createDefaultRegistry, registryKey } from "@/registry";

/**
 * The renderer half of per-form scope: a page form asks for itself alone and draws the answer at
 * its own position, and a rebuild it did not send never takes away a field the reader's own state
 * revealed.
 */

type VisitOptions = {
    only?: string[];
    async?: boolean;
    headers?: Record<string, string>;
    onCancelToken?: (token: { cancel: () => void }) => void;
    onCancel?: () => void;
    onStart?: () => void;
    onBeforeUpdate?: (page?: { props: Record<string, unknown> }) => void;
    onFinish?: () => void;
    onSuccess?: (page: { props: Record<string, unknown> }) => void;
};

const PLAN_URL = "/billing/_oriel/reactive";

/** The plan select reveals a purchase order field, the way the server would draw it. */
function planForm(plan: string, extra: OrielNode[] = []): OrielNode {
    return {
        type: "form",
        props: { action: "/billing", reactive: PLAN_URL, submitLabel: "Save" },
        children: [
            { type: "text-input", props: { name: "plan", label: "Plan", default: "monthly", live: true } },
            ...(plan === "annual" ? [{ type: "text-input", props: { name: "purchase_order", label: "Purchase order" } } as OrielNode] : []),
            ...extra,
        ],
    };
}

function contactForm(revealed: boolean): OrielNode {
    return {
        type: "form",
        props: { action: "/contact", reactive: "/billing/_oriel/reactive", submitLabel: "Send" },
        children: [
            { type: "text-input", props: { name: "notify", label: "Notify", default: "yes", live: true } },
            ...(revealed ? [{ type: "text-input", props: { name: "email", label: "Email" } } as OrielNode] : []),
        ],
    };
}

function page(children: OrielNode[]): OrielNode {
    return { type: "stack", children };
}

/** What the tree hands the page, a stand-in for OrielPage over a changing envelope. */
const Tree = defineComponent({
    props: { node: { type: Object as PropType<OrielNode>, required: true } },
    setup(props) {
        return () => h(OrielNodeRenderer, { node: props.node });
    },
});

function mountTree(node: OrielNode, registry: OrielDeferredRegistry = createOrielDeferredRegistry()) {
    return mount(Tree, {
        props: { node },
        attachTo: document.body,
        global: { provide: { [orielDeferredKey as symbol]: registry, [orielEnvelopePropKey as symbol]: "envelope" } },
    });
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

function postBody(index: number): Record<string, unknown> {
    return (hoisted.post.mock.calls[index]![1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]!;
}

async function answer(index: number, node: OrielNode | null): Promise<void> {
    postOptions(index).onBeforeUpdate?.({ props: { [FORM_SCOPE_PROP]: node } });
    postOptions(index).onSuccess?.({ props: { [FORM_SCOPE_PROP]: node } });
    await flushPromises();
    postOptions(index).onFinish?.();
    await settle();
}

function labels(wrapper: ReturnType<typeof mountTree>): string[] {
    return wrapper.findAll("label").map((label) => label.text().replace("*", "").trim());
}

async function type(wrapper: ReturnType<typeof mountTree>, label: string, value: string): Promise<void> {
    const id = wrapper.findAll("label").find((candidate) => candidate.text().trim() === label)!.attributes("for");
    const input = wrapper.find(`[id="${id}"]`);

    await input.setValue(value);
    await input.trigger("input");
}

beforeEach(() => {
    hoisted.post.mockReset();
    // A visit Inertia starts calls onStart synchronously inside router.post
    // (`@inertiajs/core`, Request.send before its first await).
    hoisted.post.mockImplementation((_url: string, _body: unknown, options: VisitOptions) => options.onStart?.());
    hoisted.reload.mockReset();
    hoisted.forms = [];
    window.history.replaceState({}, "", "/billing");
    vi.stubGlobal("IntersectionObserver", class {
        observe(): void {}
        disconnect(): void {}
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("a page form's own re-evaluation", () => {
    it("names its form, asks for that form alone, and draws the answer there without touching a sibling form", async () => {
        const wrapper = mountTree(page([planForm("monthly"), contactForm(true)]));

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        // Rule 9: the request names the form and asks for the form scope alone.
        expect(postBody(0)).toMatchObject({ [REACTIVE_FORM]: "/billing", updated: "plan", state: { plan: "annual" } });
        expect(postOptions(0)).toMatchObject({ only: [FORM_SCOPE_PROP], async: true, preserveUrl: true, preserveState: true });

        await answer(0, planForm("annual"));

        // The answer is drawn where the form is, and the other form keeps the
        // field its own default revealed.
        expect(labels(wrapper)).toEqual(["Plan", "Purchase order", "Notify", "Email"]);
    });

    it("names a keyed form by its key", async () => {
        const keyed = { ...planForm("monthly"), key: "billing-form" };
        const wrapper = mountTree(page([keyed]));

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        expect(postBody(0)).toMatchObject({ [REACTIVE_FORM]: "billing-form" });
    });

    it("waits its turn behind its own round trip in flight, and sends the latest state then", async () => {
        const wrapper = mountTree(page([planForm("monthly")]));

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
        await type(wrapper, "Plan", "semester");
        await type(wrapper, "Plan", "monthly");
        await settle();

        // One in flight, one waiting: the two keystrokes behind it coalesced.
        expect(hoisted.post).toHaveBeenCalledTimes(1);

        await answer(0, planForm("annual"));

        expect(hoisted.post).toHaveBeenCalledTimes(2);
        expect(postBody(1)).toMatchObject({ state: { plan: "monthly" } });

        await answer(1, planForm("monthly"));

        expect(labels(wrapper)).toEqual(["Plan"]);
    });

    // Laravel saves the whole session at the end of every request, so a round trip the submit
    // abandoned on the client still runs on the server and, finishing after the submit, overwrites
    // the errors or notice the submit flashed for its redirect. So the submit waits for it instead
    // of cancelling it.
    it("is waited for by the form's own submit, never cancelled, so it finishes on the server first", async () => {
        const wrapper = mountTree(page([planForm("monthly")]));
        const cancel = vi.fn();

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
        postOptions(0).onCancelToken?.({ cancel });

        await wrapper.find("form").trigger("submit");
        await settle();

        // Rule 9: the submit has not left while the round trip is in flight.
        expect(cancel).not.toHaveBeenCalled();
        expect(hoisted.forms[0]!.submitted).toEqual([]);

        postOptions(0).onFinish?.();
        await settle();

        expect(hoisted.forms[0]!.submitted).toEqual([{ plan: "annual" }]);

        // A submit that never started a visit still frees the lane.
        await type(wrapper, "Plan", "monthly");
        await settle();

        expect(hoisted.post).toHaveBeenCalledTimes(2);
    });
});

describe("a re-evaluation someone else cancelled", () => {
    // A cancel can still reach a form's round trip (a future Inertia, or a visit
    // to the reactive path's own page), and the double below cancels the one in
    // flight whenever another starts, harsher than Inertia 3.7 and later.
    it("is sent again at the next response, for the same field, so its hook still runs", async () => {
        const registry = createOrielDeferredRegistry();
        const wrapper = mountTree(page([planForm("monthly"), contactForm(true)]), registry);

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        // A visit to another path the lane does not carry (a modal's round
        // trip, another form's submit) cancels it in flight.
        postOptions(0).onCancel?.();
        postOptions(0).onFinish?.();
        await settle();

        // Not at once: the visit that cancelled it has not answered yet.
        expect(hoisted.post).toHaveBeenCalledTimes(1);

        registry.responded();
        await settle();

        expect(hoisted.post).toHaveBeenCalledTimes(2);
        expect(postBody(1)).toMatchObject({ [REACTIVE_FORM]: "/billing", updated: "plan", state: { plan: "annual" } });
    });

    it("is sent once however many responses arrive", async () => {
        const registry = createOrielDeferredRegistry();
        const wrapper = mountTree(page([planForm("monthly")]), registry);

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        postOptions(0).onCancel?.();
        postOptions(0).onFinish?.();
        registry.responded();
        registry.responded();
        await settle();

        expect(hoisted.post).toHaveBeenCalledTimes(2);
    });

    it("is superseded by the form's own submit: its answer is not drawn, and it is not owed", async () => {
        const registry = createOrielDeferredRegistry();
        const wrapper = mountTree(page([planForm("monthly")]), registry);

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        await wrapper.find("form").trigger("submit");

        // Its answer lands after the submit asked to leave, so it is older than
        // the submit and not drawn; then the submit leaves, and nothing is re-sent.
        await answer(0, planForm("annual"));
        registry.responded();
        await settle();

        expect(labels(wrapper)).toEqual(["Plan"]);
        expect(hoisted.post).toHaveBeenCalledTimes(1);
        expect(hoisted.forms[0]!.submitted).toEqual([{ plan: "annual" }]);
    });

    it("holds another form's round trip while the submit is in flight, and sends it after", async () => {
        const registry = createOrielDeferredRegistry();
        const wrapper = mountTree(page([planForm("monthly"), contactForm(true)]), registry);
        let finishSubmit: (() => void) | undefined;

        hoisted.forms[0]!.submit = (options?: { onStart?: () => void; onFinish?: () => void }) => {
            hoisted.forms[0]!.submitted.push("sent");
            options?.onStart?.();
            finishSubmit = () => options?.onFinish?.();
        };

        await wrapper.findAll("form")[0]!.trigger("submit");
        await settle();
        expect(hoisted.forms[0]!.submitted).toEqual(["sent"]);

        await type(wrapper, "Notify", "no");
        await settle();

        // Rule 9: no round trip leaves beside the submit.
        expect(hoisted.post).not.toHaveBeenCalled();

        finishSubmit?.();
        await settle();

        expect(hoisted.post).toHaveBeenCalledTimes(1);
        expect(postBody(0)).toMatchObject({ [REACTIVE_FORM]: "/contact", updated: "notify" });
    });
});

describe("a rebuild the form did not send", () => {
    it("keeps drawing the field the reader revealed, never for a frame without it, and asks for itself once", async () => {
        const wrapper = mountTree(page([planForm("monthly"), { type: "text", props: { content: "Sorted by name" } }]));

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
        await answer(0, planForm("annual"));
        await type(wrapper, "Purchase order", "PO-7");

        // The page is rebuilt around the form, a table sort for instance, and
        // the rebuild serializes the form from its defaults.
        await wrapper.setProps({ node: page([planForm("monthly"), { type: "text", props: { content: "Sorted by budget" } }]) });

        // Read in the same tick the new tree drew: the field never left.
        expect(labels(wrapper)).toEqual(["Plan", "Purchase order"]);
        expect(wrapper.text()).toContain("Sorted by budget");

        await flushPromises();

        expect(hoisted.post).toHaveBeenCalledTimes(2);
        expect(postBody(1)).toMatchObject({ [REACTIVE_FORM]: "/billing", updated: null, state: { plan: "annual", purchase_order: "PO-7" } });
        expect(postOptions(1)).toMatchObject({ only: [FORM_SCOPE_PROP] });

        await answer(1, planForm("annual"));

        const po = wrapper.findAll("label").find((label) => label.text().trim() === "Purchase order")!.attributes("for");

        expect(labels(wrapper)).toEqual(["Plan", "Purchase order"]);
        expect((wrapper.find(`[id="${po}"]`).element as HTMLInputElement).value).toBe("PO-7");
    });

    it("asks for itself once, keeping what it draws meanwhile, when the rebuild changed the form", async () => {
        const wrapper = mountTree(page([planForm("monthly")]));

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
        await answer(0, planForm("annual"));
        await type(wrapper, "Purchase order", "PO-7");

        // The server now draws something new in the form (a note it did not
        // draw before), built from the defaults it holds, not the reader's.
        const note: OrielNode = { type: "text", props: { content: "Prices change on 1 October" } };

        await wrapper.setProps({ node: page([planForm("monthly", [note])]) });

        expect(labels(wrapper)).toEqual(["Plan", "Purchase order"]);

        await flushPromises();

        expect(hoisted.post).toHaveBeenCalledTimes(2);
        expect(postBody(1)).toMatchObject({ [REACTIVE_FORM]: "/billing", updated: null, state: { plan: "annual", purchase_order: "PO-7" } });
        expect(postOptions(1)).toMatchObject({ only: [FORM_SCOPE_PROP] });

        await answer(1, planForm("annual", [note]));

        const po = wrapper.findAll("label").find((label) => label.text().trim() === "Purchase order")!.attributes("for");

        expect(labels(wrapper)).toEqual(["Plan", "Purchase order"]);
        expect(wrapper.text()).toContain("Prices change on 1 October");
        expect((wrapper.find(`[id="${po}"]`).element as HTMLInputElement).value).toBe("PO-7");
    });

    it("is adopted at once, asking nothing, when the reader holds what it draws", async () => {
        // The positive control: without it, "asks for itself" passes just as
        // happily on a form that asks on every rebuild.
        const wrapper = mountTree(page([planForm("monthly"), { type: "text", props: { content: "Sorted by name" } }]));

        await wrapper.setProps({ node: page([planForm("monthly", [{ type: "text-input", props: { name: "note", label: "Note" } }]), { type: "text", props: { content: "Sorted by budget" } }]) });
        await flushPromises();

        expect(hoisted.post).not.toHaveBeenCalled();
        expect(labels(wrapper)).toEqual(["Plan", "Note"]);
    });

    it("is adopted at once when the reader holds a BigInt seed the rebuild draws again", async () => {
        const owner: OrielNode = { type: "hidden", props: { name: "owner_id", default: 9007199254740993n } };
        const wrapper = mountTree(page([planForm("monthly", [owner])]));

        await wrapper.setProps({ node: page([planForm("monthly", [owner, { type: "text-input", props: { name: "note", label: "Note" } }])]) });
        await flushPromises();

        expect(hoisted.post).not.toHaveBeenCalled();
        expect(labels(wrapper)).toEqual(["Plan", "Note"]);
    });

    it("leaves a held submit holding, and sends it whole once the section arrives", async () => {
        const withheld: OrielNode = { type: "section", key: "budget", props: { heading: "Budget", withheld: "visible" } };
        const arrived: OrielNode = {
            type: "section",
            key: "budget",
            props: { heading: "Budget" },
            children: [{ type: "text-input", props: { name: "budget", label: "Budget", default: "1200" } }],
        };
        const wrapper = mountTree(page([planForm("monthly", [withheld])]));

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
        await answer(0, planForm("annual", [withheld]));

        // Pressed before the section arrived: held, and its follow-up asked for.
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        const followUp = hoisted.post.mock.calls.length - 1;

        expect(hoisted.forms[0]!.submitted).toHaveLength(0);
        expect(postOptions(followUp)).toMatchObject({ only: [FORM_SCOPE_PROP], headers: { "X-Oriel-Loaded": "budget" } });

        // A rebuild the form did not send lands mid-hold, built from defaults.
        await wrapper.setProps({ node: page([planForm("monthly", [withheld])]) });
        await flushPromises();

        expect(labels(wrapper)).toContain("Purchase order");
        expect(hoisted.forms[0]!.submitted).toHaveLength(0);

        // The section arrives in the form's own answer; the hold sends once.
        await answer(followUp, planForm("annual", [arrived]));

        expect(hoisted.forms[0]!.submitted).toEqual([{ plan: "annual", purchase_order: "", budget: "1200" }]);
    });
});

/**
 * A deliberately harsher rule than Inertia's. From 3.7 a visit cancels only the
 * async requests aimed at the page being left (`tests/inertiaCancelContract.test.ts`
 * pins that against the real router), so one reactive post no longer cancels
 * another. This double still cancels the request in flight whenever a post
 * starts, so the page's own guarantees (the lane, owed re-evaluations) stay
 * under test whatever a later release does. A cancel after a request finished
 * does nothing. `respond(i)` answers post `i`
 * in Inertia's order: before the update, the page update every reader of the
 * response sees, success, then the finish.
 */
const cancelledPosts = new Set<number>();

function inertiaLikeRouter(registry: OrielDeferredRegistry) {
    const inflight: Array<{ options: VisitOptions; done: boolean }> = [];

    cancelledPosts.clear();

    hoisted.post.mockImplementation((_url: string, _body: unknown, options: VisitOptions) => {
        for (const [index, request] of inflight.entries()) {
            if (!request.done) {
                request.done = true;
                cancelledPosts.add(index);
                request.options.onCancel?.();
                request.options.onFinish?.();
            }
        }

        inflight.push({ options, done: false });
        options.onCancelToken?.({ cancel: () => {} });
        options.onStart?.();
    });

    return async (index: number, node: OrielNode): Promise<void> => {
        const request = inflight[index]!;

        if (request.done) {
            return;
        }

        request.options.onBeforeUpdate?.({ props: { [FORM_SCOPE_PROP]: node } });
        registry.responded();
        await flushPromises();
        request.options.onSuccess?.({ props: { [FORM_SCOPE_PROP]: node } });
        request.done = true;
        request.options.onFinish?.();
        await flushPromises();
        await new Promise((resolve) => setTimeout(resolve, 0));
        await flushPromises();
    };
}

/** Answers every post in order until none is left unanswered, up to a bound. */
async function drain(respond: (index: number, node: OrielNode) => Promise<void>, answerFor: (index: number) => OrielNode, bound = 20): Promise<number> {
    let index = 0;

    while (index < hoisted.post.mock.calls.length && index < bound) {
        await respond(index, answerFor(index));
        index += 1;
    }

    return hoisted.post.mock.calls.length;
}

describe("two forms round-tripping at once (review finding 1)", () => {
    it("never has two of their round trips in flight, so neither cancels the other and nothing loops", async () => {
        const registry = createOrielDeferredRegistry();
        const respond = inertiaLikeRouter(registry);
        const wrapper = mountTree(page([planForm("monthly"), contactForm(true)]), registry);

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
        await type(wrapper, "Notify", "no");
        await flushPromises();

        // The second form waits its turn rather than cancelling the first.
        expect(hoisted.post).toHaveBeenCalledTimes(1);

        const total = await drain(respond, (index) => (postBody(index)[REACTIVE_FORM] === "/billing" ? planForm("annual") : contactForm(false)));

        expect(total).toBe(2);
        expect(labels(wrapper)).toEqual(["Plan", "Purchase order", "Notify"]);
    });

    it("settles after a rebuild both have diverged from, one round trip each", async () => {
        const registry = createOrielDeferredRegistry();
        const respond = inertiaLikeRouter(registry);
        const wrapper = mountTree(page([planForm("monthly"), contactForm(true)]), registry);

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
        await respond(0, planForm("annual"));
        await type(wrapper, "Purchase order", "PO-7");
        await type(wrapper, "Email", "ada@example.com");

        await wrapper.setProps({ node: page([planForm("monthly"), contactForm(true), { type: "text", props: { content: "Sorted" } }]) });
        await flushPromises();

        const total = await drain(respond, (index) => (postBody(index)[REACTIVE_FORM] === "/billing" ? planForm("annual") : contactForm(true)));

        expect(total).toBe(3);
        expect(labels(wrapper)).toEqual(["Plan", "Purchase order", "Notify", "Email"]);
    });

    it("keeps a hook's round trip when a rebuild lands while it is in flight (review finding 3)", async () => {
        const registry = createOrielDeferredRegistry();
        const respond = inertiaLikeRouter(registry);
        const wrapper = mountTree(page([planForm("monthly")]), registry);

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        // Rebuilt before post 0 answered, from defaults the reader has left.
        await wrapper.setProps({ node: page([planForm("monthly"), { type: "text", props: { content: "Sorted" } }]) });
        await flushPromises();

        await drain(respond, () => planForm("annual"));

        const answeredHooks = hoisted.post.mock.calls
            .map((_, index) => index)
            .filter((index) => postBody(index).updated === "plan" && !cancelledPosts.has(index));

        // The hook's round trip was answered, not cancelled by the re-ask.
        expect(answeredHooks.length).toBeGreaterThanOrEqual(1);
        expect(hoisted.post.mock.calls.length).toBeLessThanOrEqual(3);
    });
});

describe("the lane under a round trip that never starts or outlives its form (the review's second pass)", () => {
    it("moves on when a visit is prevented before it starts, so the next round trip still leaves", async () => {
        const registry = createOrielDeferredRegistry();
        const wrapper = mountTree(page([planForm("monthly")]), registry);

        // An inertia:before listener prevents the first visit: router.post
        // returns having fired nothing, not even onFinish.
        hoisted.post.mockImplementationOnce(() => {});

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
        await settle();
        await type(wrapper, "Plan", "monthly");
        await settle();

        expect(hoisted.post).toHaveBeenCalledTimes(2);
    });

    it("draws nothing for a form that has left its position when its answer lands", async () => {
        const withheld: OrielNode = { type: "section", key: "budget", props: { heading: "Budget", withheld: "visible" } };
        const arrived: OrielNode = { type: "section", key: "budget", props: { heading: "Budget" }, children: [{ type: "text-input", props: { name: "budget", label: "Budget" } }] };
        const wrapper = mountTree(page([planForm("monthly", [withheld])]));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        const followUp = hoisted.post.mock.calls.length - 1;

        // An unkeyed notice lands above the form: the form's position is handed
        // the notice and the form is unmounted.
        await wrapper.setProps({ node: page([{ type: "text", props: { content: "Saved" } }, planForm("monthly", [withheld])]) });
        await flushPromises();

        await answer(followUp, planForm("monthly", [arrived]));

        expect(wrapper.text()).toContain("Saved");
        expect(wrapper.findAll("form")).toHaveLength(1);
    });
});

describe("a save-only form", () => {
    it("names itself by its save url, which is what the server names it by", async () => {
        const node: OrielNode = {
            type: "form",
            props: { submitLabel: "Save", reactive: PLAN_URL, save: { url: "/items/ada" } },
            children: [{ type: "text-input", props: { name: "plan", label: "Plan", default: "monthly", live: true } }],
        };
        const wrapper = mountTree(page([node]));

        await type(wrapper, "Plan", "annual");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        expect(postBody(0)).toMatchObject({ [REACTIVE_FORM]: "/items/ada" });
    });
});

describe("a keyless form whose position the tree hands to another node (review finding 2)", () => {
    it("lets the other node draw there rather than holding it, and draws no second form", async () => {
        const wrapper = mountTree(page([planForm("monthly"), contactForm(true)]));

        // An unkeyed node above both, a flash notice after a save for instance:
        // the tree patches by index, so each form's position is handed the node
        // that was above it.
        await wrapper.setProps({ node: page([{ type: "text", props: { content: "Saved" } }, planForm("monthly"), contactForm(true)]) });
        await flushPromises();

        expect(wrapper.findAll("form")).toHaveLength(2);
        expect(labels(wrapper)).toEqual(["Plan", "Notify", "Email"]);
        expect(wrapper.text()).toContain("Saved");
        expect(hoisted.post).not.toHaveBeenCalled();
    });
});

describe("a form a host mounted by hand", () => {
    // The position a host component is drawn at belongs to that component, so a
    // form it mounts inside itself must not take it: drawn there, the form's
    // answer would replace the host's own node.
    it("keeps the envelope transport inside another node's position", async () => {
        const node = planForm("monthly");
        const HostCard = defineComponent({
            setup() {
                return () => h("section", { "data-host-card": "" }, [
                    h(OrielForm, { node, action: "/billing", reactive: PLAN_URL, submitLabel: "Save" }, {
                        default: () => h(OrielNodeRenderer, { node: node.children![0]! }),
                    }),
                ]);
            },
        });
        const registry = createDefaultRegistry({ "host-card": HostCard });
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "host-card" } },
            attachTo: document.body,
            global: { provide: { [registryKey as symbol]: computed(() => registry) } },
        });

        const input = wrapper.find('[data-slot="input"]');

        await input.setValue("annual");
        await input.trigger("input");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        expect(postOptions(0)).toMatchObject({ only: ["envelope"] });
        expect(postBody(0)).toMatchObject({ [REACTIVE_FORM]: "/billing" });
        expect(wrapper.find("[data-host-card]").exists()).toBe(true);

        // Off the lane too, the submit waits for the round trip in flight.
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(hoisted.forms[0]!.submitted).toEqual([]);

        postOptions(0).onFinish?.();
        await flushPromises();

        expect(hoisted.forms[0]!.submitted).toEqual([{ plan: "annual" }]);
    });

    it("sends the loaded set on that envelope transport too, so a section the page holds is not withheld again", async () => {
        const node = planForm("monthly");
        const HostCard = defineComponent({
            setup() {
                return () => h(OrielForm, { node, action: "/billing", reactive: PLAN_URL, submitLabel: "Save" }, {
                    default: () => h(OrielNodeRenderer, { node: node.children![0]! }),
                });
            },
        });
        const registry = createDefaultRegistry({ "host-card": HostCard });
        const deferred = createOrielDeferredRegistry();

        deferred.arrived("budget");

        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "host-card" } },
            attachTo: document.body,
            global: { provide: { [registryKey as symbol]: computed(() => registry), [orielDeferredKey as symbol]: deferred } },
        });

        const input = wrapper.find('[data-slot="input"]');

        await input.setValue("annual");
        await input.trigger("input");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        expect(postOptions(0)).toMatchObject({ only: ["envelope"], headers: { "X-Oriel-Loaded": "budget" } });
    });
});

// v5 runs a repeater's afterStateUpdated() from its add, clone, delete and reorder actions (core
// RepeaterStateHookTest); a live repeater's round trip names the repeater on each.
describe("a repeater's own round trip on add and delete", () => {
    function repeaterForm(flag: Record<string, boolean> = { liveItems: true }): OrielNode {
        const item = (title: string): OrielNode => ({
            type: "repeater-item",
            children: [{ type: "text-input", props: { name: "items.*.title", label: "Title", default: title } }],
        });

        return {
            type: "form",
            props: { action: "/expenses", reactive: PLAN_URL, submitLabel: "Save" },
            children: [
                {
                    type: "repeater",
                    props: { name: "items", label: "Items", ...flag, addActionLabel: "Add item", default: [{ title: "A" }, { title: "B" }], translations: { remove: "Remove item :position" } },
                    slots: { template: [item("")] },
                    children: [item("A"), item("B")],
                },
                { type: "text-input", props: { name: "total", label: "Total" } },
            ],
        };
    }

    it("sends nothing for a repeater with no afterStateUpdated", async () => {
        const wrapper = mountTree(page([repeaterForm({})]));

        await wrapper.findAll("button").find((button) => button.text() === "Add item")!.trigger("click");
        await settle();

        expect(hoisted.post).not.toHaveBeenCalled();
        expect(wrapper.findAll('button[aria-label^="Remove item"]')).toHaveLength(3);
    });

    it("names the repeater when a row is added, and again when one is deleted", async () => {
        const wrapper = mountTree(page([repeaterForm()]));

        await wrapper.findAll("button").find((button) => button.text() === "Add item")!.trigger("click");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));

        expect(postBody(0)).toMatchObject({ updated: "items" });
        expect((postBody(0).state as { items: unknown[] }).items).toHaveLength(3);

        await answer(0, null);
        await wrapper.find('button[aria-label="Remove item 1"]').trigger("click");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(2));

        expect(postBody(1)).toMatchObject({ updated: "items" });
        expect((postBody(1).state as { items: unknown[] }).items).toHaveLength(2);
    });
});

/** OrielReactiveTest "re-scopes the record selector from the kind selector, over one round trip", the renderer half. */
describe("a record selector the kind selector re-scopes", () => {
    function assignment(kind: string | null): OrielNode {
        return {
            type: "form",
            props: { action: "/billing", reactive: PLAN_URL, submitLabel: "Save" },
            children: [
                { type: "text-input", props: { name: "assignable_type", label: "Kind", live: true } },
                {
                    type: "select",
                    props: {
                        name: "assignable_id",
                        label: "Assignee",
                        disabled: kind === null,
                        options: kind === "person" ? [{ value: 1, label: "Ada Lovelace" }] : [],
                    },
                },
            ],
        };
    }

    it("draws the selector disabled until the answer for a kind arrives, then enabled with that kind's records, from one round trip", async () => {
        const wrapper = mountTree(page([assignment(null)]));
        const trigger = () => wrapper.get('[data-oriel-select="assignable_id"]').element as HTMLButtonElement;

        expect(trigger().disabled).toBe(true);
        // The positive control: the kind field beside it is enabled.
        expect((wrapper.findAll("input")[0]!.element as HTMLInputElement).disabled).toBe(false);

        await type(wrapper, "Kind", "person");
        await vi.waitFor(() => expect(hoisted.post).toHaveBeenCalledTimes(1));
        expect(postBody(0)).toMatchObject({ updated: "assignable_type", state: { assignable_type: "person" } });

        await answer(0, assignment("person"));

        expect(hoisted.post).toHaveBeenCalledTimes(1);
        expect(trigger().disabled).toBe(false);
        await wrapper.get('[data-oriel-select="assignable_id"]').trigger("pointerdown", { button: 0, pointerType: "mouse" });
        await flushPromises();
        expect(document.body.textContent).toContain("Ada Lovelace");
    });
});
