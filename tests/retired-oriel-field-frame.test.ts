import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielFormContext, OrielNode } from "@/index";
import { OrielNodeRenderer, orielFormKey } from "@/index";
import OrielTextInput from "@/components/OrielTextInput.vue";
import { installConsoleGuard } from "./console-guard";

/**
 * Two field frame properties retired from the playground browser suite
 * (tests/Browser/OrielFieldFrameTest.php): a failing field described by its helper text AND its
 * error, and an after-label node drawn in the label row of a plain text input.
 */

installConsoleGuard();

function failing(name: string, message: string): OrielFormContext {
    return {
        value: () => undefined,
        setValue: () => {},
        errorFor: (field) => (field === name ? message : undefined),
        errorsFor: (field) => (field === name ? [message] : []),
        setErrors: () => {},
        errorKeysFor: (field) => (field === name ? [name] : []),
        validate: () => {},
        clearErrors: () => {},
        validateOnly: () => {},
    };
}

describe("a failing field's description", () => {
    it("names the helper text and then the error, each id resolving to its own element", () => {
        const wrapper = mount(OrielTextInput, {
            props: {
                name: "email",
                label: "Email",
                helperText: "We will only use this to reply.",
            },
            global: {
                provide: {
                    [orielFormKey as symbol]: failing("email", "The email field is required."),
                },
            },
        });

        const ids = wrapper.get("input").attributes("aria-describedby")!.split(" ");
        const slots = ids.map((id) => wrapper.get(`#${CSS.escape(id)}`).attributes("data-slot"));

        expect(slots).toEqual(["field-description", "field-error"]);
        expect(wrapper.get(`#${CSS.escape(ids[1]!)}`).text()).toBe("The email field is required.");
    });

    it("names only the helper text while the field is clean, the positive control", () => {
        const wrapper = mount(OrielTextInput, {
            props: {
                name: "email",
                label: "Email",
                helperText: "We will only use this to reply.",
            },
            global: {
                provide: {
                    [orielFormKey as symbol]: failing("other", "Not this field."),
                },
            },
        });

        expect(wrapper.get("input").attributes("aria-describedby")!.split(" ")).toHaveLength(1);
        expect(wrapper.find('[data-slot="field-error"]').exists()).toBe(false);
    });
});

describe("an after-label node on a text input", () => {
    it("is drawn inside the label row, and a below-content node is not", () => {
        const node: OrielNode = {
            type: "text-input",
            props: { name: "budget", label: "Budget" },
            slots: {
                "after-label": [{ type: "text", key: "badge", props: { content: "Ballpark" } }],
                "below-content": [{ type: "text", key: "note", props: { content: "Never shared." } }],
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const row = wrapper.get('[data-slot="field-label-row"]');

        expect(row.text()).toContain("Ballpark");
        expect(row.text()).not.toContain("Never shared.");
        expect(wrapper.text()).toContain("Never shared.");
    });
});
