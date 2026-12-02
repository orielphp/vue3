import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ usePage: () => ({ props: {} }) }));

import type { OrielFormContext } from "@/index";
import { orielFormKey } from "@/index";
import OrielDatePicker from "@/components/OrielDatePicker.vue";
import OrielDateTimePicker from "@/components/OrielDateTimePicker.vue";
import { installConsoleGuard } from "./console-guard";

/**
 * `extraTriggerAttributes`, the author's raw bag for the button that opens the calendar. It lives
 * on the vendored trigger only: a native picker draws no such button, and the field wrapper keeps
 * its own bag.
 */

installConsoleGuard();

function withForm(initial: Record<string, unknown>) {
    const values = reactive<Record<string, unknown>>({ ...initial });
    const context: OrielFormContext = {
        value: (name) => values[name],
        setValue: (name, value) => {
            values[name] = value;
        },
        errorFor: () => undefined,
        errorsFor: () => [],
        setErrors: () => {},
        errorKeysFor: () => [],
        validate: () => {},
        blurred: () => {},
        clearErrors: () => {},
        validateOnly: () => {},
    };

    return { global: { provide: { [orielFormKey]: context } } };
}

const BAG = { "data-testid": "open-calendar", onclick: "void 0", class: "author-class" };

describe.each([
    ["a date picker", OrielDatePicker, { due: "2026-03-04" }],
    ["a date and time picker", OrielDateTimePicker, { due: "2026-03-04 10:30:00" }],
])("%s", (_name, Picker, initial) => {
    it("puts the bag on the calendar trigger as written, the class layered on the renderer's own", () => {
        const wrapper = mount(Picker, { props: { name: "due", label: "Due", native: false, extraTriggerAttributes: BAG }, ...withForm(initial) });
        const trigger = wrapper.get('[data-slot="popover-trigger"]');

        expect(trigger.attributes("data-testid")).toBe("open-calendar");
        expect(trigger.attributes("onclick")).toBe("void 0");
        expect(trigger.classes()).toEqual(expect.arrayContaining(["author-class", "justify-start"]));
        expect(trigger.attributes("aria-label")).toBe("Due");
        wrapper.unmount();
    });

    it("lets the author's key beat the renderer's own on the trigger", () => {
        const wrapper = mount(Picker, {
            props: { name: "due", label: "Due", native: false, extraTriggerAttributes: { "aria-label": "Pick a day", type: "submit" } },
            ...withForm(initial),
        });

        expect(wrapper.get('[data-slot="popover-trigger"]').attributes("aria-label")).toBe("Pick a day");
        // The type is the renderer's own: a bag cannot turn the calendar button into a submit.
        expect(wrapper.get('[data-slot="popover-trigger"]').attributes("type")).toBe("button");
        wrapper.unmount();
    });

    it("draws no bag on a calendar trigger the author set none for, and none on a native picker", () => {
        const plain = mount(Picker, { props: { name: "due", label: "Due", native: false }, ...withForm(initial) });
        const native = mount(Picker, { props: { name: "due", label: "Due", extraTriggerAttributes: BAG }, ...withForm(initial) });

        expect(plain.get('[data-slot="popover-trigger"]').attributes("data-testid")).toBeUndefined();
        expect(native.find('[data-slot="popover-trigger"]').exists()).toBe(false);
        expect(native.find('[data-testid="open-calendar"]').exists()).toBe(false);
        plain.unmount();
        native.unmount();
    });
});
