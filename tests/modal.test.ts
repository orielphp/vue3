import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// OrielModal owns the prefill fetch. useHttp is spied so the fetch, or its absence, is observable;
// useForm is the shared stub, since the ready branch mounts a real OrielForm.
const hoisted = vi.hoisted(() => ({
    httpGet: vi.fn((_url: string) => Promise.resolve({})),
    forms: [] as unknown[],
    toastError: vi.fn(),
}));

// The failure treatments raise a toast beside the fetch-error state, so the toast surface is
// spied. Only vue-sonner's imperative call is mocked; the toaster's own rendering has its own
// suite.
vi.mock("vue-sonner", () => ({ toast: { error: hoisted.toastError } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        http: {
            getClient: () => ({
                request: ({ url }: { url: string }) =>
                    hoisted.httpGet(url).then((data: unknown) => ({ status: 200, data: JSON.stringify(data), headers: {} })),
            }),
        },
        usePage: () => ({ props: {} }),
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
    };
});

import type { OrielNode } from "@/index";
import OrielForm from "@/components/OrielForm.vue";
import OrielModal from "@/components/OrielModal.vue";
import { DialogContent } from "@/components/ui/dialog";
import { SheetContent } from "@/components/ui/sheet";

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

function editNode(): OrielNode {
    return { type: "action", props: { label: "Edit", action: "/users/7" }, children: [{ type: "text-input", props: { name: "name" } }] };
}

beforeEach(() => {
    hoisted.httpGet.mockClear();
    hoisted.httpGet.mockImplementation(() => Promise.resolve({}));
    hoisted.forms.length = 0;
    hoisted.toastError.mockClear();
});

/** Rejects the way Inertia's client rejects: an error carrying the response. */
function httpFailure(status: number, headers: Record<string, string> = {}): () => Promise<never> {
    return () => Promise.reject({ response: { status, data: JSON.stringify({ message: "no" }), headers } });
}

describe("OrielModal prefill fetch", () => {
    it("makes no request when opened without a prefill url (a create modal opens instantly)", () => {
        mount(OrielModal, { props: { node: editNode(), chrome } });

        expect(hoisted.httpGet).not.toHaveBeenCalled();
    });

    it("fetches the prefill url exactly once on open (an edit modal)", () => {
        mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });

        expect(hoisted.httpGet).toHaveBeenCalledOnce();
        expect(hoisted.httpGet).toHaveBeenCalledWith("/users/7");
    });
});

describe("OrielModal animated close (ADR-0018 unified close amendment)", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("defers the close emit until the exit transition has run, and is idempotent", async () => {
        const wrapper = mount(OrielModal, { props: { node: editNode(), chrome, closing: false } });

        // A server close effect marks this entry closing (the same path a user
        // dismissal takes). The modal must not leave the stack yet: close is
        // deferred so the vendored exit animation can play.
        await wrapper.setProps({ closing: true });
        expect(wrapper.emitted("close")).toBeUndefined();

        // A repeat close for the same modal (a click racing the flashed effect)
        // schedules no second removal.
        await wrapper.setProps({ closing: false });
        await wrapper.setProps({ closing: true });

        vi.advanceTimersByTime(150);
        await nextTick();

        expect(wrapper.emitted("close")).toHaveLength(1);
    });
});

describe("OrielModal prefill failures (ADR-0035 Part B)", () => {
    async function mountFailing(status: number, headers: Record<string, string> = {}) {
        hoisted.httpGet.mockImplementation(httpFailure(status, headers));

        const wrapper = mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
        await flushPromises();
        await nextTick();

        return wrapper;
    }

    it("says the session expired on a 419, and still shows its fetch-error state", async () => {
        await mountFailing(419);

        // Both, deliberately: the form genuinely has no values, so the error state is right, and
        // the toast says which failure it was, so an expired session does not read as a broken
        // endpoint. The dialog is portalled, so the error state is read off the document.
        expect(document.body.textContent).toContain("Could not load.");
        expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("expired"));
    });

    it("says the same on a 401, the status a read actually gets", async () => {
        await mountFailing(401);

        expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("expired"));
    });

    it("says to wait on a 429", async () => {
        await mountFailing(429, { "retry-after": "30" });

        expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("Too many requests"));
    });

    it("closes on a 403, leaving only the refusal toast, where a 500 or a dead network keeps its retry", async () => {
        vi.useFakeTimers();
        // The dialogs are portalled and earlier tests leave theirs behind.
        document.body.innerHTML = "";

        try {
            hoisted.httpGet.mockImplementation(httpFailure(403));

            const refused = mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
            await vi.advanceTimersByTimeAsync(300);

            expect(hoisted.toastError).toHaveBeenCalledWith(expect.stringContaining("not allowed"));
            expect(document.body.textContent).not.toContain("Could not load.");
            expect(refused.emitted("close")).toHaveLength(1);

            // The positive control: the same fetch failing for any other reason leaves the modal
            // open on its retry.
            hoisted.httpGet.mockImplementation(httpFailure(500));

            const failed = mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
            await vi.advanceTimersByTimeAsync(300);

            expect(document.body.textContent).toContain("Could not load.");
            expect(failed.emitted("close")).toBeUndefined();

            hoisted.httpGet.mockImplementation(() => Promise.reject(new Error("Network Error")));

            const offline = mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
            await vi.advanceTimersByTimeAsync(300);

            expect(offline.emitted("close")).toBeUndefined();
        } finally {
            vi.useRealTimers();
        }
    });

    // A 404 on the prefill fetch is the record gone, and a retry could only be told so again. v5
    // opens nothing for an action it cannot resolve (mountAction unmounts it), and a refusal's
    // toast has no counterpart here: a 404 carries no message of its own.
    it("closes on a 404 without a toast, where a 500 keeps its retry", async () => {
        vi.useFakeTimers();
        document.body.innerHTML = "";

        try {
            hoisted.httpGet.mockImplementation(httpFailure(404));

            const gone = mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
            await vi.advanceTimersByTimeAsync(300);

            expect(document.body.textContent).not.toContain("Could not load.");
            expect(gone.emitted("close")).toHaveLength(1);
            expect(hoisted.toastError).not.toHaveBeenCalled();

            hoisted.httpGet.mockImplementation(httpFailure(500));

            const failed = mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
            await vi.advanceTimersByTimeAsync(300);

            expect(document.body.textContent).toContain("Could not load.");
            expect(failed.emitted("close")).toBeUndefined();
        } finally {
            vi.useRealTimers();
        }
    });

    it("stays quiet on a 500 and on a dead network, showing only the fetch-error state", async () => {
        await mountFailing(500);

        expect(document.body.textContent).toContain("Could not load.");
        expect(hoisted.toastError).not.toHaveBeenCalled();

        hoisted.httpGet.mockImplementation(() => Promise.reject(new Error("Network Error")));

        mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
        await flushPromises();
        await nextTick();

        expect(document.body.textContent).toContain("Could not load.");
        expect(hoisted.toastError).not.toHaveBeenCalled();
    });
});

/**
 * The presentation flag, the two dismissal opt-outs, the parent-stack close, and the body and
 * footer slots.
 */
function modalNode(modal: Record<string, unknown>, extra: Partial<OrielNode> = {}): OrielNode {
    return {
        type: "action",
        props: { label: "Edit", action: "/users/7", modal },
        children: [{ type: "text-input", props: { name: "name" } }],
        ...extra,
    };
}

describe("OrielModal presentation and dismissal (ADR-0040 M1)", () => {
    it("mounts the vendored sheet for a slide-over and the dialog otherwise", () => {
        const slideOver = mount(OrielModal, { props: { node: modalNode({ slideOver: true }), chrome } });
        const dialog = mount(OrielModal, { props: { node: modalNode({}), chrome } });

        // The vendored content teleports and reka keeps it out of happy-dom, so no test here
        // asserts modal DOM; the observable contract is which primitive the modal mounted. The
        // painted result is the browser suite's job.
        expect(slideOver.findComponent(SheetContent).exists()).toBe(true);
        expect(slideOver.findComponent(DialogContent).exists()).toBe(false);

        // The positive control: without the flag it is still the dialog.
        expect(dialog.findComponent(DialogContent).exists()).toBe(true);
        expect(dialog.findComponent(SheetContent).exists()).toBe(false);
    });

    it("widens a slide-over at the variant the vendored sheet pins its own width behind", () => {
        const wide = mount(OrielModal, { props: { node: modalNode({ slideOver: true, width: "3xl" }), chrome } });
        const dialog = mount(OrielModal, { props: { node: modalNode({ width: "3xl" }), chrome } });

        // A plain sm:max-w-* loses to the sheet's data-[side=right]:sm:max-w-sm,
        // so the two presentations need two spellings of the same token.
        expect(wide.findComponent(SheetContent).props("class")).toContain("data-[side=right]:sm:max-w-3xl");
        expect(dialog.findComponent(DialogContent).props("class")).toContain("sm:max-w-3xl");
    });

    it("bounds a centred dialog to the viewport and scrolls it, as the full height slide-over already does", () => {
        const dialog = mount(OrielModal, { props: { node: modalNode({}), chrome } });
        const slideOver = mount(OrielModal, { props: { node: modalNode({ slideOver: true }), chrome } });

        expect(dialog.findComponent(DialogContent).props("class")).toContain("max-h-[calc(100dvh-var(--spacing)*8)] overflow-y-auto");
        expect(slideOver.findComponent(SheetContent).props("class")).toContain("overflow-y-auto p-6");
        expect(slideOver.findComponent(SheetContent).props("class")).not.toContain("max-h-[calc(100dvh-var(--spacing)*8)] overflow-y-auto");
    });

    it("prevents an outside click only when the author turned that dismissal off", async () => {
        const guarded = mount(OrielModal, { props: { node: modalNode({ closeByClickingAway: false }), chrome } });
        const open = mount(OrielModal, { props: { node: modalNode({}), chrome } });

        const guardedEvent = new Event("interact-outside", { cancelable: true });
        const openEvent = new Event("interact-outside", { cancelable: true });

        (guarded.vm as unknown as { guardClickAway: (event: Event) => void }).guardClickAway(guardedEvent);
        (open.vm as unknown as { guardClickAway: (event: Event) => void }).guardClickAway(openEvent);

        expect(guardedEvent.defaultPrevented).toBe(true);
        expect(openEvent.defaultPrevented).toBe(false);
    });

    it("prevents Escape only when the author turned that dismissal off", () => {
        const guarded = mount(OrielModal, { props: { node: modalNode({ closeByEscaping: false }), chrome } });
        const open = mount(OrielModal, { props: { node: modalNode({}), chrome } });

        const guardedEvent = new Event("escape-key-down", { cancelable: true });
        const openEvent = new Event("escape-key-down", { cancelable: true });

        (guarded.vm as unknown as { guardEscape: (event: Event) => void }).guardEscape(guardedEvent);
        (open.vm as unknown as { guardEscape: (event: Event) => void }).guardEscape(openEvent);

        expect(guardedEvent.defaultPrevented).toBe(true);
        expect(openEvent.defaultPrevented).toBe(false);
    });

    it("asks the host to clear the whole stack when the action cancels its parents", () => {
        const wrapper = mount(OrielModal, { props: { node: modalNode({ cancelParentActions: true }), chrome } });

        (wrapper.vm as unknown as { onSucceeded: () => void }).onSucceeded();

        expect(wrapper.emitted("closeAll")).toHaveLength(1);
    });

    it("leaves the stack alone on a modal that did not cancel its parents", () => {
        const wrapper = mount(OrielModal, { props: { node: modalNode({}), chrome } });

        (wrapper.vm as unknown as { onSucceeded: () => void }).onSucceeded();

        expect(wrapper.emitted("closeAll")).toBeUndefined();
    });

    it("reports a successful submit to the completed hook", () => {
        const completed = vi.fn();
        const wrapper = mount(OrielModal, { props: { node: modalNode({}), chrome, completed } });

        (wrapper.vm as unknown as { onSucceeded: () => void }).onSucceeded();

        expect(completed).toHaveBeenCalledTimes(1);
    });
});

/**
 * The slot contract at this layer: which node lists the modal reads off the wire, and whether a
 * form is drawn. Where they paint is DOM, which reka teleports out of happy-dom, so order and the
 * footer row are asserted in the browser suite.
 */
describe("OrielModal body and footer slots (ADR-0040 M2, M3)", () => {
    it("reads the three slots off the node", () => {
        const wrapper = mount(OrielModal, {
            props: {
                node: modalNode({}, {
                    slots: {
                        "modal-content": [{ type: "text", props: { content: "Before the form" } }],
                        "modal-content-footer": [{ type: "text", props: { content: "After the form" } }],
                        "modal-footer-actions": [{ type: "action", props: { label: "Save draft", action: "/draft" } }],
                    },
                }),
                chrome,
            },
        });

        const vm = wrapper.vm as unknown as {
            modalContent: OrielNode[];
            modalContentFooter: OrielNode[];
            footerActions: OrielNode[];
            hasForm: boolean;
        };

        expect(vm.modalContent).toHaveLength(1);
        expect(vm.modalContentFooter).toHaveLength(1);
        expect(vm.footerActions).toHaveLength(1);
        expect(vm.hasForm).toBe(true);
    });

    // The chrome members, asserted through the component's resolved state rather than DOM, since
    // reka teleports the dialog out of happy-dom. The painted result is the browser suite's job.
    it("resolves every chrome-tail member from its wire flag, and its default from the absence of one", () => {
        const on = mount(OrielModal, {
            props: {
                node: modalNode({
                    stickyHeader: true,
                    stickyFooter: true,
                    closeButton: false,
                    autofocus: false,
                    submitAction: false,
                    cancelParentActionsOnClose: true,
                }),
                chrome,
            },
        });

        const set = on.vm as unknown as Record<string, boolean>;

        expect(set.stickyHeader).toBe(true);
        expect(set.stickyFooter).toBe(true);
        expect(set.hasCloseButton).toBe(false);
        expect(set.autofocus).toBe(false);
        expect(set.hasSubmitAction).toBe(false);
        expect(set.cancelParentActionsOnClose).toBe(true);

        // Positive control: with no flags, every member resolves to the plain modal's behaviour,
        // the half that would break silently if a key were read with the wrong polarity.
        const off = mount(OrielModal, { props: { node: modalNode({}), chrome } });
        const unset = off.vm as unknown as Record<string, boolean>;

        expect(unset.stickyHeader).toBe(false);
        expect(unset.stickyFooter).toBe(false);
        expect(unset.hasCloseButton).toBe(true);
        expect(unset.autofocus).toBe(true);
        expect(unset.hasSubmitAction).toBe(true);
        expect(unset.cancelParentActionsOnClose).toBe(false);
    });

    // `clickThrough` is the one chrome member that changes another member's resolved value, v5's
    // own behaviour and exactly what a per-flag assertion would miss.
    it("takes dismiss-on-backdrop away with click-through, and leaves Escape alone", () => {
        const through = mount(OrielModal, {
            props: { node: modalNode({ clickThrough: true }), chrome },
        });
        const set = through.vm as unknown as Record<string, boolean>;

        expect(set.clickThrough).toBe(true);
        expect(set.closeByClickingAway).toBe(false);
        // The OTHER dismissal is untouched: a click-through modal still has a
        // keyboard exit, and losing that silently would be the defect.
        expect(set.closeByEscaping).toBe(true);

        // The author's own opt-out still reads as itself rather than being
        // swallowed by the derived one.
        const both = mount(OrielModal, {
            props: { node: modalNode({ clickThrough: true, closeByEscaping: false }), chrome },
        });

        expect((both.vm as unknown as Record<string, boolean>).closeByEscaping).toBe(false);

        // POSITIVE CONTROL: without the flag the backdrop dismisses, so the
        // assertion above is about click-through rather than about the default.
        const plain = mount(OrielModal, { props: { node: modalNode({}), chrome } });
        const unset = plain.vm as unknown as Record<string, boolean>;

        expect(unset.clickThrough).toBe(false);
        expect(unset.closeByClickingAway).toBe(true);
    });

    it("draws no form for a content-only modal", () => {
        const wrapper = mount(OrielModal, {
            props: {
                node: {
                    type: "action",
                    props: { label: "View", modal: { heading: "Ada" } },
                    slots: { "modal-content": [{ type: "text", props: { content: "The first programmer." } }] },
                },
                chrome,
            },
        });

        const vm = wrapper.vm as unknown as { hasForm: boolean; modalContent: OrielNode[] };

        // The suppression and its positive control: no form, but the content
        // that replaces it IS there.
        expect(vm.hasForm).toBe(false);
        expect(vm.modalContent).toHaveLength(1);
    });
});

// The author's raw attribute bags for the modal's card and its backdrop. The dialog is portalled
// to document.body a tick after mount, so its DOM is read off the document.
describe("OrielModal author attribute bag (ADR-0085)", () => {
    afterEach(() => {
        document.body
            .querySelectorAll('[data-slot="dialog-content"], [data-slot="sheet-content"], [data-slot="dialog-overlay"], [data-slot="sheet-overlay"]')
            .forEach((node) => node.remove());
    });

    it("reaches the dialog's own window element", async () => {
        mount(OrielModal, { props: { node: modalNode({ windowAttributes: { "data-testid": "w1", "data-analytics-id": "modal.open" } }), chrome } });
        await nextTick();

        const el = document.body.querySelector('[data-testid="w1"]');
        expect(el?.getAttribute("data-slot")).toBe("dialog-content");
        expect(el?.getAttribute("data-analytics-id")).toBe("modal.open");
    });

    it("reaches the sheet's own window element for a slide-over", async () => {
        mount(OrielModal, { props: { node: modalNode({ slideOver: true, windowAttributes: { "data-testid": "w2" } }), chrome } });
        await nextTick();

        expect(document.body.querySelector('[data-testid="w2"]')?.getAttribute("data-slot")).toBe("sheet-content");
    });

    it("merges an author class with the window's own width and shadow classes", async () => {
        mount(OrielModal, { props: { node: modalNode({ windowAttributes: { class: "author-flag-w3" } }), chrome } });
        await nextTick();

        const el = document.body.querySelector(".author-flag-w3");
        expect(el).not.toBeNull();
        expect(el?.className).toContain("shadow-lg");
    });

    // The collision rule (fields/OrielFieldFrame.vue): the author's key wins, because
    // windowAttributes is v-bound last, so an author can turn off the click-through marker
    // OrielModal set.
    it("wins a collision against the component's own click-through marker", async () => {
        mount(OrielModal, {
            props: { node: modalNode({ clickThrough: true, windowAttributes: { "data-testid": "w4", "data-oriel-click-through": "author-value" } }), chrome },
        });
        await nextTick();

        expect(document.body.querySelector('[data-testid="w4"]')?.getAttribute("data-oriel-click-through")).toBe("author-value");
    });

    // windowAttributes and overlayAttributes are two separate bags that must
    // never land on one element: each reaches only its own, in both
    // presentations. overlayAttributes is forwarded by the vendored
    // DialogContent/SheetContent's own "oriel edit" prop bridge
    // onto their DialogOverlay/SheetOverlay.
    it("reaches the overlay in the dialog, and keeps the two bags apart", async () => {
        mount(OrielModal, {
            props: { node: modalNode({ windowAttributes: { "data-testid": "w5" }, overlayAttributes: { "data-testid": "o5" } }), chrome },
        });
        await nextTick();

        expect(document.body.querySelector('[data-testid="w5"]')?.getAttribute("data-slot")).toBe("dialog-content");
        expect(document.body.querySelector('[data-testid="o5"]')?.getAttribute("data-slot")).toBe("dialog-overlay");
        // Neither key crossed to the other element.
        expect(document.body.querySelector('[data-testid="w5"]')?.getAttribute("data-slot")).not.toBe("dialog-overlay");
        expect(document.body.querySelector('[data-testid="o5"]')?.getAttribute("data-slot")).not.toBe("dialog-content");
    });

    it("reaches the overlay in the slide-over too, and keeps the two bags apart", async () => {
        mount(OrielModal, {
            props: { node: modalNode({ slideOver: true, windowAttributes: { "data-testid": "w6" }, overlayAttributes: { "data-testid": "o6" } }), chrome },
        });
        await nextTick();

        expect(document.body.querySelector('[data-testid="w6"]')?.getAttribute("data-slot")).toBe("sheet-content");
        expect(document.body.querySelector('[data-testid="o6"]')?.getAttribute("data-slot")).toBe("sheet-overlay");
    });

    // As in v5, not a bug: reka gates the overlay element on the dialog root's `modal` flag, so
    // click-through removes it and overlayAttributes has nothing to land on.
    it("applies overlayAttributes to nothing under click-through, deliberately", async () => {
        mount(OrielModal, {
            props: { node: modalNode({ clickThrough: true, windowAttributes: { "data-testid": "w7" }, overlayAttributes: { "data-testid": "o7" } }), chrome },
        });
        await nextTick();

        expect(document.body.querySelector('[data-testid="w7"]')).not.toBeNull();
        expect(document.body.querySelector('[data-testid="o7"]')).toBeNull();
        expect(document.body.querySelector('[data-slot="dialog-overlay"]')).toBeNull();
    });

    it("changes nothing when the node carries no windowAttributes bag", async () => {
        const first = mount(OrielModal, { props: { node: modalNode({}), chrome } });
        await nextTick();
        const without = document.body.querySelector('[data-slot="dialog-content"]')?.outerHTML;
        // Unmounted, not just removed from the DOM: a layer opened over another lacks the first one's pointer-events style.
        first.unmount();

        mount(OrielModal, { props: { node: modalNode({ windowAttributes: {} }), chrome } });
        await nextTick();
        const withEmptyBag = document.body.querySelector('[data-slot="dialog-content"]')?.outerHTML;

        expect(without).toBeDefined();
        expect(without).toBe(withEmptyBag);
    });
});
describe("OrielModal autofocus on a select", () => {
    // v5 focuses a create modal's first field and opens nothing; a searchable select that opened
    // its list on that focus covered the fields below it.
    it("focuses a first searchable select without opening its list, which a click still opens", async () => {
        const node: OrielNode = {
            type: "action",
            props: { label: "Create", action: "/payments" },
            children: [
                { type: "select", props: { name: "method", searchable: true, options: [{ value: "card", label: "Card" }, { value: "cash", label: "Cash" }] } },
                { type: "text-input", props: { name: "amount" } },
            ],
        };
        const wrapper = mount(OrielModal, { props: { node, chrome }, attachTo: document.body });
        await flushPromises();
        await nextTick();

        const input = document.querySelector<HTMLInputElement>('[data-oriel-select="method"] input');

        expect(document.activeElement).toBe(input);
        expect(input?.getAttribute("aria-expanded")).toBe("false");

        input?.click();
        await nextTick();

        expect(input?.getAttribute("aria-expanded")).toBe("true");

        wrapper.unmount();
    });

    it("focuses a first tags input with suggestions without opening its list", async () => {
        const node: OrielNode = {
            type: "action",
            props: { label: "Create", action: "/posts" },
            children: [
                { type: "tags-input", props: { name: "tags", suggestions: ["PHP", "Vue"] } },
                { type: "text-input", props: { name: "title" } },
            ],
        };
        const wrapper = mount(OrielModal, { props: { node, chrome }, attachTo: document.body });
        await flushPromises();
        await nextTick();

        const input = document.activeElement as HTMLInputElement | null;

        expect(input?.tagName).toBe("INPUT");
        expect(input?.getAttribute("aria-expanded")).toBe("false");

        wrapper.unmount();
    });
});

describe("OrielModal prefill answer shape", () => {
    async function prefilledWith(answer: unknown) {
        hoisted.httpGet.mockImplementation(() => Promise.resolve(answer as Record<string, never>));

        const wrapper = mount(OrielModal, { props: { node: editNode(), prefillUrl: "/users/7", chrome } });
        await flushPromises();
        await nextTick();

        return wrapper.findComponent(OrielForm);
    }

    it("seeds the form from a keyed object (positive control)", async () => {
        const form = await prefilledWith({ name: "Ada" });

        expect(form.exists()).toBe(true);
        expect(form.props("prefill")).toEqual({ name: "Ada" });
    });

    it.each([
        ["an array", ["Ada"]],
        ["a string", "Ada"],
        ["a number", 7],
        ["null", null],
    ])("opens the form empty and ready when the answer is %s", async (_shape, answer) => {
        const form = await prefilledWith(answer);

        expect(form.exists()).toBe(true);
        expect(form.props("prefill")).toEqual({});
        expect(document.body.textContent).not.toContain("Could not load.");
    });
});
