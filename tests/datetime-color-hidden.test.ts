// The ADR-0049 leaf fields: date-time-picker, time-picker, color-picker, hidden.
import { mount } from "@vue/test-utils";
import { reactive } from "vue";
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
        usePage: () => ({ props: {} }),
    };
});

import type { OrielFormContext, OrielNode } from "@/index";
import { OrielColorPicker, OrielDateTimePicker, OrielHidden, OrielNodeRenderer, OrielTimePicker, orielFormKey } from "@/index";
import { formatColor, parseColor, toColorFormat, toSwatchHex } from "@/lib/colorFormat";
import {
    composeStorage,
    composeTime,
    datePartOf,
    nativeTimeStep,
    splitTime,
    storageShape,
    timePartOf,
    toNativeDateTime,
    toStorage,
} from "@/lib/temporalFields";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

function makeContext(initial: Record<string, unknown> = {}) {
    const values = reactive<Record<string, unknown>>({ ...initial });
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
        // ADR-0068 D4: the adapter reports the blur and the FORM decides.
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

function currentForm(): StubForm {
    return hoisted.forms[hoisted.forms.length - 1] as StubForm;
}

beforeEach(() => {
    hoisted.forms.length = 0;
});

describe("nativeTimeStep (v5 DateTimePicker::getStep, re-read at v5.7.5)", () => {
    it("omits the step when seconds are hidden and every unit is at its default", () => {
        // No attribute means the browser's own 60-second default, which is also
        // what hides the native seconds spinner.
        expect(nativeTimeStep({ seconds: false })).toBeUndefined();
    });

    it("steps by one second when seconds are shown and every unit is at its default", () => {
        // step="1" is what makes the browser paint the seconds spinner at all, so
        // this is how the seconds flag reaches a native control.
        expect(nativeTimeStep({ seconds: true })).toBe(1);
    });

    it("prefers the largest configured unit, expressed in seconds", () => {
        expect(nativeTimeStep({ seconds: true, secondsStep: 5 })).toBe(5);
        expect(nativeTimeStep({ seconds: false, minutesStep: 15 })).toBe(900);
        expect(nativeTimeStep({ seconds: false, hoursStep: 2 })).toBe(7200);
        // A configured seconds step outranks a configured minutes step, as in v5.
        expect(nativeTimeStep({ seconds: true, secondsStep: 5, minutesStep: 15 })).toBe(5);
        expect(nativeTimeStep({ seconds: false, minutesStep: 15, hoursStep: 2 })).toBe(900);
    });
});

describe("the storage shape (ADR-0066)", () => {
    it("derives v5's own format when the wire carries none", () => {
        // Core omits the prop whenever the format equals this derivation, so an
        // absent format is the common case rather than a missing value.
        expect(storageShape(undefined, true)).toEqual({ seconds: true, separator: " " });
        expect(storageShape(undefined, false)).toEqual({ seconds: false, separator: " " });
    });

    it("reads both bits off a declared format, which is authoritative", () => {
        expect(storageShape("Y-m-d\\TH:i:s", true)).toEqual({ seconds: true, separator: "T" });
        expect(storageShape("Y-m-d\\TH:i", false)).toEqual({ seconds: false, separator: "T" });
        expect(storageShape("Y-m-d H:i", false)).toEqual({ seconds: false, separator: " " });
        // The one legal disagreement core permits: the unit is hidden, the value
        // still carries it (what a MySQL TIME column wants).
        expect(storageShape("H:i:s", false)).toEqual({ seconds: true, separator: " " });
    });
});

describe("normalising a control's value into the storage shape", () => {
    it("restores the seconds a native control drops from its own value", () => {
        expect(toStorage("10:30", { seconds: true, separator: " " })).toBe("10:30:00");
        expect(toStorage("2026-03-04T10:30", { seconds: true, separator: " " })).toBe("2026-03-04 10:30:00");
    });

    it("rewrites the separator the native control always reports back", () => {
        // Measured, not assumed: a datetime-local given `2026-08-14 10:00:00`
        // reads back `2026-08-14T10:00`. Reading is tolerant, writing is exact.
        expect(toStorage("2026-03-04T10:30:45", { seconds: true, separator: " " })).toBe("2026-03-04 10:30:45");
        expect(toStorage("2026-03-04 10:30:45", { seconds: true, separator: "T" })).toBe("2026-03-04T10:30:45");
    });

    it("trims to the stored precision, and passes the empty value through", () => {
        expect(toStorage("10:30:45", { seconds: false, separator: " " })).toBe("10:30");
        expect(toStorage("2026-03-04T10:30:45", { seconds: false, separator: " " })).toBe("2026-03-04 10:30");
        expect(toStorage("", { seconds: true, separator: " " })).toBe("");
    });

    it("splits a stored value on either separator", () => {
        expect(datePartOf("2026-03-04 10:30:45")).toBe("2026-03-04");
        expect(datePartOf("2026-03-04T10:30:45")).toBe("2026-03-04");
        expect(timePartOf("2026-03-04 10:30:45")).toBe("10:30:45");
        expect(timePartOf("2026-03-04T10:30:45")).toBe("10:30:45");
        expect(timePartOf("10:30:45")).toBe("");
    });

    it("projects a stored value into the native control's own T-separated format", () => {
        expect(toNativeDateTime("2026-03-04 10:30:45")).toBe("2026-03-04T10:30:45");
        expect(toNativeDateTime("2026-03-04T10:30")).toBe("2026-03-04T10:30");
        expect(toNativeDateTime("10:30:45")).toBe("10:30:45");
    });

    it("composes a date and a time into the declared shape", () => {
        expect(composeStorage("2026-03-04", "10:30:45", { seconds: true, separator: " " })).toBe("2026-03-04 10:30:45");
        expect(composeStorage("2026-03-04", "10:30:45", { seconds: false, separator: "T" })).toBe("2026-03-04T10:30");
        expect(composeStorage("", "10:30:45", { seconds: true, separator: " " })).toBe("");
    });

    it("reads and recomposes the units, storing seconds only when the shape carries them", () => {
        expect(splitTime("09:05:45")).toEqual({ hour: 9, minute: 5, second: 45 });
        expect(splitTime("")).toEqual({ hour: undefined, minute: undefined, second: undefined });
        expect(composeTime({ hour: 9, minute: 5, second: 45 }, true)).toBe("09:05:45");
        // The breaking half: a field that does not store seconds now writes none,
        // where it used to write :00 for a unit the reader could not set.
        expect(composeTime({ hour: 9, minute: 5, second: 45 }, false)).toBe("09:05");
        expect(composeTime({ hour: 9, minute: undefined, second: undefined }, true)).toBe("09:00:00");
    });
});

describe("colour formats", () => {
    it("defaults an absent or unknown format to hex, the wire's own default", () => {
        expect(toColorFormat(undefined)).toBe("hex");
        expect(toColorFormat("rgba")).toBe("rgba");
        expect(toColorFormat("cmyk")).toBe("hex");
    });

    it("reads every declared format, plus the shorthand and slash-alpha spellings", () => {
        expect(parseColor("#0f172a")).toEqual({ r: 15, g: 23, b: 42, a: 1 });
        expect(parseColor("#f00")).toEqual({ r: 255, g: 0, b: 0, a: 1 });
        expect(parseColor("rgba(15, 23, 42, 0.9)")).toEqual({ r: 15, g: 23, b: 42, a: 0.9 });
        expect(parseColor("rgb(15 23 42)")).toEqual({ r: 15, g: 23, b: 42, a: 1 });
        expect(parseColor("rgb(15 23 42 / 50%)")).toEqual({ r: 15, g: 23, b: 42, a: 0.5 });
        expect(parseColor("hsl(0, 100%, 50%)")).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    });

    it("returns nothing for an empty or half-typed value rather than guessing", () => {
        expect(parseColor("")).toBeUndefined();
        expect(parseColor(undefined)).toBeUndefined();
        expect(parseColor("rgb(12")).toBeUndefined();
        expect(parseColor("#12")).toBeUndefined();
    });

    it("writes each declared format, keeping alpha wherever the format can express it", () => {
        const translucent = { r: 15, g: 23, b: 42, a: 0.9 };

        expect(formatColor(translucent, "rgba")).toBe("rgba(15, 23, 42, 0.9)");
        expect(formatColor(translucent, "rgb")).toBe("rgb(15, 23, 42)");
        expect(formatColor(translucent, "hex")).toBe("#0f172ae6");
        expect(formatColor({ ...translucent, a: 1 }, "hex")).toBe("#0f172a");
        expect(formatColor({ r: 255, g: 0, b: 0, a: 1 }, "hsl")).toBe("hsl(0, 100%, 50%)");
    });

    it("falls back to black for the swatch, which has no empty state of its own", () => {
        expect(toSwatchHex(parseColor("rgba(15, 23, 42, 0.9)"))).toBe("#0f172a");
        expect(toSwatchHex(undefined)).toBe("#000000");
    });
});

describe("OrielDateTimePicker adapter", () => {
    it("renders the native control when the wire omits the native flag", () => {
        // The trap this asserts: Vue coerces an ABSENT boolean prop to false, so a
        // `?? true` fallback would read this node as native(false) and render the
        // calendar instead. Mounted through the node renderer, which is what
        // filters wire props in production, so the prop really is absent.
        const { context } = makeContext();
        const node: OrielNode = { type: "date-time-picker", props: { name: "appointment", label: "Appointment" } };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, ...withForm(context) });

        expect(wrapper.find('input[type="datetime-local"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="popover-trigger"]').exists()).toBe(false);
    });

    it("shows seconds when the wire omits the seconds flag, and hides them when it sends false", () => {
        const { context } = makeContext();
        const shown = mount(OrielNodeRenderer, {
            props: { node: { type: "date-time-picker", props: { name: "appointment" } } as OrielNode },
            ...withForm(context),
        });
        const hidden = mount(OrielNodeRenderer, {
            props: { node: { type: "date-time-picker", props: { name: "appointment", seconds: false } } as OrielNode },
            ...withForm(context),
        });

        // Absent seconds must read TRUE (the same absent-boolean trap), and
        // step="1" is the only thing that paints the native seconds spinner.
        expect(shown.find('[data-slot="input"]').attributes("step")).toBe("1");
        expect(hidden.find('[data-slot="input"]').attributes("step")).toBeUndefined();
    });

    it("derives the native step from the wire's step tuners", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielDateTimePicker, {
            props: { name: "appointment", seconds: false, minutesStep: 15 },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="input"]').attributes("step")).toBe("900");
    });

    it("widens a date-only min/max to the whole day the native control demands", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielDateTimePicker, {
            props: { name: "appointment", minDate: "2026-01-01", maxDate: "2026-12-31" },
            ...withForm(context),
        });

        const input = wrapper.find('[data-slot="input"]');
        // A datetime-local input rejects a bare date bound outright.
        expect(input.attributes("min")).toBe("2026-01-01T00:00:00");
        expect(input.attributes("max")).toBe("2026-12-31T23:59:59");
    });

    it("normalises a native write into the declared storage shape", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielDateTimePicker, { props: { name: "appointment", seconds: false }, ...withForm(context) });

        // What a datetime-local input hands back with its seconds spinner hidden:
        // T-separated and one component short. seconds(false) means the declared
        // format is `Y-m-d H:i`, so the separator is rewritten and no seconds are
        // invented (ADR-0066's two breaking halves, in one assertion).
        await wrapper.find('[data-slot="input"]').setValue("2026-03-04T10:30");

        expect(values.appointment).toBe("2026-03-04 10:30");
    });

    it("writes the T separator when the format declares it, over the same native readback", async () => {
        // The separator is the free axis ADR-0066 left on this field, and the wire
        // carries the format only because it diverges from the derivation.
        const { context, values } = makeContext();
        const wrapper = mount(OrielDateTimePicker, {
            props: { name: "appointment", format: "Y-m-d\\TH:i:s" },
            ...withForm(context),
        });

        await wrapper.find('[data-slot="input"]').setValue("2026-03-04T10:30");

        expect(values.appointment).toBe("2026-03-04T10:30:00");
        wrapper.unmount();
    });

    it("shows a stored value in the native control's own format without rewriting it", async () => {
        // The projection is one way: the input needs T-separated, the value stays
        // space-separated in state until a real edit (ADR-0066 D3).
        const { context, values } = makeContext({ appointment: "2026-03-04 10:30:00" });
        const wrapper = mount(OrielDateTimePicker, { props: { name: "appointment" }, ...withForm(context) });
        await wrapper.vm.$nextTick();

        // The element normalises what it is handed, dropping a `:00` seconds
        // component — the same behaviour measured in Chromium, and the reason
        // toStorage() has to put the seconds back on the way in rather than
        // trusting the readback.
        expect((wrapper.find('[data-slot="input"]').element as HTMLInputElement).value).toBe("2026-03-04T10:30");
        // The property that matters: nothing was written back by rendering it.
        expect(values.appointment).toBe("2026-03-04 10:30:00");
        wrapper.unmount();
    });

    it("renders the declared displayFormat on the calendar trigger (ADR-0066 D2)", () => {
        const { context } = makeContext({ appointment: "2026-03-04 10:30:00" });
        const wrapper = mount(OrielDateTimePicker, {
            props: { name: "appointment", label: "Appointment", native: false, displayFormat: "d/m/Y H:i" },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="popover-trigger"]').text()).toContain("04/03/2026 10:30");
        wrapper.unmount();
    });

    it("keeps its locale default when no displayFormat is declared", () => {
        const { context } = makeContext({ appointment: "2026-03-04 10:30:00" });
        const wrapper = mount(OrielDateTimePicker, {
            props: { name: "appointment", label: "Appointment", native: false },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="popover-trigger"]').text()).not.toContain("04/03/2026 10:30");
        wrapper.unmount();
    });

    it("scopes color-scheme on the native input so its picker chrome follows the theme", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielDateTimePicker, { props: { name: "appointment" }, ...withForm(context) });

        const input = wrapper.find('[data-slot="input"]');
        expect(input.classes()).toContain("scheme-light");
        expect(input.classes()).toContain("dark:scheme-dark");
    });

    it("elects the vendored calendar on native false, naming the trigger from the field label", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielDateTimePicker, {
            props: { name: "appointment", label: "Appointment", native: false, placeholder: "Select a date and time" },
            ...withForm(context),
        });

        expect(wrapper.find('input[type="datetime-local"]').exists()).toBe(false);
        const trigger = wrapper.find('[data-slot="popover-trigger"]');
        expect(trigger.exists()).toBe(true);
        // The ADR-0027 precedent: the accessible name is the label, never the
        // placeholder, which stays visual.
        expect(trigger.attributes("aria-label")).toBe("Appointment");
        expect(trigger.text()).toContain("Select a date and time");
    });

    it("shows the date and the time on the vendored trigger, to the field's own seconds granularity", () => {
        const withSeconds = makeContext({ appointment: "2026-03-04T10:30:45" });
        const trigger = (context: ReturnType<typeof makeContext>, seconds: boolean) =>
            mount(OrielDateTimePicker, {
                props: { name: "appointment", label: "Appointment", native: false, seconds },
                ...withForm(context.context),
            })
                .find('[data-slot="popover-trigger"]')
                .text();

        expect(trigger(withSeconds, true)).toContain("10:30:45");
        expect(trigger(makeContext({ appointment: "2026-03-04T10:30:45" }), false)).toContain("10:30");
        expect(trigger(makeContext({ appointment: "2026-03-04T10:30:45" }), false)).not.toContain("10:30:45");
    });

    it("puts the calendar and the time units in one panel, with the seconds unit under the field's own flag", async () => {
        const shown = makeContext();
        const hidden = makeContext();
        // Absent seconds again, this time through the renderer's prop filtering.
        const withSeconds = mount(OrielNodeRenderer, {
            props: { node: { type: "date-time-picker", props: { name: "appointment", native: false } } as OrielNode },
            ...withForm(shown.context),
            attachTo: document.body,
        });
        await withSeconds.find('[data-slot="popover-trigger"]').trigger("click");

        // The panel is portalled, so it is read off the document rather than the
        // wrapper.
        expect(document.body.querySelector('[data-slot="calendar"]')).not.toBeNull();
        expect(document.body.querySelectorAll('input[type="number"]')).toHaveLength(3);
        withSeconds.unmount();

        const withoutSeconds = mount(OrielDateTimePicker, {
            props: { name: "appointment", native: false, seconds: false },
            ...withForm(hidden.context),
            attachTo: document.body,
        });
        await withoutSeconds.find('[data-slot="popover-trigger"]').trigger("click");

        expect(document.body.querySelectorAll('input[type="number"]')).toHaveLength(2);
        withoutSeconds.unmount();
    });

    it("parks a time entered before a date, and hands it back when a date arrives", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielDateTimePicker, {
            props: { name: "appointment", native: false, seconds: false },
            ...withForm(context),
            attachTo: document.body,
        });
        await wrapper.find('[data-slot="popover-trigger"]').trigger("click");

        const hour = document.body.querySelectorAll('input[type="number"]')[0] as HTMLInputElement;
        hour.value = "9";
        hour.dispatchEvent(new Event("input", { bubbles: true }));
        await wrapper.vm.$nextTick();

        // The wire value carries both halves or neither, exactly as a native
        // datetime-local input produces no value until both are filled.
        expect(values.appointment ?? "").toBe("");

        const day = document.body.querySelector('[data-slot="calendar-cell-trigger"]') as HTMLElement;
        day.click();
        await wrapper.vm.$nextTick();

        // The parked time is not discarded: the date arrives and the whole value
        // is composed from both.
        expect(values.appointment).toMatch(/^\d{4}-\d{2}-\d{2} 09:00$/);
        wrapper.unmount();
    });

    it("composes the date already in the value with a time written in the panel", async () => {
        const { context, values } = makeContext({ appointment: "2026-03-04T10:30:00" });
        const wrapper = mount(OrielDateTimePicker, {
            props: { name: "appointment", native: false, seconds: false },
            ...withForm(context),
            attachTo: document.body,
        });
        await wrapper.find('[data-slot="popover-trigger"]').trigger("click");

        const minute = document.body.querySelectorAll('input[type="number"]')[1] as HTMLInputElement;
        minute.value = "45";
        minute.dispatchEvent(new Event("input", { bubbles: true }));
        await wrapper.vm.$nextTick();

        expect(values.appointment).toBe("2026-03-04 10:45");
        wrapper.unmount();
    });

    // ADR-0068 D4 moved the decision to the form (see fields.test.ts for the full
    // note). The live-field-only rule is pinned in form.test.ts; what the adapter
    // owes is the report, and that it decides nothing itself.
    it("reports a blur to the form under its own name, and decides nothing", async () => {
        const live = makeContext();
        const wrapper = mount(OrielDateTimePicker, { props: { name: "appointment", live: true }, ...withForm(live.context) });
        await wrapper.find('[data-slot="input"]').trigger("blur");

        expect(live.blurred).toEqual(["appointment"]);

        const quiet = makeContext();
        const other = mount(OrielDateTimePicker, { props: { name: "appointment" }, ...withForm(quiet.context) });
        await other.find('[data-slot="input"]').trigger("blur");

        expect(quiet.blurred).toEqual(["appointment"]);
        expect(quiet.validated).toEqual([]);
    });

    it("shows the field error", () => {
        const { context, errors } = makeContext();
        errors.appointment = "Enter a valid date and time.";
        const wrapper = mount(OrielDateTimePicker, { props: { name: "appointment" }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("Enter a valid date and time.");
        expect(wrapper.find('[data-slot="field"]').attributes("data-invalid")).toBe("true");
    });
});

describe("OrielTimePicker adapter", () => {
    it("renders the native time control when the wire omits the native flag", () => {
        // v5's DEFAULT rendering for this field, so the absent-boolean trap here
        // would replace the default rather than an edge case.
        const { context } = makeContext();
        const node: OrielNode = { type: "time-picker", props: { name: "slot", label: "Time slot" } };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, ...withForm(context) });

        expect(wrapper.find('input[type="time"]').exists()).toBe(true);
        expect(wrapper.findAll('input[type="number"]')).toHaveLength(0);
    });

    it("shows seconds when the wire omits the seconds flag, and hides them when it sends false", () => {
        const { context } = makeContext();
        const shown = mount(OrielNodeRenderer, {
            props: { node: { type: "time-picker", props: { name: "slot" } } as OrielNode },
            ...withForm(context),
        });
        const hidden = mount(OrielNodeRenderer, {
            props: { node: { type: "time-picker", props: { name: "slot", seconds: false } } as OrielNode },
            ...withForm(context),
        });

        expect(shown.find('[data-slot="input"]').attributes("step")).toBe("1");
        expect(hidden.find('[data-slot="input"]').attributes("step")).toBeUndefined();
    });

    it("derives the native step from the wire's step tuners", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielTimePicker, { props: { name: "slot", seconds: false, minutesStep: 15 }, ...withForm(context) });

        expect(wrapper.find('[data-slot="input"]').attributes("step")).toBe("900");
    });

    it("normalises a native write into the declared storage shape", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielTimePicker, { props: { name: "slot", seconds: false }, ...withForm(context) });

        // What a time input hands back with its seconds spinner hidden. Under
        // seconds(false) the declared format is `H:i`, so no seconds are invented.
        await wrapper.find('[data-slot="input"]').setValue("10:30");

        expect(values.slot).toBe("10:30");
    });

    it("still stores the seconds a field hides but declares, which is the legal disagreement", async () => {
        // The positive control for the assertion above: `H:i` is not simply what
        // seconds(false) always produces. Core permits seconds(false) beside
        // format('H:i:s') — a control that edits to the minute over a column that
        // wants three components — and the format is authoritative.
        const { context, values } = makeContext();
        const wrapper = mount(OrielTimePicker, {
            props: { name: "slot", seconds: false, format: "H:i:s" },
            ...withForm(context),
        });

        await wrapper.find('[data-slot="input"]').setValue("10:30");

        expect(values.slot).toBe("10:30:00");
        wrapper.unmount();
    });

    it("scopes color-scheme on the native input so its picker chrome follows the theme", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielTimePicker, { props: { name: "slot" }, ...withForm(context) });

        expect(wrapper.find('[data-slot="input"]').classes()).toContain("dark:scheme-dark");
    });

    it("renders the unit inputs and no calendar on native false", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielTimePicker, {
            props: { name: "slot", label: "Time slot", native: false },
            ...withForm(context),
        });

        expect(wrapper.find('input[type="time"]').exists()).toBe(false);
        // A time-only field has no date half, so nothing here opens a calendar.
        expect(wrapper.find('[data-slot="popover-trigger"]').exists()).toBe(false);
        const units = wrapper.findAll('input[type="number"]');
        expect(units).toHaveLength(3);
        // Each unit carries its own accessible name composed from the field
        // label: three bare "Hour"/"Minute"/"Second" controls would be
        // indistinguishable in a form holding two temporal fields.
        expect(units.map((unit) => unit.attributes("aria-label"))).toEqual([
            "Time slot hour",
            "Time slot minute",
            "Time slot second",
        ]);
    });

    it("drops the seconds input when the field hides seconds", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielTimePicker, {
            props: { name: "slot", label: "Time slot", native: false, seconds: false },
            ...withForm(context),
        });

        const units = wrapper.findAll('input[type="number"]');
        expect(units).toHaveLength(2);
        expect(units.map((unit) => unit.attributes("aria-label"))).toEqual(["Time slot hour", "Time slot minute"]);
    });

    it("carries each unit's step onto its own input", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielTimePicker, {
            props: { name: "slot", native: false, hoursStep: 2, minutesStep: 15, secondsStep: 5 },
            ...withForm(context),
        });

        expect(wrapper.findAll('input[type="number"]').map((unit) => unit.attributes("step"))).toEqual(["2", "15", "5"]);
    });

    it("writes a whole stored value from a single unit, and reads the units back out of it", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielTimePicker, {
            props: { name: "slot", label: "Time slot", native: false, seconds: false },
            ...withForm(context),
        });

        const units = wrapper.findAll('input[type="number"]');
        await units[0]!.setValue("9");
        // seconds(false) stores `H:i`, as v5 does (ADR-0066's second breaking half).
        expect(values.slot).toBe("09:00");

        await units[1]!.setValue("30");
        expect(values.slot).toBe("09:30");
        // The inputs hold no state of their own: they read the value back.
        expect((units[0]!.element as HTMLInputElement).value).toBe("9");
    });

    it("drops a stale seconds component rather than carrying it into a stored value that has none", async () => {
        const { context, values } = makeContext({ slot: "09:05:45" });
        const wrapper = mount(OrielTimePicker, {
            props: { name: "slot", native: false, seconds: false },
            ...withForm(context),
        });

        await wrapper.findAll('input[type="number"]')[0]!.setValue("11");

        // The :45 the stored value arrived with is gone rather than preserved
        // behind a control that cannot edit it.
        expect(values.slot).toBe("11:05");
    });

    it("marks every unit input invalid so the whole value reads as the failure it is", () => {
        const { context, errors } = makeContext();
        errors.slot = "Choose a time slot.";
        const wrapper = mount(OrielTimePicker, { props: { name: "slot", native: false }, ...withForm(context) });

        for (const unit of wrapper.findAll('input[type="number"]')) {
            expect(unit.attributes("aria-invalid")).toBe("true");
        }

        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("Choose a time slot.");
    });

    it("validates on a unit write when live", async () => {
        const live = makeContext();
        const wrapper = mount(OrielTimePicker, { props: { name: "slot", native: false, live: true }, ...withForm(live.context) });

        await wrapper.findAll('input[type="number"]')[0]!.setValue("9");

        expect(live.validated).toEqual(["slot"]);
    });
});

describe("OrielColorPicker adapter", () => {
    it("holds the colour string in a text input beside a native swatch showing it", () => {
        const { context } = makeContext({ brand_color: "rgba(15, 23, 42, 0.9)" });
        const wrapper = mount(OrielColorPicker, {
            props: { name: "brand_color", label: "Brand color", format: "rgba" },
            ...withForm(context),
        });

        expect((wrapper.find('input[data-slot="input"]').element as HTMLInputElement).value).toBe("rgba(15, 23, 42, 0.9)");
        const swatch = wrapper.find('[data-slot="color-swatch"]');
        expect(swatch.attributes("type")).toBe("color");
        expect((swatch.element as HTMLInputElement).getAttribute("value")).toBe("#0f172a");
    });

    it("names the swatch, which the field label cannot: it is a second control in one field", () => {
        const { context } = makeContext();
        const labelled = mount(OrielColorPicker, { props: { name: "brand_color", label: "Brand color" }, ...withForm(context) });
        const bare = mount(OrielColorPicker, { props: { name: "brand_color" }, ...withForm(context) });

        expect(labelled.find('[data-slot="color-swatch"]').attributes("aria-label")).toBe("Brand color picker");
        // An unnamed colour input fails axe, so the fallback is a name, never none.
        expect(bare.find('[data-slot="color-swatch"]').attributes("aria-label")).toBe("Color picker");
    });

    it("writes the DECLARED format from the swatch, never raw hex, and keeps the alpha already in the value", async () => {
        const { context, values } = makeContext({ brand_color: "rgba(15, 23, 42, 0.9)" });
        const wrapper = mount(OrielColorPicker, {
            props: { name: "brand_color", format: "rgba" },
            ...withForm(context),
        });

        await wrapper.find('[data-slot="color-swatch"]').setValue("#ff0000");

        // The swatch only ever changes the colour; the format and the alpha are
        // the author's and the value's, not the platform control's.
        expect(values.brand_color).toBe("rgba(255, 0, 0, 0.9)");
    });

    it("writes hex from the swatch when hex is the declared format, including the absent-format default", async () => {
        const declared = makeContext();
        const absent = makeContext();
        const withFormat = mount(OrielColorPicker, { props: { name: "c", format: "hex" }, ...withForm(declared.context) });
        const withoutFormat = mount(OrielColorPicker, { props: { name: "c" }, ...withForm(absent.context) });

        await withFormat.find('[data-slot="color-swatch"]').setValue("#ff0000");
        await withoutFormat.find('[data-slot="color-swatch"]').setValue("#ff0000");

        expect(declared.values.c).toBe("#ff0000");
        expect(absent.values.c).toBe("#ff0000");
    });

    it("writes hsl and rgb from the swatch in those formats", async () => {
        const hsl = makeContext();
        const rgb = makeContext();
        await mount(OrielColorPicker, { props: { name: "c", format: "hsl" }, ...withForm(hsl.context) })
            .find('[data-slot="color-swatch"]')
            .setValue("#ff0000");
        await mount(OrielColorPicker, { props: { name: "c", format: "rgb" }, ...withForm(rgb.context) })
            .find('[data-slot="color-swatch"]')
            .setValue("#ff0000");

        expect(hsl.values.c).toBe("hsl(0, 100%, 50%)");
        expect(rgb.values.c).toBe("rgb(255, 0, 0)");
    });

    it("lets the text input write the format's own spelling verbatim", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielColorPicker, { props: { name: "c", format: "rgba" }, ...withForm(context) });

        await wrapper.find('input[data-slot="input"]').setValue("rgba(1, 2, 3, 0.25)");

        expect(values.c).toBe("rgba(1, 2, 3, 0.25)");
    });

    it("shows the field error", () => {
        const { context, errors } = makeContext();
        errors.c = "Enter a colour.";
        const wrapper = mount(OrielColorPicker, { props: { name: "c" }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("Enter a colour.");
        expect(wrapper.find('[data-slot="field"]').attributes("data-invalid")).toBe("true");
    });
});

describe("OrielHidden adapter", () => {
    it("renders one hidden input carrying the value, and no field chrome at all", () => {
        // Mounted outside a form, so the value is the node's own default (the
        // form's seeded value is the next test).
        const wrapper = mount(OrielHidden, { props: { name: "token", default: "csrf-abc123" } });

        const input = wrapper.find('input[type="hidden"]');
        expect(input.exists()).toBe(true);
        expect(input.attributes("name")).toBe("token");
        expect((input.element as HTMLInputElement).value).toBe("csrf-abc123");
        // Core refuses label() and helperText() on this field, so there is no
        // wrapper, no label, and no error slot to draw.
        expect(wrapper.find('[data-slot="field"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="field-label"]').exists()).toBe(false);
        expect(wrapper.find("label").exists()).toBe(false);
    });

    it("follows the form's value for its name", () => {
        const { context } = makeContext({ token: "from-the-form" });
        const wrapper = mount(OrielHidden, { props: { name: "token", default: "csrf-abc123" }, ...withForm(context) });

        expect((wrapper.find('input[type="hidden"]').element as HTMLInputElement).value).toBe("from-the-form");
    });

    it("rides the form's collected state like any other field", () => {
        mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "form",
                    props: { action: "/settings" },
                    children: [
                        { type: "text-input", props: { name: "name", label: "Name" } },
                        { type: "hidden", props: { name: "token", default: "csrf-abc123" } },
                    ],
                } as OrielNode,
            },
        });

        const form = currentForm();
        expect(form.token).toBe("csrf-abc123");
        expect(form.name).toBe("");
    });

    it("takes no grid cell: the item wrapper that would be the grid item is skipped", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "grid",
                    props: { columns: 2 },
                    children: [
                        { type: "text-input", props: { name: "a", label: "A" } },
                        { type: "hidden", props: { name: "token", default: "t" } },
                        { type: "text-input", props: { name: "b", label: "B" } },
                    ],
                } as OrielNode,
            },
            ...withForm(context),
        });

        const children = [...wrapper.element.children];
        expect(wrapper.element.classList.contains("grid")).toBe(true);
        // Three children, but only the two VISIBLE ones are wrapped: the positive
        // control for the suppression, since "no wrapper" would also pass on a
        // grid that had stopped wrapping anything.
        expect(children).toHaveLength(3);
        expect(children.filter((child) => child.tagName === "DIV")).toHaveLength(2);

        for (const item of children.filter((child) => child.tagName === "DIV")) {
            expect(item.querySelector('[data-slot="field"]')).not.toBeNull();
        }

        // The input itself is the grid's direct child, and `input[type=hidden]` is
        // display:none in the UA stylesheet, so it is not a grid item and adds no
        // gap. A wrapper div around it WOULD have been one.
        const bare = children.find((child) => child.tagName === "INPUT");
        expect(bare?.getAttribute("type")).toBe("hidden");
    });

    it("takes no flex slot either, for the same reason", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "flex",
                    children: [
                        { type: "text-input", props: { name: "a", label: "A" } },
                        { type: "hidden", props: { name: "token", default: "t" } },
                    ],
                } as OrielNode,
            },
            ...withForm(context),
        });

        const children = [...wrapper.element.children];
        expect(children).toHaveLength(2);
        expect(children.filter((child) => child.tagName === "DIV")).toHaveLength(1);
        expect(children.find((child) => child.tagName === "INPUT")?.getAttribute("type")).toBe("hidden");
    });
});
