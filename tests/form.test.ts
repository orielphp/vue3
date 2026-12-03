import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[], page: { props: {} as Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        // The form resolves the shared failure messages in setup, so a form mounted outside a real
        // Inertia page still needs a page object (orielErrorMessages falls back to the English
        // defaults when the bag is absent).
        usePage: () => hoisted.page,
    };
});

import type { OrielEnvelope, OrielNode } from "@/index";
import { createDefaultRegistry, OrielNodeRenderer, OrielRenderer } from "@/index";
import type { OrielModalContext } from "@/composables/orielModals";
import { orielModalKey } from "@/composables/orielModals";
import type { StubForm } from "./oriel-form-stub";

const CONTACT_FORM: OrielNode = {
    type: "form",
    props: { action: "/contact", submitLabel: "Send message" },
    children: [
        { type: "text-input", props: { name: "name", label: "Name", default: "Ada" } },
        { type: "text-input", props: { name: "email", label: "Email", live: true } },
        { type: "textarea", props: { name: "message", label: "Message" } },
        { type: "checkbox", props: { name: "subscribe", label: "Subscribe", default: true } },
    ],
};

function renderForm(node: OrielNode = CONTACT_FORM) {
    return mount(OrielNodeRenderer, { props: { node } });
}

function currentForm(): StubForm {
    return hoisted.forms[hoisted.forms.length - 1] as StubForm;
}

beforeEach(() => {
    hoisted.forms.length = 0;
    hoisted.page.props = {};
});

describe("OrielForm", () => {
    it("collects field names and defaults from the whole subtree into the Inertia form", () => {
        renderForm();
        const form = currentForm();

        expect(form.method).toBe("post");
        expect(form.url).toBe("/contact");
        expect(form.name).toBe("Ada");
        expect(form.email).toBe("");
        expect(form.message).toBe("");
        expect(form.subscribe).toBe(true);
        expect(form.timeout).toBe(600);
    });

    it("seeds a host-registered custom field's default from the registry (ADR-0011 D6)", () => {
        const RatingField = defineComponent({
            props: { name: { type: String, default: undefined }, default: { type: Number, default: undefined } },
            setup: () => () => h("div"),
        });

        const registry = createDefaultRegistry({
            "acme:rating": { component: RatingField, fieldDefault: (node) => (node.props?.default as number | undefined) ?? 3 },
        });

        const envelope: OrielEnvelope = {
            protocol: 1,
            schema: {
                type: "form",
                props: { action: "/x" },
                children: [
                    { type: "acme:rating", props: { name: "rating", default: 5 } },
                    { type: "acme:rating", props: { name: "priority" } },
                ],
            },
        };

        mount(OrielRenderer, { props: { envelope, registry } });
        const form = currentForm();

        // The form consulted the host resolver: the node default (5), and the resolver fallback (3)
        // where the node carries none.
        expect(form.rating).toBe(5);
        expect(form.priority).toBe(3);
    });

    it("collects fields nested inside layout containers", () => {
        renderForm({
            type: "form",
            props: { action: "/x" },
            children: [
                {
                    type: "section",
                    children: [{ type: "text-input", props: { name: "deep", default: "value" } }],
                },
            ],
        });

        expect(currentForm().deep).toBe("value");
    });

    it("renders the submit button from submitLabel", () => {
        const wrapper = renderForm();
        const button = wrapper.find('[data-slot="button"]');

        expect(button.text()).toBe("Send message");
        expect(button.attributes("type")).toBe("submit");
    });

    it("disables the submit button while processing", async () => {
        const wrapper = renderForm();
        const button = () => wrapper.find('[data-slot="button"]');

        expect(button().attributes("disabled")).toBeUndefined();

        currentForm().processing = true;
        await nextTick();

        expect(button().attributes("disabled")).toBeDefined();
    });

    it("maps error bag entries to the matching field", async () => {
        const wrapper = renderForm();

        currentForm().errors.email = "The email is invalid.";
        await nextTick();

        const shown = wrapper.findAll('[data-slot="field-error"]');
        expect(shown).toHaveLength(1);
        expect(shown[0]!.text()).toBe("The email is invalid.");
    });

    it("submits through the Inertia form", async () => {
        const wrapper = renderForm();

        await wrapper.find("form").trigger("submit");

        expect(currentForm().submitted).toHaveLength(1);
    });

    it("runs live validation for a live field only, through the shared form", async () => {
        const wrapper = renderForm();
        const inputs = wrapper.findAll('[data-slot="input"]');

        // inputs[0] = name (not live), inputs[1] = email (live)
        await inputs[1]!.trigger("blur");
        expect(currentForm().validated).toEqual(["email"]);

        await inputs[0]!.trigger("blur");
        expect(currentForm().validated).toEqual(["email"]);
    });

    it("resets to creation-time defaults on success when resetOnSuccess is set", async () => {
        const wrapper = renderForm({
            type: "form",
            props: { action: "/x", resetOnSuccess: true },
            children: [{ type: "text-input", props: { name: "name", default: "Ada" } }],
        });
        const form = currentForm();
        form.name = "Grace";

        await wrapper.find("form").trigger("submit");

        expect(form.submitted).toHaveLength(1);
        expect(form.name).toBe("Ada");
    });

    it("preserves values on success by default", async () => {
        const wrapper = renderForm({
            type: "form",
            props: { action: "/x" },
            children: [{ type: "text-input", props: { name: "name", default: "Ada" } }],
        });
        const form = currentForm();
        form.name = "Grace";

        await wrapper.find("form").trigger("submit");

        expect(form.name).toBe("Grace");
    });
});

describe("OrielForm inside a modal", () => {
    function makeContext(keepOpen = false): OrielModalContext {
        return { keepOpen, processing: ref(false), close: vi.fn() };
    }

    function renderModalForm(context: OrielModalContext, node: OrielNode = { type: "form", props: { action: "/x" }, children: [{ type: "text-input", props: { name: "name", default: "Ada" } }] }) {
        return mount(OrielNodeRenderer, {
            props: { node },
            global: { provide: { [orielModalKey as symbol]: context } },
        });
    }

    it("closes the modal on a successful submit by default", async () => {
        const context = makeContext();
        const wrapper = renderModalForm(context);

        await wrapper.find("form").trigger("submit");

        expect(context.close).toHaveBeenCalledOnce();
    });

    it("keeps the modal open on success when keepOpen is set", async () => {
        const context = makeContext(true);
        const wrapper = renderModalForm(context);

        await wrapper.find("form").trigger("submit");

        expect(context.close).not.toHaveBeenCalled();
    });

    // An action lifecycle hook's halt() answers on the success branch with `oriel.halted`
    // (ADR-0166): the modal stays open with what the reader typed, and reports no success.
    it("keeps the modal open, unreset and unreported, when the response follows a halt", async () => {
        const context = { ...makeContext(), succeeded: vi.fn() };
        const wrapper = renderModalForm(context, {
            type: "form",
            props: { action: "/x", resetOnSuccess: true },
            children: [{ type: "text-input", props: { name: "name", default: "Ada" } }],
        });
        const form = currentForm();
        form.name = "Grace";
        hoisted.page.props = { oriel: { halted: true } };

        await wrapper.find("form").trigger("submit");

        expect(context.close).not.toHaveBeenCalled();
        expect(context.succeeded).not.toHaveBeenCalled();
        expect(form.name).toBe("Grace");

        hoisted.page.props = {};
        await wrapper.find("form").trigger("submit");

        expect(context.close).toHaveBeenCalledOnce();
    });

    it("keeps the modal open when the submit fails validation", async () => {
        const context = makeContext();
        const wrapper = renderModalForm(context);
        currentForm().failNextSubmit = true;

        await wrapper.find("form").trigger("submit");

        expect(context.close).not.toHaveBeenCalled();
    });

    it("still resets on success under keepOpen when resetOnSuccess is set, for a create-another flow", async () => {
        const context = makeContext(true);
        const wrapper = renderModalForm(context, {
            type: "form",
            props: { action: "/x", resetOnSuccess: true },
            children: [{ type: "text-input", props: { name: "name", default: "Ada" } }],
        });
        const form = currentForm();
        form.name = "Grace";

        await wrapper.find("form").trigger("submit");

        expect(context.close).not.toHaveBeenCalled();
        expect(form.name).toBe("Ada");
    });

    // "Create & create another" is a second submit on this form, not an action, v5's own shape
    // (makeModalSubmitAction re-enters the same action with one extra argument). Its decision is
    // per submit, where the modal's keepOpen is per modal, which these three cases pin.
    describe("the create-another submit", () => {
        const withAnother: OrielNode = {
            type: "form",
            props: { action: "/x", createAnotherLabel: "Create & create another" },
            children: [{ type: "text-input", props: { name: "name", default: "Ada" } }],
        };

        it("draws a second submit only when the word is there", () => {
            const context = makeContext();

            expect(renderModalForm(context, withAnother).find('[data-slot="create-another"]').text()).toBe("Create & create another");
            // The positive control: an ordinary modal form draws no second
            // submit, so the button is the word doing it.
            expect(renderModalForm(makeContext()).find('[data-slot="create-another"]').exists()).toBe(false);
        });

        it("keeps the modal open and resets, where the ordinary submit closes it", async () => {
            const context = makeContext();
            const wrapper = renderModalForm(context, withAnother);
            const form = currentForm();
            form.name = "Grace";

            await wrapper.find('[data-slot="create-another"]').trigger("click");
            await wrapper.find("form").trigger("submit");

            expect(context.close).not.toHaveBeenCalled();
            // It resets whether or not resetOnSuccess was set: the point of the
            // button is the NEXT entry, and leaving the last one in the boxes
            // would read as a failed submit.
            expect(form.name).toBe("Ada");
        });

        // The flag is PER SUBMIT. Pressing create-another once and then the
        // ordinary submit must close, or one create-another would turn the modal
        // into a keepOpen modal for the rest of its life.
        it("does not leak its decision into the next submit", async () => {
            const context = makeContext();
            const wrapper = renderModalForm(context, withAnother);

            await wrapper.find('[data-slot="create-another"]').trigger("click");
            await wrapper.find("form").trigger("submit");
            expect(context.close).not.toHaveBeenCalled();

            await wrapper.find("form").trigger("submit");
            expect(context.close).toHaveBeenCalledOnce();
        });
    });

    it("mirrors the form's in-flight state up to the modal context", async () => {
        const context = makeContext();
        renderModalForm(context);

        expect(context.processing.value).toBe(false);

        currentForm().processing = true;
        await nextTick();

        expect(context.processing.value).toBe(true);
    });
});

/**
 * The bag drop, against the form context's real implementation. The repeater tests provide their
 * own form context, so they pin the repeater's side of this contract and say nothing about
 * OrielForm's; a no-op clearErrors in OrielForm would leave them all green.
 */
describe("OrielForm and a repeater's removed row", () => {
    const itemNode = (index: string): OrielNode => ({
        type: "repeater-item",
        children: [{ type: "text-input", props: { name: `items.${index}.title`, label: "Title" } }],
    });

    const REPEATER_FORM: OrielNode = {
        type: "form",
        props: { action: "/items", submitLabel: "Save" },
        children: [
            {
                type: "repeater",
                props: {
                    name: "items",
                    label: "Items",
                    translations: {
                        remove: "Remove item :position",
                        add_first: "No items yet.",
                        item_position: "Item :position",
                        removed_item: "Row :position was removed after it failed validation.",
                    },
                },
                children: [itemNode("0"), itemNode("1")],
                slots: { template: [itemNode("*")] },
            },
        ],
    };

    it("drops that row's keys from Inertia's own bag, and keeps every other key", async () => {
        const wrapper = renderForm(REPEATER_FORM);
        const form = currentForm();

        // Submitting is what takes the index snapshot, so the errors below are
        // routable at all.
        await wrapper.find("form").trigger("submit");

        form.errors["items.0.title"] = "The first title is required.";
        form.errors["items.1.title"] = "The second title is required.";
        await nextTick();

        const rows = wrapper.findAll('[data-slot="oriel-repeater-item"]');

        expect(rows).toHaveLength(2);

        await rows[1]!.find('[aria-label="Remove item 2"]').trigger("click");
        await nextTick();

        // The dead row's key is gone from the real bag; the survivor's is not.
        expect(Object.keys(form.errors)).toEqual(["items.0.title"]);
        // ...and the notice still says what went, from the message it captured.
        expect(wrapper.text()).toContain("Row 2 was removed");
        expect(wrapper.text()).toContain("The second title is required.");
    });

    it("leaves the bag alone when the row removed had nothing in it", async () => {
        const wrapper = renderForm(REPEATER_FORM);
        const form = currentForm();

        await wrapper.find("form").trigger("submit");

        form.errors["items.1.title"] = "The second title is required.";
        await nextTick();

        // Positive control for the guard: clearErrors() with no arguments clears
        // the WHOLE bag in Inertia, so removing a clean row must not call it.
        await wrapper.findAll('[data-slot="oriel-repeater-item"]')[0]!
            .find('[aria-label="Remove item 1"]')
            .trigger("click");
        await nextTick();

        expect(Object.keys(form.errors)).toEqual(["items.1.title"]);
    });
});

/**
 * A create-option form rides its select's create-option slot but belongs to a different request: its fields
 * submit to the select's createOptionUrl, not the enclosing form. The observed defect is the
 * property under test: the parent's `name` must survive, not be blanked by the create form's field
 * of the same name collected last.
 */
describe("a create-option form's fields belong to their own request", () => {
    const FORM_WITH_CREATE_OPTION: OrielNode = {
        type: "form",
        props: { action: "/projects" },
        children: [
            { type: "text-input", props: { name: "name", label: "Project name", default: "Apollo" } },
            {
                type: "select",
                props: {
                    name: "owner_id",
                    label: "Owner",
                    options: [{ value: 1, label: "Ada" }],
                    createOption: { url: "/people", label: "Create", heading: "New person" },
                },
                slots: {
                    "create-option": [
                        { type: "text-input", props: { name: "name", label: "Name" } },
                        { type: "text-input", props: { name: "email", label: "Email" } },
                    ],
                },
            },
        ],
    };

    it("leaves the parent's own field of the same name untouched", () => {
        renderForm(FORM_WITH_CREATE_OPTION);

        expect(currentForm().name).toBe("Apollo");
    });

    it("does not carry the create form's other fields into the parent's data", () => {
        renderForm(FORM_WITH_CREATE_OPTION);

        // The positive control for this suppression is the case above and the
        // whole-subtree collection test at the top of this file: an ordinary
        // nested field IS collected, so an absent `email` here is the isolation
        // working rather than the collector being broken.
        expect(currentForm()).not.toHaveProperty("email");
        expect(currentForm()).toHaveProperty("owner_id");
    });

    it("seeds a field in the same select's error message slot, which is the form's own (D16)", () => {
        const tree = structuredClone(FORM_WITH_CREATE_OPTION);
        tree.children![1]!.slots!["below-error-message"] = [{ type: "text-input", props: { name: "nickname", label: "Nickname", default: "Ada" } }];

        renderForm(tree);

        expect(currentForm().nickname).toBe("Ada");
        expect(currentForm()).not.toHaveProperty("email");
    });
});

/**
 * The notice for an error the renderer can place on no field: a form may never hide a validation
 * failure. A 422 keyed to fields no longer on the page, drawn nowhere, looks in the DOM exactly
 * like a 422 on the visible fields alone. Every suppression here carries its positive control in
 * the same mount.
 */
describe("OrielForm and an error it can place on no field", () => {
    const ORPHAN_NOTICE = "This form could not be saved, and the problem below is not shown beside any field on this page.";

    const NOTICE_FORM: OrielNode = {
        type: "form",
        props: {
            action: "/account",
            submitLabel: "Save",
            translations: { orphanErrors: ORPHAN_NOTICE },
        },
        children: [{ type: "text-input", props: { name: "reference", label: "Reference" } }],
    };

    function notice(wrapper: ReturnType<typeof renderForm>) {
        return wrapper.find('[data-slot="oriel-form-orphan-errors"]');
    }

    /**
     * A failing submit, which makes the bag this form's own answer rather than the page's:
     * Inertia's bag is shared across every form on a page, so the notice stays inert until this
     * form is told its submit failed.
     */
    async function failSubmit(wrapper: ReturnType<typeof renderForm>, form: StubForm) {
        form.failNextSubmit = true;
        await wrapper.find("form").trigger("submit");
    }

    it("draws the chrome and the server's own message for a key with no field", async () => {
        const wrapper = renderForm(NOTICE_FORM);
        const form = currentForm();

        // Nothing to say before a response says it.
        expect(notice(wrapper).exists()).toBe(false);

        await failSubmit(wrapper, form);
        form.errors["type"] = "The account type field is required.";
        await nextTick();

        expect(notice(wrapper).exists()).toBe(true);
        expect(notice(wrapper).text()).toContain(ORPHAN_NOTICE);
        // The SERVER'S words, verbatim. The notice invents no label of its own,
        // because the field it would name is the one thing this state guarantees
        // is not on screen.
        expect(notice(wrapper).text()).toContain("The account type field is required.");
    });

    it("is announced, so a reader who cannot see it is still told", async () => {
        const wrapper = renderForm(NOTICE_FORM);
        const form = currentForm();

        await failSubmit(wrapper, form);
        form.errors["type"] = "The account type field is required.";
        await nextTick();

        expect(notice(wrapper).attributes("role")).toBe("alert");
    });

    it("leaves a key its own field draws alone, beside a key nothing draws", async () => {
        const wrapper = renderForm(NOTICE_FORM);
        const form = currentForm();

        await failSubmit(wrapper, form);
        form.errors["reference"] = "The reference is required.";
        await nextTick();

        // THE SUPPRESSION: a field that exists owns its own message.
        expect(notice(wrapper).exists()).toBe(false);
        // ...and the positive control, in the same mount: add a key with no
        // field and the notice appears, carrying only that one.
        form.errors["type"] = "The account type field is required.";
        await nextTick();

        expect(notice(wrapper).exists()).toBe(true);
        expect(notice(wrapper).text()).toContain("The account type field is required.");
        expect(notice(wrapper).text()).not.toContain("The reference is required.");
    });

    it("leaves a compound field's dotted child keys to the compound field", async () => {
        const REPEATER_NOTICE_FORM: OrielNode = {
            type: "form",
            props: {
                action: "/items",
                submitLabel: "Save",
                translations: { orphanErrors: ORPHAN_NOTICE },
            },
            children: [
                {
                    type: "repeater",
                    props: { name: "lines", label: "Lines" },
                    children: [
                        {
                            type: "repeater-item",
                            children: [{ type: "text-input", props: { name: "lines.0.hours", label: "Hours" } }],
                        },
                    ],
                },
            ],
        };

        const wrapper = renderForm(REPEATER_NOTICE_FORM);
        const form = currentForm();

        // A row index the page does not render. It is still the repeater's to place or retire
        // through its removed-row notice, never this notice's, because `lines` answers for every
        // `lines.*` key.
        await failSubmit(wrapper, form);
        form.errors["lines.7.hours"] = "The hours are required.";
        form.errors["lines"] = "Too many lines.";
        await nextTick();

        expect(notice(wrapper).exists()).toBe(false);

        // Positive control for the same mount.
        form.errors["type"] = "The account type field is required.";
        await nextTick();

        expect(notice(wrapper).exists()).toBe(true);
    });

    /**
     * The regression this scoping exists for: Inertia's error bag belongs to the page, so two
     * forms on one page read the same object, and every key of a sibling form is one this form has
     * no field for. Without the own-submit gate the notice would fire on the form the reader never
     * touched. The reactive demo page holds exactly two forms, so this is a shipped shape.
     */
    it("stays silent when it was a SIBLING form's submit that failed", async () => {
        const TWO_FORMS: OrielNode = {
            type: "stack",
            children: [
                {
                    type: "form",
                    props: {
                        action: "/account",
                        submitLabel: "Save account",
                        translations: { orphanErrors: ORPHAN_NOTICE },
                    },
                    children: [{ type: "text-input", props: { name: "type", label: "Account type" } }],
                },
                {
                    type: "form",
                    props: {
                        action: "/order",
                        submitLabel: "Save order",
                        translations: { orphanErrors: ORPHAN_NOTICE },
                    },
                    children: [{ type: "text-input", props: { name: "reference", label: "Reference" } }],
                },
            ],
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node: TWO_FORMS } });
        const account = hoisted.forms[hoisted.forms.length - 2] as StubForm;
        const order = hoisted.forms[hoisted.forms.length - 1] as StubForm;
        const forms = wrapper.findAll("form");

        expect(forms).toHaveLength(2);

        // The ACCOUNT form submits and fails on a key it can draw itself.
        account.failNextSubmit = true;
        await forms[0]!.trigger("submit");
        // The page bag is shared, so the order form sees this key too.
        account.errors["type"] = "The account type field is required.";
        order.errors["type"] = "The account type field is required.";
        await nextTick();

        // Neither form draws the notice: the account form HAS a `type` field,
        // and the order form has not submitted at all.
        expect(wrapper.findAll('[data-slot="oriel-form-orphan-errors"]')).toHaveLength(0);

        // THE POSITIVE CONTROL, in the same mount: when the ORDER form is the one
        // that submitted, the same shared key is reported, and by that form only.
        order.failNextSubmit = true;
        await forms[1]!.trigger("submit");
        await nextTick();

        const notices = wrapper.findAll('[data-slot="oriel-form-orphan-errors"]');

        expect(notices).toHaveLength(1);
        expect(notices[0]!.text()).toContain("The account type field is required.");
    });

    /**
     * The masking case that is real. A repeater's rows carry qualified names on the wire
     * (`items.0.title`), so they cannot mask a top-level key. A Select's create-option schema can:
     * it rides in a slot with bare names, so a create field called `name` would make a top-level
     * `name` failure look drawable while nothing draws it.
     */
    it("does not let a create-option field mask a top-level key of the same name", async () => {
        const SELECT_FORM: OrielNode = {
            type: "form",
            props: {
                action: "/account",
                submitLabel: "Save",
                translations: { orphanErrors: ORPHAN_NOTICE },
            },
            children: [
                {
                    type: "select",
                    props: {
                        name: "team_id",
                        label: "Team",
                        options: [{ value: 1, label: "Platform" }],
                        createOption: { url: "/teams", label: "Create", heading: "New team" },
                    },
                    slots: {
                        "create-option": [
                            { type: "text-input", props: { name: "name", label: "Name", required: true } },
                        ],
                    },
                },
            ],
        };

        const wrapper = renderForm(SELECT_FORM);
        const form = currentForm();

        await failSubmit(wrapper, form);
        // `name` belongs to the create-option form's request, never to this one,
        // so nothing on this page draws a `name` failure for THIS submit.
        form.errors["name"] = "The name is required.";
        await nextTick();

        expect(notice(wrapper).exists()).toBe(true);
        expect(notice(wrapper).text()).toContain("The name is required.");

        // POSITIVE CONTROL that the select is genuinely collected, so the pass
        // above is not simply "this walk finds nothing": the select's own key is
        // drawn by the select and never reaches the notice.
        form.errors["team_id"] = "The team is required.";
        await nextTick();

        expect(notice(wrapper).text()).not.toContain("The team is required.");
    });

    it("falls back to English when an older core sends no chrome", async () => {
        const wrapper = renderForm({
            type: "form",
            props: { action: "/account", submitLabel: "Save" },
            children: [{ type: "text-input", props: { name: "reference", label: "Reference" } }],
        });
        const form = currentForm();

        await failSubmit(wrapper, form);
        form.errors["type"] = "The account type field is required.";
        await nextTick();

        expect(notice(wrapper).text()).toContain("not shown beside any field on this page");
    });
});

/**
 * v5's schemas script (schemas/resources/js/index.js handleFormValidationError()): after a failed
 * submit, the first field showing an error is scrolled into view, its concealing containers having
 * been expanded, with no focus move.
 */
describe("OrielForm scrolling to the first error after a failed submit", () => {
    const FORM: OrielNode = {
        type: "form",
        props: { action: "/account", submitLabel: "Save" },
        children: [
            { type: "text-input", props: { name: "first", label: "First" } },
            { type: "text-input", props: { name: "second", label: "Second" } },
        ],
    };

    it("scrolls the first invalid field's wrapper into view, and none on a pass", async () => {
        const scrolled: Element[] = [];
        const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
            scrolled.push(this);
        });

        try {
            const wrapper = mount(OrielRenderer, { props: { envelope: { protocol: 1, schema: FORM } as unknown as OrielEnvelope }, attachTo: document.body });
            const form = hoisted.forms.at(-1) as StubForm;
            // Earlier tests' failed submits may still scroll their own detached forms.
            const mine = () => scrolled.filter((element) => wrapper.element.contains(element));

            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            await wrapper.find("form").trigger("submit");
            // Past v5's 200 ms for the concealing sections to expand, which a scroll would wait for.
            await vi.advanceTimersByTimeAsync(250);
            expect(mine()).toHaveLength(0);

            form.setError({ second: "The second field is required." });
            form.failNextSubmit = true;
            await wrapper.find("form").trigger("submit");
            await vi.advanceTimersByTimeAsync(199);
            expect(mine()).toHaveLength(0);
            await vi.advanceTimersByTimeAsync(1);
            expect(mine()).toHaveLength(1);

            expect(mine()[0]!.getAttribute("data-slot")).toBe("field");
            expect(mine()[0]!.textContent).toContain("Second");
            expect(spy).toHaveBeenCalledWith({ behavior: "smooth", block: "start", inline: "start" });
            wrapper.unmount();
        } finally {
            vi.useRealTimers();
            spy.mockRestore();
        }
    });
});
