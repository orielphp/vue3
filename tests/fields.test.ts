import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielFormContext, OrielNode } from "@/index";
import { OrielCheckbox, OrielNodeRenderer, OrielSelect, OrielTextarea, OrielTextInput, OrielToggle, orielFormKey } from "@/index";
import { Select } from "@/components/ui/select";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

function makeContext() {
    const values: Record<string, unknown> = {};
    const errors: Record<string, string> = {};
    const validated: string[] = [];
    const blurredNames: string[] = [];

    const context: OrielFormContext = {
        value: (name) => values[name],
        setValue: (name, value) => {
            values[name] = value;
        },
        errorFor: (name) => errors[name],
        errorsFor: (name) =>
            Object.entries(errors)
                .filter(([key, message]) => (key === name || key.startsWith(`${name}.`)) && message)
                .map(([, message]) => message),
        errorKeysFor: (name) =>
            Object.entries(errors)
                .filter(([key, message]) => (key === name || key.startsWith(`${name}.`)) && message)
                .map(([key]) => key),
        validate: (name) => {
            validated.push(name);
        },
        blurred: (name) => {
            blurredNames.push(name);
        },
        clearErrors: () => {},
        validateOnly: () => {},
    };

    return { context, values, errors, validated, blurred: blurredNames };
}

function withForm(context: OrielFormContext) {
    return { global: { provide: { [orielFormKey]: context } } };
}

describe("OrielTextInput adapter", () => {
    it("renders label, placeholder, helper text, and the required indicator", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielTextInput, {
            props: {
                name: "email",
                label: "Email address",
                placeholder: "you@example.com",
                helperText: "We never share it.",
                required: true,
            },
            ...withForm(context),
        });

        const label = wrapper.find('[data-slot="field-label"]');
        expect(label.text()).toContain("Email address");
        expect(label.text()).toContain("*");
        expect(wrapper.find('[data-slot="input"]').attributes("placeholder")).toBe("you@example.com");
        expect(wrapper.find('[data-slot="field-description"]').text()).toBe("We never share it.");
    });

    it("writes its value into the form context", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielTextInput, { props: { name: "email" }, ...withForm(context) });

        await wrapper.find('[data-slot="input"]').setValue("ada@example.com");

        expect(values.email).toBe("ada@example.com");
    });

    it("shows the field error and marks the field invalid", () => {
        const { context, errors } = makeContext();
        errors.email = "The email is required.";
        const wrapper = mount(OrielTextInput, { props: { name: "email", label: "Email" }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("The email is required.");
        expect(wrapper.find('[data-slot="field"]').attributes("data-invalid")).toBe("true");
        expect(wrapper.find('[data-slot="input"]').attributes("aria-invalid")).toBe("true");
    });

    // ADR-0068 D4 moved the DECISION out of here. The adapter reports that its
    // control was left and the form decides what that means, because two features
    // now want the blur event with different rules (live validates, savesOnBlur
    // commits) and the adapter cannot know either. What the adapter owes is that it
    // reports at all, and that it reports its own name.
    //
    // The behaviour this test used to assert — a LIVE field validates on blur and an
    // inert one does not — is pinned at its real home, where the wire tree that
    // carries `live` actually exists: `form.test.ts`, "runs live validation for a
    // live field only, through the shared form".
    it("reports a blur to the form, under its own name, live or not", async () => {
        const live = makeContext();
        const liveWrapper = mount(OrielTextInput, { props: { name: "email", live: true }, ...withForm(live.context) });
        await liveWrapper.find('[data-slot="input"]').trigger("blur");
        expect(live.blurred).toEqual(["email"]);

        const inert = makeContext();
        const inertWrapper = mount(OrielTextInput, { props: { name: "email" }, ...withForm(inert.context) });
        await inertWrapper.find('[data-slot="input"]').trigger("blur");
        expect(inert.blurred).toEqual(["email"]);
        // And it does NOT decide to validate, which is what moved.
        expect(inert.validated).toEqual([]);
    });

    it("renders standalone with its default when there is no form", async () => {
        const wrapper = mount(OrielTextInput, { props: { name: "email", default: "seed@example.com" } });

        const input = () => wrapper.find('[data-slot="input"]').element as HTMLInputElement;
        expect(input().value).toBe("seed@example.com");

        await wrapper.find('[data-slot="input"]').setValue("changed@example.com");
        expect(input().value).toBe("changed@example.com");
    });
});

describe("OrielTextarea adapter", () => {
    it("renders rows and writes its value into the form context", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielTextarea, { props: { name: "message", rows: 6 }, ...withForm(context) });

        expect(wrapper.find('[data-slot="textarea"]').attributes("rows")).toBe("6");

        await wrapper.find('[data-slot="textarea"]').setValue("Hello team");
        expect(values.message).toBe("Hello team");
    });
});

describe("OrielCheckbox adapter", () => {
    it("renders horizontally, writes a boolean, and validates on change when live", async () => {
        const { context, values, validated } = makeContext();
        const wrapper = mount(OrielCheckbox, {
            props: { name: "subscribe", label: "Subscribe", live: true },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="field"]').attributes("data-orientation")).toBe("horizontal");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Subscribe");

        await wrapper.find('[data-slot="checkbox"]').trigger("click");
        expect(values.subscribe).toBe(true);
        expect(validated).toEqual(["subscribe"]);
    });
});

describe("OrielToggle adapter", () => {
    it("renders horizontally, writes a boolean, and validates on change when live", async () => {
        const { context, values, validated } = makeContext();
        const wrapper = mount(OrielToggle, {
            props: { name: "notifications", label: "Enable notifications", live: true },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="field"]').attributes("data-orientation")).toBe("horizontal");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Enable notifications");

        await wrapper.find('[data-slot="switch"]').trigger("click");
        expect(values.notifications).toBe(true);
        expect(validated).toEqual(["notifications"]);
    });

    it("renders standalone with its default when there is no form", () => {
        const wrapper = mount(OrielToggle, { props: { name: "notifications", default: true } });

        expect(wrapper.find('[data-slot="switch"]').attributes("aria-checked")).toBe("true");
    });
});

describe("OrielSelect adapter", () => {
    const options = [
        { value: "us", label: "United States" },
        { value: "gb", label: "United Kingdom" },
    ];

    it("renders the label, required indicator, and a valid trigger", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielSelect, {
            props: { name: "country", label: "Country", placeholder: "Pick a country", required: true, options },
            ...withForm(context),
        });

        const label = wrapper.find('[data-slot="field-label"]');
        expect(label.text()).toContain("Country");
        expect(label.text()).toContain("*");

        const trigger = wrapper.find('[data-slot="select-trigger"]');
        expect(trigger.exists()).toBe(true);
        expect(trigger.attributes("aria-invalid")).toBeUndefined();
        expect(trigger.attributes("aria-required")).toBe("true");
    });

    it("writes the chosen value into the form context and validates on change when live", () => {
        const { context, values, validated } = makeContext();
        const wrapper = mount(OrielSelect, { props: { name: "country", options, live: true }, ...withForm(context) });

        wrapper.findComponent(Select).vm.$emit("update:modelValue", "gb");

        expect(values.country).toBe("gb");
        expect(validated).toEqual(["country"]);
    });

    it("does not validate on change when the field is not live", () => {
        const { context, values, validated } = makeContext();
        const wrapper = mount(OrielSelect, { props: { name: "country", options }, ...withForm(context) });

        wrapper.findComponent(Select).vm.$emit("update:modelValue", "us");

        expect(values.country).toBe("us");
        expect(validated).toEqual([]);
    });

    it("shows the field error and marks the trigger invalid", () => {
        const { context, errors } = makeContext();
        errors.country = "Pick a topic.";
        const wrapper = mount(OrielSelect, { props: { name: "country", label: "Country", options }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("Pick a topic.");
        expect(wrapper.find('[data-slot="field"]').attributes("data-invalid")).toBe("true");
        expect(wrapper.find('[data-slot="select-trigger"]').attributes("aria-invalid")).toBe("true");
    });
});

// hiddenLabel() ships on the shared PHP HasLabel concern (2026-07-26), so every
// field type carries it. v5-exact: the label element STAYS in the DOM naming
// the control, and only goes visually sr-only, matching the entry-side
// semantics (infolist.test.ts).
describe("hiddenLabel on a field", () => {
    it("hides the label visually while keeping it in the DOM as the accessible name", () => {
        const { context } = makeContext();
        const bare = mount(OrielTextInput, { props: { name: "email", label: "Email" }, ...withForm(context) });
        const hidden = mount(OrielTextInput, { props: { name: "email", label: "Email", hiddenLabel: true }, ...withForm(context) });
        const explicitlyShown = mount(OrielTextInput, {
            props: { name: "email", label: "Email", hiddenLabel: false },
            ...withForm(context),
        });

        expect(bare.find('[data-slot="field-label"]').classes()).not.toContain("sr-only");
        const label = hidden.find('[data-slot="field-label"]');
        expect(label.exists()).toBe(true);
        expect(label.text()).toContain("Email");
        expect(label.classes()).toContain("sr-only");
        expect(explicitlyShown.find('[data-slot="field-label"]').classes()).not.toContain("sr-only");
    });

    it("applies to every field type carrying the shared concern, not only text input", () => {
        const { context } = makeContext();
        const options = [{ value: "us", label: "United States" }];

        const mounts = [
            mount(OrielTextarea, { props: { name: "notes", label: "Notes", hiddenLabel: true }, ...withForm(context) }),
            mount(OrielCheckbox, { props: { name: "terms", label: "Terms", hiddenLabel: true }, ...withForm(context) }),
            mount(OrielToggle, { props: { name: "notify", label: "Notify", hiddenLabel: true }, ...withForm(context) }),
            mount(OrielSelect, { props: { name: "country", label: "Country", options, hiddenLabel: true }, ...withForm(context) }),
        ];

        for (const wrapper of mounts) {
            const label = wrapper.find('[data-slot="field-label"]');
            expect(label.exists()).toBe(true);
            expect(label.classes()).toContain("sr-only");
        }
    });
});

describe("field tolerance", () => {
    it("drops unknown wire props on a field node", () => {
        const node: OrielNode = { type: "text-input", props: { name: "email", bogus: "leak" } };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="input"]').exists()).toBe(true);
        expect(wrapper.html()).not.toContain("bogus");
    });
});
