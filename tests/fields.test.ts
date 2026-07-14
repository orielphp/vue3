import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielFormContext, OrielNode } from "../src";
import { OrielCheckbox, OrielNodeRenderer, OrielTextarea, OrielTextInput, orielFormKey } from "../src";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

function makeContext() {
    const values: Record<string, unknown> = {};
    const errors: Record<string, string> = {};
    const validated: string[] = [];

    const context: OrielFormContext = {
        value: (name) => values[name],
        setValue: (name, value) => {
            values[name] = value;
        },
        errorFor: (name) => errors[name],
        validate: (name) => {
            validated.push(name);
        },
    };

    return { context, values, errors, validated };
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

    it("validates on blur only when the field is live", async () => {
        const live = makeContext();
        const liveWrapper = mount(OrielTextInput, { props: { name: "email", live: true }, ...withForm(live.context) });
        await liveWrapper.find('[data-slot="input"]').trigger("blur");
        expect(live.validated).toEqual(["email"]);

        const inert = makeContext();
        const inertWrapper = mount(OrielTextInput, { props: { name: "email" }, ...withForm(inert.context) });
        await inertWrapper.find('[data-slot="input"]').trigger("blur");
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

describe("field tolerance", () => {
    it("drops unknown wire props on a field node", () => {
        const node: OrielNode = { type: "text-input", props: { name: "email", bogus: "leak" } };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="input"]').exists()).toBe(true);
        expect(wrapper.html()).not.toContain("bogus");
    });
});
