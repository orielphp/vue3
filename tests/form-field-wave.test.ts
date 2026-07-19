import type { VueWrapper } from "@vue/test-utils";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import { describe, expect, it } from "vitest";
import type { OrielFormContext, OrielNode } from "@/index";
import { OrielCheckboxList, OrielDatePicker, OrielKeyValue, OrielNodeRenderer, OrielRadio, OrielTagsInput, orielFormKey } from "@/index";
import { RadioGroup } from "@/components/ui/radio-group";
import { TagsInput } from "@/components/ui/tags-input";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

function makeContext(initial: Record<string, unknown> = {}) {
    const values = reactive<Record<string, unknown>>({ ...initial });
    const errors: Record<string, string> = {};
    const validated: string[] = [];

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
        validate: (name) => {
            validated.push(name);
        },
    };

    return { context, values, errors, validated };
}

function withForm(context: OrielFormContext) {
    return { global: { provide: { [orielFormKey]: context } } };
}

async function addRow(wrapper: VueWrapper): Promise<void> {
    const add = wrapper.findAll("button").find((button) => button.text().includes("Add row"));
    await add?.trigger("click");
}

describe("OrielDatePicker adapter", () => {
    it("renders a native date input with min/max and writes the ISO value", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday", minDate: "1900-01-01", maxDate: "2025-12-31" },
            ...withForm(context),
        });

        const input = wrapper.find('[data-slot="input"]');
        expect(input.attributes("type")).toBe("date");
        expect(input.attributes("min")).toBe("1900-01-01");
        expect(input.attributes("max")).toBe("2025-12-31");

        await input.setValue("1990-05-01");
        expect(values.birthday).toBe("1990-05-01");
    });

    it("validates on blur only when live", async () => {
        const live = makeContext();
        const wrapper = mount(OrielDatePicker, { props: { name: "birthday", live: true }, ...withForm(live.context) });
        await wrapper.find('[data-slot="input"]').trigger("blur");
        expect(live.validated).toEqual(["birthday"]);
    });

    it("scopes color-scheme on the native input so its picker chrome follows the theme (ADR-0027 date amendment)", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielDatePicker, { props: { name: "birthday" }, ...withForm(context) });

        const input = wrapper.find('[data-slot="input"]');
        expect(input.classes()).toContain("scheme-light");
        expect(input.classes()).toContain("dark:scheme-dark");
    });

    it("elects the vendored calendar with native false and drops the native input", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday", native: false, placeholder: "Select a date" },
            ...withForm(context),
        });

        expect(wrapper.find('input[type="date"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="popover-trigger"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Select a date");
    });

    it("shows the field error", () => {
        const { context, errors } = makeContext();
        errors.birthday = "Enter a valid date.";
        const wrapper = mount(OrielDatePicker, { props: { name: "birthday" }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("Enter a valid date.");
        expect(wrapper.find('[data-slot="field"]').attributes("data-invalid")).toBe("true");
    });
});

describe("OrielRadio adapter", () => {
    const options = [
        { value: "email", label: "Email" },
        { value: "phone", label: "Phone" },
    ];

    it("renders options, per-option descriptions, and labels the group", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielRadio, {
            props: { name: "contact", label: "Preferred contact", options, descriptions: { phone: "We may call you" } },
            ...withForm(context),
        });

        expect(wrapper.findAll('[data-slot="radio-group-item"]').length).toBe(2);
        expect(wrapper.find('[data-slot="radio-group"]').attributes("aria-labelledby")).toBeTruthy();
        expect(wrapper.text()).toContain("We may call you");
    });

    it("writes the chosen value and validates on change when live", () => {
        const { context, values, validated } = makeContext();
        const wrapper = mount(OrielRadio, { props: { name: "contact", options, live: true }, ...withForm(context) });

        wrapper.findComponent(RadioGroup).vm.$emit("update:modelValue", "phone");

        expect(values.contact).toBe("phone");
        expect(validated).toEqual(["contact"]);
    });

    it("lays out inline when inline is set", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielRadio, { props: { name: "contact", options, inline: true }, ...withForm(context) });

        expect(wrapper.find('[data-slot="radio-group"]').classes()).toContain("flex-row");
    });
});

describe("OrielCheckboxList adapter", () => {
    const options = [
        { value: "news", label: "News" },
        { value: "offers", label: "Offers" },
    ];

    it("seeds its default array and reflects checked options", () => {
        const wrapper = mount(OrielCheckboxList, { props: { name: "interests", options, default: ["news"] } });

        const boxes = wrapper.findAll('[data-slot="checkbox"]');
        expect(boxes[0]?.attributes("aria-checked")).toBe("true");
        expect(boxes[1]?.attributes("aria-checked")).toBe("false");
    });

    it("toggles values into and out of the array and validates when live", async () => {
        const { context, values, validated } = makeContext({ interests: [] });
        const wrapper = mount(OrielCheckboxList, { props: { name: "interests", options, live: true }, ...withForm(context) });

        const boxes = wrapper.findAll('[data-slot="checkbox"]');
        await boxes[0]?.trigger("click");
        expect(values.interests).toEqual(["news"]);

        await boxes[1]?.trigger("click");
        expect(values.interests).toEqual(["news", "offers"]);

        await boxes[0]?.trigger("click");
        expect(values.interests).toEqual(["offers"]);
        expect(validated).toEqual(["interests", "interests", "interests"]);
    });

    it("applies a responsive grid when columns is set", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielCheckboxList, { props: { name: "interests", options, columns: 2 }, ...withForm(context) });

        expect(wrapper.html()).toContain("grid-template-columns");
    });
});

describe("OrielTagsInput adapter", () => {
    it("renders seeded tags with an interpolated remove aria", () => {
        const wrapper = mount(OrielTagsInput, {
            props: { name: "skills", default: ["PHP", "Vue"], translations: { remove: "Remove :label" } },
        });

        expect(wrapper.find('[aria-label="Remove PHP"]').exists()).toBe(true);
        expect(wrapper.find('[aria-label="Remove Vue"]').exists()).toBe(true);
    });

    it("renders suggestion chips and commits one on pointerdown", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", suggestions: ["PHP", "Laravel"] }, ...withForm(context) });

        const chips = wrapper.findAll("[data-oriel-tag-suggestion]");
        expect(chips.length).toBe(2);
        expect(chips[0]?.attributes("data-oriel-tag-suggestion")).toBe("PHP");

        // A chip commits its tag on pointerdown, with no delimiter, and then drops
        // off the list since it is now chosen.
        await chips[0]?.trigger("mousedown");
        expect(values.skills).toEqual(["PHP"]);
        expect(wrapper.findAll("[data-oriel-tag-suggestion]").length).toBe(1);
    });

    it("writes the tag array and validates on change when live", () => {
        const { context, values, validated } = makeContext();
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", live: true }, ...withForm(context) });

        wrapper.findComponent(TagsInput).vm.$emit("update:modelValue", ["PHP", "Vue"]);

        expect(values.skills).toEqual(["PHP", "Vue"]);
        expect(validated).toEqual(["skills"]);
    });

    it("aggregates a child-key error under the field (ADR-0027 D2)", () => {
        const { context, errors } = makeContext();
        errors["skills.1"] = "Duplicate skill.";
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", default: ["PHP", "PHP"] }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toContain("Duplicate skill.");
        expect(wrapper.find('[data-slot="field"]').attributes("data-invalid")).toBe("true");
    });
});

describe("OrielKeyValue adapter", () => {
    it("seeds rows from its object value and syncs edits into the model", async () => {
        const { context, values } = makeContext({ metadata: { role: "admin" } });
        const wrapper = mount(OrielKeyValue, { props: { name: "metadata" }, ...withForm(context) });

        const keys = wrapper.findAll('[aria-label="Key"]');
        expect(keys.length).toBe(1);
        expect((keys[0]?.element as HTMLInputElement).value).toBe("role");

        await wrapper.find('[aria-label="Value"]').setValue("owner");
        expect(values.metadata).toEqual({ role: "owner" });
    });

    it("adds and removes rows", async () => {
        const { context } = makeContext({ metadata: { role: "admin" } });
        const wrapper = mount(OrielKeyValue, {
            props: { name: "metadata", addActionLabel: "Add row", translations: { remove: "Remove row" } },
            ...withForm(context),
        });

        await addRow(wrapper);
        expect(wrapper.findAll('[aria-label="Key"]').length).toBe(2);

        await wrapper.find('[aria-label="Remove row"]').trigger("click");
        expect(wrapper.findAll('[aria-label="Key"]').length).toBe(1);
    });

    it("scopes a duplicate key to the offending row and keeps it out of the model", async () => {
        const { context, values } = makeContext({ metadata: { role: "admin" } });
        const wrapper = mount(OrielKeyValue, {
            props: { name: "metadata", addActionLabel: "Add row", translations: { duplicate: "Keys must be unique." } },
            ...withForm(context),
        });

        await addRow(wrapper); // Add a second row
        const keys = wrapper.findAll('[aria-label="Key"]');
        await keys[1]?.setValue("role"); // duplicate

        // Only the offending (second) row's key input is flagged, described by the
        // inline duplicate message; the first row and the field level stay normal.
        expect(keys[1]?.attributes("aria-invalid")).toBe("true");
        expect(keys[0]?.attributes("aria-invalid")).toBeUndefined();

        const describedby = keys[1]?.attributes("aria-describedby");
        expect(describedby).toBeTruthy();
        expect(wrapper.find(`#${describedby}`).text()).toContain("Keys must be unique.");
        expect(wrapper.find('[data-slot="field-error"]').exists()).toBe(false);

        // The duplicate is excluded from the model.
        expect(values.metadata).toEqual({ role: "admin" });
    });

    it("reorders rows with the arrow keys when reorderable", async () => {
        const { context, values } = makeContext({ metadata: { a: "1", b: "2" } });
        const wrapper = mount(OrielKeyValue, {
            props: { name: "metadata", reorderable: true, translations: { reorder: "Reorder row" } },
            ...withForm(context),
        });

        const grips = wrapper.findAll('[aria-label="Reorder row"]');
        expect(grips.length).toBe(2);
        await grips[0]?.trigger("keydown", { key: "ArrowDown" });

        expect(Object.keys(values.metadata as Record<string, string>)).toEqual(["b", "a"]);
    });

    it("aggregates a child-key error under the field (ADR-0027 D2)", () => {
        const { context, errors } = makeContext({ metadata: { role: "x" } });
        errors["metadata.role"] = "Invalid role.";
        const wrapper = mount(OrielKeyValue, { props: { name: "metadata" }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toContain("Invalid role.");
    });
});

describe("form-field-wave tolerance", () => {
    it("drops unknown wire props on the new field nodes", () => {
        const node: OrielNode = { type: "tags-input", props: { name: "skills", bogus: "leak", translations: { remove: "Remove :label" } } };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field"]').exists()).toBe(true);
        expect(wrapper.html()).not.toContain("bogus");
    });
});
