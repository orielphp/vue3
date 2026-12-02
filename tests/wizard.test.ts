import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";

/**
 * The Inertia form is stubbed rather than driven, because what this suite pins is the request the
 * step gate makes: the header list a step sends, and which of the three outcomes moves the wizard.
 * A DOM-only assertion would pass on a gate that sent every field in the form.
 */
const validateCalls: Array<Record<string, unknown>> = [];
let outcome: "valid" | "invalid" | "unavailable" = "valid";
// Reactive, because the reveal contract is a watcher over the error bag and a
// plain object would never trigger it (Inertia's own errors object is reactive).
const errors: Record<string, string> = reactive({});

// Reactive so a test can flip `processing` and see the submit follow it.
const formStub = reactive({
    processing: false,
    errors,
    transform: () => formStub,
    // A step's fields that arrive after setup register their seeds here.
    defaults: () => formStub,
    setValidationTimeout: () => formStub,
    validate: (config: Record<string, unknown>) => {
        validateCalls.push(config);

        if (outcome === "valid") {
            (config.onPrecognitionSuccess as () => void)();
        } else if (outcome === "invalid") {
            (config.onValidationError as () => void)();
        }

        // onFinish always runs, in a `finally`, and always after whichever
        // handler ran: that ordering is what lets the third outcome be detected
        // as "neither of the first two fired".
        (config.onFinish as () => void)();

        return formStub;
    },
    post: vi.fn(),
});

vi.mock("@inertiajs/vue3", () => ({
    useForm: () => formStub,
    router: { visit: vi.fn(), get: vi.fn() },
    // The form resolves the shared failure messages in setup, so a form mounted outside a real
    // Inertia page still needs a page object (orielErrorMessages falls back to the English
    // defaults when the bag is absent).
    usePage: () => ({ props: {} }),
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielModal from "@/components/OrielModal.vue";

const TRANSLATIONS = {
    next: "Next",
    previous: "Back",
    hasErrors: "Contains errors",
    stepProgress: "Step :current of :total",
    unavailable: "That step could not be checked just now. Try again.",
    cancel: "Cancel",
};

function wizardNode(props: Record<string, unknown> = {}, steps?: OrielNode[]): OrielNode {
    return {
        type: "wizard",
        props: { translations: TRANSLATIONS, ...props },
        children: steps ?? [
            {
                type: "step",
                key: "details",
                props: { label: "Details" },
                children: [
                    { type: "text-input", props: { name: "name", label: "Name" } },
                    { type: "tags-input", props: { name: "invites", label: "Invites" } },
                ],
            },
            {
                type: "step",
                key: "plan",
                props: { label: "Plan", description: "Pick one." },
                children: [{ type: "text-input", props: { name: "seats", label: "Seats" } }],
            },
        ],
    };
}

function formWithWizard(wizardProps: Record<string, unknown> = {}, steps?: OrielNode[]): OrielNode {
    return {
        type: "form",
        props: { action: "/projects", submitLabel: "Create project" },
        children: [wizardNode(wizardProps, steps)],
    };
}

beforeEach(() => {
    validateCalls.length = 0;
    outcome = "valid";

    for (const key of Object.keys(errors)) {
        delete errors[key];
    }

    formStub.processing = false;
    window.history.replaceState({}, "", "/projects");
});

describe("the step gate's request (rule 9)", () => {
    it("sends only this step's field names and their name.* wildcards", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");

        expect(validateCalls).toHaveLength(1);
        // Both patterns per field, because the server matches each RULE KEY with
        // an anchored regex: "invites" never reaches the rule key "invites.*".
        expect(validateCalls[0]?.only).toEqual(["name", "name.*", "invites", "invites.*"]);
        // The positive control for the scoping: the LATER step's field is absent,
        // which is what stops an untouched step two from blocking step one.
        expect(validateCalls[0]?.only).not.toContain("seats");
    });

    it("advances only when the request came back 204", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        expect(wrapper.get('[data-oriel-wizard-step="details"]').attributes("aria-current")).toBe("step");

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(wrapper.get('[data-oriel-wizard-step="plan"]').attributes("aria-current")).toBe("step");
    });

    it("stays on the step when the request came back 422", async () => {
        outcome = "invalid";
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(wrapper.get('[data-oriel-wizard-step="details"]').attributes("aria-current")).toBe("step");
        expect(wrapper.find('[data-slot="wizard-unavailable"]').exists()).toBe(false);
    });

    it("says so, and does not advance, when the request was neither", async () => {
        // A 419, a 429, or a dropped connection: the precognition client's status
        // map covers 401/403/404/409/422/423 only, so none of them reaches either
        // handler, and a silent no-op button is the failure mode being avoided.
        outcome = "unavailable";
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(wrapper.get('[data-oriel-wizard-step="details"]').attributes("aria-current")).toBe("step");
        expect(wrapper.get('[data-slot="wizard-unavailable"]').text()).toBe(TRANSLATIONS.unavailable);
    });

    it("makes no request at all where there is no gate", async () => {
        // Outside a form, and again under skippable(true), as v5's own flag does: it wraps the
        // whole validation block, gate included.
        const bare = mount(OrielNodeRenderer, { props: { node: wizardNode() } });
        await bare.get('[data-slot="wizard-next"]').trigger("click");

        const skippable = mount(OrielNodeRenderer, { props: { node: formWithWizard({ skippable: true }) } });
        await skippable.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(validateCalls).toHaveLength(0);
        expect(bare.get('[data-oriel-wizard-step="plan"]').attributes("aria-current")).toBe("step");
        expect(skippable.get('[data-oriel-wizard-step="plan"]').attributes("aria-current")).toBe("step");
    });
});

describe("walking the steps", () => {
    it("goes back without a request, and forward again with one", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();
        expect(validateCalls).toHaveLength(1);

        await wrapper.get('[data-slot="wizard-previous"]').trigger("click");
        await nextTick();

        expect(wrapper.get('[data-oriel-wizard-step="details"]').attributes("aria-current")).toBe("step");
        expect(validateCalls).toHaveLength(1);
    });

    it("draws no back control on the first step and no next on the last", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        expect(wrapper.find('[data-slot="wizard-previous"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="wizard-next"]').exists()).toBe(true);

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(wrapper.find('[data-slot="wizard-previous"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="wizard-next"]').exists()).toBe(false);
    });

    it("keeps a step reachable once reached, even after stepping back", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        expect(wrapper.get('[data-oriel-wizard-step="plan"]').attributes("disabled")).toBeDefined();

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();
        await wrapper.get('[data-slot="wizard-previous"]').trigger("click");
        await nextTick();

        // Reached once, so its marker stays clickable: v5's isStepAccessible rule
        // expressed as the furthest point reached rather than as the current one.
        expect(wrapper.get('[data-oriel-wizard-step="plan"]').attributes("disabled")).toBeUndefined();
    });

    it("opens on startOnStep and reproduces the step from the query string", async () => {
        const started = mount(OrielNodeRenderer, { props: { node: formWithWizard({ startOnStep: 2 }) } });
        expect(started.get('[data-oriel-wizard-step="plan"]').attributes("aria-current")).toBe("step");

        window.history.replaceState({}, "", "/projects?phase=plan");
        const fromUrl = mount(OrielNodeRenderer, { props: { node: formWithWizard({ stepQueryStringKey: "phase" }) } });
        expect(fromUrl.get('[data-oriel-wizard-step="plan"]').attributes("aria-current")).toBe("step");

        // A step the wire does not declare falls back rather than opening nothing.
        window.history.replaceState({}, "", "/projects?phase=nonsense");
        const stale = mount(OrielNodeRenderer, { props: { node: formWithWizard({ stepQueryStringKey: "phase" }) } });
        expect(stale.get('[data-oriel-wizard-step="details"]').attributes("aria-current")).toBe("step");
    });

    // Inertia keeps the page object, remembered state and scroll regions in history.state.
    it("keeps Inertia's history state when it writes the step", async () => {
        const inertia = { page: { component: "Create", url: "/projects" }, rememberedState: { draft: "x" } };
        window.history.replaceState(inertia, "", "/projects");
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard({ stepQueryStringKey: "phase" }) } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(new URL(window.location.href).searchParams.get("phase")).toBe("plan");
        expect(window.history.state).toEqual(inertia);
    });

    it("writes the step into the query string without a history entry", async () => {
        const before = window.history.length;
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard({ stepQueryStringKey: "phase" }) } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(new URL(window.location.href).searchParams.get("phase")).toBe("plan");
        expect(window.history.length).toBe(before);
    });
});

describe("the reveal contract (ADR-0032 T2, extended)", () => {
    it("navigates back to the earliest step carrying an error", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();
        expect(wrapper.get('[data-oriel-wizard-step="plan"]').attributes("aria-current")).toBe("step");

        // The real submit ran every rule and named a field two steps back. A
        // marked-but-not-shown step would be unfindable in a one-step-at-a-time
        // widget, so revealing NAVIGATES.
        errors.name = "The name has already been taken.";
        await nextTick();
        await nextTick();

        expect(wrapper.get('[data-oriel-wizard-step="details"]').attributes("aria-current")).toBe("step");
    });

    it("marks the erroring step with an icon and accessible text, not colour alone", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        expect(wrapper.find("[data-oriel-wizard-step-error]").exists()).toBe(false);

        errors["invites.0"] = "Not an email address.";
        await nextTick();

        // A dotted child key counts, because errorsFor() folds children under their field and the
        // composable asks per collected name.
        const marker = wrapper.find("[data-oriel-wizard-step-error]");
        expect(marker.exists()).toBe(true);

        const button = wrapper.get('[data-oriel-wizard-step="details"]');
        const describedBy = button.attributes("aria-describedby");
        expect(describedBy).toBeDefined();
        expect(wrapper.find(`#${describedBy}`).text()).toBe(TRANSLATIONS.hasErrors);
    });
});

describe("the stepper's markup and ARIA", () => {
    it("is an ordered list of buttons carrying aria-current, not a tablist", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard({ label: "Create a project" }) } });

        const list = wrapper.get('[data-slot="wizard-steps"]');
        expect(list.element.tagName).toBe("OL");
        expect(list.attributes("role")).toBe("list");
        expect(list.attributes("aria-label")).toBe("Create a project");
        expect(wrapper.find('[role="tablist"]').exists()).toBe(false);
        expect(wrapper.find('[role="tab"]').exists()).toBe(false);

        // A panel is a named group, as in v5: its own step panel is role="group" named by
        // aria-labelledby. tabpanel exists in v5 only on a tab, where there is a real tablist to
        // own it.
        const panel = wrapper.get('[data-oriel-wizard-panel="details"]');
        expect(panel.attributes("role")).toBe("group");
        expect(panel.attributes("aria-labelledby")).toBe(wrapper.get('[data-oriel-wizard-step="details"]').attributes("id"));
        expect(wrapper.find('[role="tabpanel"]').exists()).toBe(false);
    });

    // The member is one flag, and its cost is the panel's name: the button naming it lives inside
    // the strip, so a bare removal would leave a dangling idref axe reads as needs-review.
    // Asserted as a trio, with the shown case above as the positive control that the strip is
    // normally there.
    it("removes the strip under hiddenHeader and moves the panel's name onto itself", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: formWithWizard({ label: "Create a project", hiddenHeader: true }) },
        });

        expect(wrapper.find('[data-slot="wizard-steps"]').exists()).toBe(false);
        expect(wrapper.findAll("[data-oriel-wizard-step]")).toHaveLength(0);

        const panel = wrapper.get('[data-oriel-wizard-panel="details"]');
        expect(panel.attributes("aria-labelledby")).toBeUndefined();
        expect(panel.attributes("aria-label")).toBe("Details");
        expect(panel.attributes("role")).toBe("group");

        // The panels themselves survive: this hides the progress affordance, not
        // the wizard.
        expect(wrapper.findAll("[data-oriel-wizard-panel]")).toHaveLength(2);
        expect(wrapper.find('[data-slot="wizard-next"]').exists()).toBe(true);
    });

    // The flag hides the word, not the name, so the assertion that matters is that the button
    // still reads its label after the pixels go. The unflagged sibling step is the positive
    // control.
    it("takes a step's label out of the picture without taking its name", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: formWithWizard({}, [
                    {
                        type: "step",
                        key: "details",
                        props: { label: "Details", hiddenLabel: true, icon: "circle-check" },
                        children: [{ type: "text-input", props: { name: "name", label: "Name" } }],
                    },
                    {
                        type: "step",
                        key: "plan",
                        props: { label: "Plan" },
                        children: [{ type: "text-input", props: { name: "seats", label: "Seats" } }],
                    },
                ]),
            },
        });

        const hidden = wrapper.get('[data-oriel-wizard-step="details"]');
        const shown = wrapper.get('[data-oriel-wizard-step="plan"]');

        // The word is still in the accessible name of the button, which is what
        // the panel's aria-labelledby resolves to.
        expect(hidden.text()).toContain("Details");
        expect(hidden.get("span.sr-only").text()).toBe("Details");
        expect(shown.find("span.sr-only").text()).not.toBe("Plan");
        expect(wrapper.get('[data-oriel-wizard-panel="details"]').attributes("aria-labelledby")).toBe(hidden.attributes("id"));
    });

    it("announces each step's position, since the visual ordinal is hidden", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        expect(wrapper.get('[data-oriel-wizard-step="details"]').text()).toContain("Step 1 of 2");
        expect(wrapper.get('[data-oriel-wizard-step="plan"]').text()).toContain("Step 2 of 2");
    });

    it("conceals rather than unmounts, so a later step's fields stay in the DOM", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        const panels = wrapper.findAll("[data-oriel-wizard-panel]");
        expect(panels).toHaveLength(2);
        expect((panels[0]?.element as HTMLElement).style.display).toBe("");
        // display:none also takes the concealed step's fields out of the tab
        // order, so the reader cannot land inside a step they cannot see.
        expect((panels[1]?.element as HTMLElement).style.display).toBe("none");
        expect(wrapper.text()).toContain("Seats");
    });
});

describe("the footer's submit ownership (S1)", () => {
    it("draws the form's submit on the last step and nowhere else", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        expect(wrapper.find('[data-slot="wizard-submit"]').exists()).toBe(false);
        // The form drew none of its own, because the wizard is its whole body.
        expect(wrapper.findAll('button[type="submit"]')).toHaveLength(0);

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(wrapper.get('[data-slot="wizard-submit"]').text()).toBe("Create project");
    });

    it("disables the wizard's submit and shows a spinner while the form is submitting", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard() } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();
        expect(wrapper.get('[data-slot="wizard-submit"]').attributes("disabled")).toBeUndefined();

        formStub.processing = true;
        await nextTick();

        expect(wrapper.get('[data-slot="wizard-submit"]').attributes("disabled")).toBeDefined();
        expect(wrapper.get('[data-slot="wizard-submit"]').find("svg.animate-spin").exists()).toBe(true);

        formStub.processing = false;
    });

    it("leaves the form's own submit alone when the wizard is not the whole body", async () => {
        const node: OrielNode = {
            type: "form",
            props: { action: "/projects", submitLabel: "Create project" },
            children: [{ type: "text-input", props: { name: "title", label: "Title" } }, wizardNode()],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(wrapper.find('[data-slot="wizard-submit"]').exists()).toBe(false);
        expect(wrapper.get('form > div > button[type="submit"]').text()).toBe("Create project");
    });

    it("honours a customised control's label and colour", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: formWithWizard({
                    nextAction: { label: "Continue", color: "info" },
                    previousAction: { label: "Go back" },
                }),
            },
        });

        expect(wrapper.get('[data-slot="wizard-next"]').text()).toBe("Continue");
    });
});

/*
 * The other half of the ownership rule: v5 makes the last step's primary control "the
 * enclosing Form's submit label, OR THE MODAL'S". The modal half is the live case that makes
 * a `Wizard::submitLabel()` a third spelling of a button that already has two, so it is
 * asserted.
 */
describe("the wizard's own label setters (ADR-0087)", () => {
    it("shadows the enclosing FORM's submit label", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: formWithWizard({ submitLabel: "Finish" }) },
        });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        // The form still says "Create project"; the wizard's word is the one on
        // the button, which is the whole precedence claim.
        expect(wrapper.get('[data-slot="wizard-submit"]').text()).toBe("Finish");
    });

    it("shadows the MODAL's submit label too, which is the other enclosure", async () => {
        const wrapper = mount(OrielModal, {
            props: {
                node: {
                    type: "action",
                    props: { label: "Set up", action: "/projects", modal: { submitLabel: "Finish setup" } },
                    children: [wizardNode({ submitLabel: "Create it" })],
                },
                chrome: { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" },
            },
            attachTo: document.body,
        });

        await nextTick();
        (document.body.querySelector('[data-slot="wizard-next"]') as HTMLElement | null)?.click();
        await nextTick();

        expect(document.body.querySelector('[data-slot="wizard-submit"]')?.textContent?.trim()).toBe("Create it");
        wrapper.unmount();
    });

    it("draws a first-step cancel in a modal, and dismisses rather than submitting", async () => {
        const wrapper = mount(OrielModal, {
            props: {
                node: {
                    type: "action",
                    props: { label: "Set up", action: "/projects", modal: {} },
                    children: [wizardNode({ cancelLabel: "Not now" })],
                },
                chrome: { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" },
            },
            attachTo: document.body,
        });

        await nextTick();

        const cancel = document.body.querySelector('[data-slot="wizard-cancel"]') as HTMLButtonElement | null;
        expect(cancel?.textContent?.trim()).toBe("Not now");
        // type="button", or a click would post the half-filled wizard.
        expect(cancel?.getAttribute("type")).toBe("button");

        // Past the first step it is gone, because Back is the way out by then.
        (document.body.querySelector('[data-slot="wizard-next"]') as HTMLElement | null)?.click();
        await nextTick();
        expect(document.body.querySelector('[data-slot="wizard-cancel"]')).toBeNull();

        expect(formStub.post).not.toHaveBeenCalled();
        wrapper.unmount();
    });

    it("draws no cancel outside a modal, because a page form has nothing to dismiss", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: formWithWizard({ cancelLabel: "Not now" }) },
        });

        expect(wrapper.find('[data-slot="wizard-cancel"]').exists()).toBe(false);
    });

    // The cancel requires only the modal; the word is the node's own chrome when nobody named one.
    it("draws the cancel in a modal even when no author named the word", async () => {
        const wrapper = mount(OrielModal, {
            props: {
                node: {
                    type: "action",
                    props: { label: "Set up", action: "/projects", modal: {} },
                    children: [wizardNode()],
                },
                chrome: { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" },
            },
            attachTo: document.body,
        });

        await nextTick();

        const cancel = document.body.querySelector('[data-slot="wizard-cancel"]') as HTMLButtonElement | null;
        expect(cancel).not.toBeNull();
        expect(cancel?.textContent?.trim()).toBe("Cancel");
        expect(cancel?.getAttribute("type")).toBe("button");

        wrapper.unmount();
    });
});

describe("the footer's submit ownership, in modal context", () => {
    it("draws the MODAL's submit label on the last step", async () => {
        const wrapper = mount(OrielModal, {
            props: {
                node: {
                    type: "action",
                    props: { label: "Set up", action: "/projects", modal: { submitLabel: "Finish setup" } },
                    children: [wizardNode()],
                },
                chrome: { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" },
            },
            attachTo: document.body,
        });

        await nextTick();

        // The dialog teleports, so the wizard lives in document.body; querying the wrapper finds
        // only the teleport anchor, which would fail on the selector rather than the claim.
        const next = document.body.querySelector('[data-slot="wizard-next"]') as HTMLElement | null;
        expect(next).not.toBeNull();
        next?.click();
        await nextTick();

        expect(document.body.querySelector('[data-slot="wizard-submit"]')?.textContent?.trim()).toBe("Finish setup");
        wrapper.unmount();
    });
});

describe("a deferred step (ADR-0120)", () => {
    const account: OrielNode = {
        type: "step",
        key: "account",
        props: { label: "Account" },
        children: [{ type: "text-input", props: { name: "email", label: "Email" } }],
    };
    const billing = (withheld: boolean): OrielNode => ({
        type: "step",
        key: "billing",
        props: { label: "Billing", ...(withheld ? { withheld: "visible" } : {}) },
        ...(withheld ? {} : { children: [{ type: "text-input", props: { name: "card", label: "Card" } }] }),
    });
    const confirm: OrielNode = {
        type: "step",
        key: "confirm",
        props: { label: "Confirm" },
        children: [{ type: "text-input", props: { name: "note", label: "Note" } }],
    };

    beforeEach(() => {
        vi.stubGlobal(
            "IntersectionObserver",
            class {
                observe(): void {}
                disconnect(): void {}
            },
        );
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const panel = (wrapper: ReturnType<typeof mount>, id: string) => wrapper.get(`[data-oriel-wizard-panel="${id}"]`);

    it("draws the placeholder in a withheld step's panel and its fields once the step arrives", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard({}, [account, billing(true), confirm]) } });

        expect(panel(wrapper, "billing").find("[data-oriel-withheld]").exists()).toBe(true);
        expect(panel(wrapper, "billing").find("input").exists()).toBe(false);
        // The positive control: a step that is not withheld draws its fields and no placeholder.
        expect(panel(wrapper, "account").find("[data-oriel-withheld]").exists()).toBe(false);
        expect(panel(wrapper, "account").find("input").exists()).toBe(true);

        await wrapper.setProps({ node: formWithWizard({}, [account, billing(false), confirm]) });

        expect(panel(wrapper, "billing").find("[data-oriel-withheld]").exists()).toBe(false);
        expect(panel(wrapper, "billing").find("input").exists()).toBe(true);
    });

    it("holds Next while the step the reader is on is still withheld, and validates its fields once it arrives", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard({ startOnStep: 2 }, [account, billing(true), confirm]) } });
        const next = () => wrapper.get('[data-slot="wizard-next"]');

        expect(wrapper.get('[data-oriel-wizard-step="billing"]').attributes("aria-current")).toBe("step");
        expect(next().attributes("disabled")).toBeDefined();

        await next().trigger("click");
        expect(validateCalls).toHaveLength(0);
        expect(wrapper.get('[data-oriel-wizard-step="billing"]').attributes("aria-current")).toBe("step");

        await wrapper.setProps({ node: formWithWizard({ startOnStep: 2 }, [account, billing(false), confirm]) });

        expect(next().attributes("disabled")).toBeUndefined();

        await next().trigger("click");
        await nextTick();

        expect(validateCalls).toHaveLength(1);
        expect(validateCalls[0]?.only).toEqual(["card", "card.*"]);
        expect(wrapper.get('[data-oriel-wizard-step="confirm"]').attributes("aria-current")).toBe("step");
    });

    it("holds nothing where there is no gate, since nothing is validated to be missed", async () => {
        const skippable = mount(OrielNodeRenderer, { props: { node: formWithWizard({ startOnStep: 2, skippable: true }, [account, billing(true), confirm]) } });
        const bare = mount(OrielNodeRenderer, { props: { node: wizardNode({ startOnStep: 2 }, [account, billing(true), confirm]) } });

        expect(skippable.get('[data-slot="wizard-next"]').attributes("disabled")).toBeUndefined();
        expect(bare.get('[data-slot="wizard-next"]').attributes("disabled")).toBeUndefined();

        await skippable.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(skippable.get('[data-oriel-wizard-step="confirm"]').attributes("aria-current")).toBe("step");
    });

    it("does not hold Next for a later step that is withheld", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard({}, [account, billing(true), confirm]) } });

        expect(wrapper.get('[data-slot="wizard-next"]').attributes("disabled")).toBeUndefined();

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(validateCalls[0]?.only).toEqual(["email", "email.*"]);
        expect(wrapper.get('[data-oriel-wizard-step="billing"]').attributes("aria-current")).toBe("step");
    });

    it("reveals an error on a step that arrives already failing, and marks its step", async () => {
        errors.card = "The card is required.";
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard({ skippable: true }, [account, billing(true), confirm]) } });

        expect(wrapper.get('[data-oriel-wizard-step="account"]').attributes("aria-current")).toBe("step");
        expect(wrapper.find("[data-oriel-wizard-step-error]").exists()).toBe(false);

        await wrapper.setProps({ node: formWithWizard({ skippable: true }, [account, billing(false), confirm]) });
        await nextTick();

        expect(wrapper.get('[data-oriel-wizard-step="billing"]').attributes("aria-current")).toBe("step");
        expect(wrapper.get('[data-oriel-wizard-step="billing"]').find("[data-oriel-wizard-step-error]").exists()).toBe(true);
    });
});

/** The playground's wizard: a People step whose repeater rows are named tasks.0.name. */
function repeaterSteps(): OrielNode[] {
    const row = (index: string): OrielNode => ({
        type: "repeater-item",
        children: [{ type: "text-input", props: { name: `tasks.${index}.name`, label: "Task", placeholder: "Name the task" } }],
    });

    return [
        { type: "step", key: "details", props: { label: "Details" }, children: [{ type: "text-input", props: { name: "name", label: "Name" } }] },
        {
            type: "step",
            key: "people",
            props: { label: "People" },
            children: [{
                type: "repeater",
                props: { name: "tasks", label: "Tasks", addActionLabel: "Add task", translations: { remove: "Remove item :position", add_first: "No tasks yet." } },
                children: [row("0")],
                slots: { template: [row("*")] },
            }],
        },
        { type: "step", key: "review", props: { label: "Review" }, children: [{ type: "text-input", props: { name: "owner", label: "Owner" } }] },
    ];
}

describe("a step holding a repeater", () => {
    async function onPeople() {
        const wrapper = mount(OrielNodeRenderer, { props: { node: formWithWizard({}, repeaterSteps()) } });

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();
        expect(wrapper.get('[data-oriel-wizard-step="people"]').attributes("aria-current")).toBe("step");
        validateCalls.length = 0;

        return wrapper;
    }

    /** OrielWizardTest "gates a step on a repeater row inside it, not just on the fields beside it". */
    it("gates the step on its repeater's rows, holding it with the row's message on the row, and lets a valid row through", async () => {
        const wrapper = await onPeople();

        outcome = "invalid";
        errors["tasks.0.name"] = "The tasks.0.name field must be at least 3 characters.";
        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        // The rule key tasks.0.name is reached through the repeater's own name.* pattern.
        expect(validateCalls[0]?.only).toEqual(expect.arrayContaining(["tasks", "tasks.*"]));
        expect(validateCalls[0]?.only).not.toContain("owner");
        expect(wrapper.get('[data-oriel-wizard-step="people"]').attributes("aria-current")).toBe("step");
        expect(wrapper.get('[data-slot="oriel-repeater-item"] [data-slot="field-error"]').text()).toBe("The tasks.0.name field must be at least 3 characters.");
        expect(wrapper.find('[data-slot="wizard-unavailable"]').exists()).toBe(false);

        outcome = "valid";
        delete errors["tasks.0.name"];
        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();

        expect(wrapper.get('[data-oriel-wizard-step="review"]').attributes("aria-current")).toBe("step");
    });

    /** OrielWizardTest "reveals the step holding a repeater when the final submit names one of its rows". */
    it("goes back to the step holding the repeater when the final submit names one of its rows", async () => {
        const wrapper = await onPeople();

        await wrapper.get('[data-slot="wizard-next"]').trigger("click");
        await nextTick();
        expect(wrapper.get('[data-oriel-wizard-step="review"]').attributes("aria-current")).toBe("step");

        errors["tasks.0.name"] = "The tasks.0.name field must be at least 3 characters.";
        await nextTick();
        await nextTick();

        expect(wrapper.get('[data-oriel-wizard-step="people"]').attributes("aria-current")).toBe("step");
        expect(wrapper.text()).toContain("The tasks.0.name field must be at least 3 characters.");
    });
});
