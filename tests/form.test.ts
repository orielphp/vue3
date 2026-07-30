import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[] }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        // The form resolves the shared ADR-0035 Part B messages in setup, so a
        // form mounted outside a real Inertia page still needs a page object to
        // read (orielErrorMessages falls back to the English defaults when the
        // bag is absent, which is exactly the shape here).
        usePage: () => ({ props: {} }),
    };
});

import type { OrielEnvelope, OrielNode } from "@/index";
import { createDefaultRegistry, OrielNodeRenderer, OrielRenderer } from "@/index";
import type { OrielModalContext } from "@/composables/orielModals";
import { orielModalKey } from "@/composables/orielModals";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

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

        // The form consulted the host resolver: the node default (5), and the
        // resolver fallback (3) where the node carries none. No package change.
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
 * ADR-0043 amendment 2: the bag drop, asserted against the form context's REAL
 * implementation rather than a stub of it.
 *
 * The renderer's repeater tests provide their own form context, so they pin the
 * repeater's side of this contract and say nothing about OrielForm's. A mutation
 * check found that gap by making OrielForm's clearErrors a no-op and watching 43
 * repeater tests stay green.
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
 * ADR-0046. A create-option form rides its select's children, but it belongs to
 * a DIFFERENT request: its fields submit to the select's createOptionUrl, not to
 * the form the select sits in.
 *
 * Rule 11: the property under test is the one that was actually observed. The
 * project form's own `name` was BLANKED, because the create form's field of the
 * same name was collected last and won, and the submit then failed validation on
 * a field the reader had filled in. So this asserts the parent's value survives,
 * not merely that some extra key is absent.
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
                children: [
                    { type: "text-input", props: { name: "name", label: "Name" } },
                    { type: "text-input", props: { name: "email", label: "Email" } },
                ],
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
});
