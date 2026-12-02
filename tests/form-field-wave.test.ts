import type { VueWrapper } from "@vue/test-utils";
import { flushPromises, mount } from "@vue/test-utils";
import Sortable from "sortablejs";
import { nextTick } from "vue";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielCheckboxList from "@/components/OrielCheckboxList.vue";
import OrielDatePicker from "@/components/OrielDatePicker.vue";
import OrielKeyValue from "@/components/OrielKeyValue.vue";
import OrielRadio from "@/components/OrielRadio.vue";
import OrielTagsInput from "@/components/OrielTagsInput.vue";
import { RadioGroup } from "@/components/ui/radio-group";
import { makeStubFormContext, withForm } from "./oriel-form-context";

async function addRow(wrapper: VueWrapper): Promise<void> {
    const add = wrapper.findAll("button").find((button) => button.text().includes("Add row"));
    await add?.trigger("click");
}

describe("OrielDatePicker adapter", () => {
    it("renders a native date input with min/max and writes the ISO value", async () => {
        const { context, values } = makeStubFormContext();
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

    // The form decides what a blur means (see fields.test.ts); the live-field-only rule is pinned
    // in form.test.ts, where the wire tree carrying `live` exists. The adapter owes the report.
    it("reports a blur to the form under its own name", async () => {
        const live = makeStubFormContext();
        const wrapper = mount(OrielDatePicker, { props: { name: "birthday", live: true }, ...withForm(live.context) });
        await wrapper.find('[data-slot="input"]').trigger("blur");
        expect(live.blurred).toEqual(["birthday"]);
    });

    it("renders the declared displayFormat on the calendar trigger (ADR-0066 D2)", () => {
        // displayFormat must be read, not merely carried on the wire.
        const { context } = makeStubFormContext({ birthday: "1990-05-01" });
        const wrapper = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday", native: false, displayFormat: "d/m/Y" },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="popover-trigger"]').text()).toContain("01/05/1990");
    });

    it("keeps its locale default when no displayFormat is declared", () => {
        // The positive control: the assertion above is the format being applied,
        // not the trigger happening to render digits in that order.
        const { context } = makeStubFormContext({ birthday: "1990-05-01" });
        const wrapper = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday", native: false },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="popover-trigger"]').text()).not.toContain("01/05/1990");
    });

    it("shows nothing for a stored value it cannot parse, and does not rewrite it (ADR-0066 D3)", async () => {
        // A native date input sanitizes a non-conforming value to "" (measured),
        // so the act of displaying one must not be what erases it. The control is
        // bound one way and only a real edit writes back.
        const { context, values } = makeStubFormContext({ birthday: "01/05/1990" });
        const wrapper = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday", native: false, placeholder: "Select a date" },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="popover-trigger"]').text()).toContain("Select a date");
        // The property that matters: the unparseable value still submits as it arrived.
        expect(values.birthday).toBe("01/05/1990");

        const native = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday" },
            ...withForm(context),
        });
        await native.vm.$nextTick();
        expect(values.birthday).toBe("01/05/1990");
    });

    it("scopes color-scheme on the native input so its picker chrome follows the theme (ADR-0027 date amendment)", () => {
        const { context } = makeStubFormContext();
        const wrapper = mount(OrielDatePicker, { props: { name: "birthday" }, ...withForm(context) });

        const input = wrapper.find('[data-slot="input"]');
        expect(input.classes()).toContain("scheme-light");
        expect(input.classes()).toContain("dark:scheme-dark");
    });

    it("elects the vendored calendar with native false and drops the native input", () => {
        const { context } = makeStubFormContext();
        const wrapper = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday", native: false, placeholder: "Select a date" },
            ...withForm(context),
        });

        expect(wrapper.find('input[type="date"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="popover-trigger"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Select a date");
    });

    it("names the calendar trigger from the field label even without a placeholder", () => {
        const { context } = makeStubFormContext();
        const wrapper = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday", native: false },
            ...withForm(context),
        });

        // aria-label carries the accessible name so reka's dialog labelling
        // (aria-labelledby -> trigger) resolves to the label too; an empty
        // trigger otherwise has no name and the dialog fails axe.
        expect(wrapper.find('[data-slot="popover-trigger"]').attributes("aria-label")).toBe("Birthday");
    });

    it("renders a calendar icon so an empty placeholder-less trigger is never blank, keeping the accessible name label-derived", () => {
        const { context } = makeStubFormContext();
        const wrapper = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday", native: false },
            ...withForm(context),
        });

        // The icon is decorative composition (always present in calendar
        // mode); the accessible name stays the field label, never the icon
        // or the placeholder.
        const trigger = wrapper.find('[data-slot="popover-trigger"]');
        expect(trigger.find("svg").exists()).toBe(true);
        expect(trigger.find("svg").attributes("aria-hidden")).toBe("true");
        expect(trigger.attributes("aria-label")).toBe("Birthday");
    });

    it("keeps the placeholder visual-only: the accessible name stays the label when both exist", () => {
        const { context } = makeStubFormContext();
        const wrapper = mount(OrielDatePicker, {
            props: { name: "birthday", label: "Birthday", native: false, placeholder: "Select a date" },
            ...withForm(context),
        });

        const trigger = wrapper.find('[data-slot="popover-trigger"]');
        expect(trigger.attributes("aria-label")).toBe("Birthday");
        expect(trigger.text()).toContain("Select a date");
    });

    it("shows the field error", () => {
        const { context, errors } = makeStubFormContext();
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
        const { context } = makeStubFormContext();
        const wrapper = mount(OrielRadio, {
            props: { name: "contact", label: "Preferred contact", options, descriptions: { phone: "We may call you" } },
            ...withForm(context),
        });

        expect(wrapper.findAll('[data-slot="radio-group-item"]').length).toBe(2);
        expect(wrapper.find('[data-slot="radio-group"]').attributes("aria-labelledby")).toBeTruthy();
        expect(wrapper.text()).toContain("We may call you");
    });

    it("writes the chosen value and validates on change when live", () => {
        const { context, values, validated } = makeStubFormContext();
        const wrapper = mount(OrielRadio, { props: { name: "contact", options, live: true }, ...withForm(context) });

        wrapper.findComponent(RadioGroup).vm.$emit("update:modelValue", "phone");

        expect(values.contact).toBe("phone");
        expect(validated).toEqual(["contact"]);
    });

    it("lays out inline when inline is set", () => {
        const { context } = makeStubFormContext();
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
        const { context, values, validated } = makeStubFormContext({ interests: [] });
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

    it("flows columns down each column by default, as v5's GridDirection::Column, and across rows under 'row'", () => {
        const { context } = makeStubFormContext();
        const group = (props: Record<string, unknown>) =>
            mount(OrielCheckboxList, { props: { name: "interests", label: "Interests", options, ...props }, ...withForm(context) }).get('[role="group"][aria-labelledby]').element as HTMLElement;

        const down = group({ columns: 2 });
        const across = group({ columns: 2, gridDirection: "row" });
        const single = group({});

        // A bare count applies from lg, as v5's columns(2) is ['lg' => 2] (ADR-0163 amendment 13).
        expect([...down.classList]).toEqual(expect.arrayContaining(["columns-1", "lg:columns-2"]));
        expect(down.className).not.toContain("grid");
        expect([...across.classList]).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "lg:grid-cols-2"]));
        expect(across.className).not.toContain("columns-");
        expect(single.getAttribute("style")).toBeNull();
        expect(single.className).toContain("grid");
    });

    it("flows more than four columns per breakpoint, as v5's columns(5) from lg does", () => {
        const { context } = makeStubFormContext();
        const group = mount(OrielCheckboxList, { props: { name: "interests", label: "Interests", options, columns: { lg: 5, "2xl": 12 } }, ...withForm(context) }).get('[role="group"][aria-labelledby]').element as HTMLElement;

        expect([...group.classList]).toEqual(expect.arrayContaining(["columns-1", "lg:columns-5", "2xl:columns-12"]));
    });

    it("draws each option's description under its label and names the checkbox by it", () => {
        const { context } = makeStubFormContext();
        const wrapper = mount(OrielCheckboxList, {
            props: { name: "interests", options, descriptions: { offers: "Discounts and promotions" } },
            ...withForm(context),
        });
        const rows = wrapper.findAll('[data-slot="checkbox-list-option"]');
        const described = rows[1]!;
        const description = described.get('[data-slot="field-description"]');

        expect(description.text()).toBe("Discounts and promotions");
        expect(described.get('[role="checkbox"]').attributes("aria-describedby")).toBe(description.attributes("id"));
        expect(rows[0]!.find('[data-slot="field-description"]').exists()).toBe(false);
        expect(rows[0]!.get('[role="checkbox"]').attributes("aria-describedby")).toBeUndefined();
    });

    // R1-11: aria-describedby is a space separated id list, so an id built from "New York" named two ids that do not exist.
    it("names the checkbox by its description when the option's value holds a space", () => {
        const { context } = makeStubFormContext();
        const wrapper = mount(OrielCheckboxList, {
            props: { name: "city", options: [{ value: "New York", label: "New York" }, { value: "Oslo", label: "Oslo" }], descriptions: { "New York": "The big one" } },
            ...withForm(context),
        });
        const row = wrapper.findAll('[data-slot="checkbox-list-option"]')[0]!;
        const describedBy = row.get('[role="checkbox"]').attributes("aria-describedby")!;

        expect(describedBy).not.toMatch(/\s/);
        expect(row.get(`[id="${describedBy}"]`).text()).toBe("The big one");
        expect(row.get('[role="checkbox"]').attributes("id")).not.toMatch(/\s/);
    });

    it("aggregates a child-key error under the field (ADR-0027 D2)", () => {
        const { context, errors } = makeStubFormContext({ interests: ["news", "offers"] });
        errors["interests.1"] = "Unavailable interest.";
        const wrapper = mount(OrielCheckboxList, { props: { name: "interests", options }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toContain("Unavailable interest.");
        expect(wrapper.find('[data-slot="field"]').attributes("data-invalid")).toBe("true");
    });

    // The positive control the suppression above needs: with no error in the bag
    // at all, neither the message region nor the invalid flag appears, so the
    // assertion pair proves a reaction to the child key rather than a field that
    // always paints itself red.
    it("renders no error region and no invalid flag when the bag is empty", () => {
        const { context } = makeStubFormContext({ interests: ["news"] });
        const wrapper = mount(OrielCheckboxList, { props: { name: "interests", options }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="field"]').attributes("data-invalid")).toBeUndefined();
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

    // reka opens the suggestions listbox on focus in a real browser, which a
    // headless DOM does not simulate, but typing DOES open it and render the
    // filtered options; these drive the interaction through the query. The open,
    // settled listbox and its axe pass are covered by the playground browser suite.
    async function tick(): Promise<void> {
        await flushPromises();
        await nextTick();
    }

    async function type(wrapper: VueWrapper, value: string): Promise<void> {
        const input = wrapper.find("input");
        (input.element as HTMLInputElement).value = value;
        await input.trigger("input");
        await tick();
    }

    // The multi-app duplicate-id hazard, twin of the OrielSelect pin in
    // tests/select-breadth.test.ts. `useId()` is unique per app instance, so two Oriel apps on one
    // page mint the same id and a document-wide lookup would bind both mounts' open-on-click
    // listeners to whichever rendered first.
    it("opens the SECOND mount's own suggestion list from its own input", async () => {
        const first = mount(OrielTagsInput, { props: { name: "skills", suggestions: ["PHP"] }, attachTo: document.body });
        const second = mount(OrielTagsInput, { props: { name: "skills", suggestions: ["Rust"] }, attachTo: document.body });

        expect(first.find("input").attributes("id")).toBe(second.find("input").attributes("id"));

        await second.find("input").trigger("click");
        await tick();

        expect(second.find('[data-oriel-tag-suggestion="Rust"]').exists()).toBe(true);
        expect(first.find("[data-oriel-tag-listbox]").exists()).toBe(false);

        first.unmount();
        second.unmount();
    });

    it("narrows the rendered suggestions as the query fills in", async () => {
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", suggestions: ["PHP", "Vue", "Laravel"] }, attachTo: document.body });

        await type(wrapper, "la");
        expect(document.querySelectorAll("[data-oriel-tag-suggestion]")).toHaveLength(1);
        expect(document.querySelector('[data-oriel-tag-suggestion="Laravel"]')).not.toBeNull();

        wrapper.unmount();
    });

    it("commits a pointer-clicked suggestion as a tag", async () => {
        const { context, values } = makeStubFormContext();
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", suggestions: ["PHP", "Vue", "Laravel"] }, attachTo: document.body, ...withForm(context) });

        await type(wrapper, "la");
        (document.querySelector('[data-oriel-tag-suggestion="Laravel"]') as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await tick();

        expect(values.skills).toEqual(["Laravel"]);
        wrapper.unmount();
    });

    it("commits typed free text on Enter, preserving a value that is not a suggestion", async () => {
        const { context, values } = makeStubFormContext();
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", suggestions: ["PHP", "Vue"] }, attachTo: document.body, ...withForm(context) });

        await type(wrapper, "GraphQL");
        await wrapper.find("input").trigger("keydown", { key: "Enter" });
        await tick();

        expect(values.skills).toEqual(["GraphQL"]);
        wrapper.unmount();
    });

    it("commits free text on a plain Enter even when the typed partial matches a suggestion", async () => {
        // The crux of the conditional-Enter glue: "la" auto-highlights "Laravel",
        // but a plain Enter (no arrow roving) commits the literal typed text.
        const { context, values } = makeStubFormContext();
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", suggestions: ["PHP", "Vue", "Laravel"] }, attachTo: document.body, ...withForm(context) });

        await type(wrapper, "la");
        await wrapper.find("input").trigger("keydown", { key: "Enter" });
        await tick();

        expect(values.skills).toEqual(["la"]);
        wrapper.unmount();
    });

    it("commits the highlighted suggestion when Enter follows arrow-key roving", async () => {
        const { context, values } = makeStubFormContext();
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", suggestions: ["PHP", "Vue", "Laravel"] }, attachTo: document.body, ...withForm(context) });

        await type(wrapper, "la");
        await wrapper.find("input").trigger("keydown", { key: "ArrowDown" });
        await tick();
        await wrapper.find("input").trigger("keydown", { key: "Enter" });
        await tick();

        expect(values.skills).toEqual(["Laravel"]);
        wrapper.unmount();
    });

    it("keeps the listbox closed on an empty query when showSuggestionsWhenEmpty is off, opening it once the user types", async () => {
        const wrapper = mount(OrielTagsInput, {
            props: { name: "skills", suggestions: ["PHP", "Vue", "Laravel"], showSuggestionsWhenEmpty: false },
            attachTo: document.body,
        });

        expect(document.querySelectorAll("[data-oriel-tag-suggestion]")).toHaveLength(0);
        await type(wrapper, "vu");
        expect(document.querySelector('[data-oriel-tag-suggestion="Vue"]')).not.toBeNull();

        wrapper.unmount();
    });

    it("writes the tag array and validates on change when live", async () => {
        const { context, values, validated } = makeStubFormContext();
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", live: true }, attachTo: document.body, ...withForm(context) });

        // A commit writes the shared model, which re-validates a live field.
        await type(wrapper, "PHP");
        await wrapper.find("input").trigger("keydown", { key: "Enter" });
        await tick();

        expect(values.skills).toEqual(["PHP"]);
        expect(validated).toEqual(["skills"]);
        wrapper.unmount();
    });

    it("aggregates a child-key error under the field (ADR-0027 D2)", () => {
        const { context, errors } = makeStubFormContext();
        errors["skills.1"] = "Duplicate skill.";
        const wrapper = mount(OrielTagsInput, { props: { name: "skills", default: ["PHP", "PHP"] }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toContain("Duplicate skill.");
        expect(wrapper.find('[data-slot="field"]').attributes("data-invalid")).toBe("true");
    });
});

describe("OrielKeyValue adapter", () => {
    it("seeds rows from its object value and syncs edits into the model", async () => {
        const { context, values } = makeStubFormContext({ metadata: { role: "admin" } });
        const wrapper = mount(OrielKeyValue, { props: { name: "metadata" }, ...withForm(context) });

        const keys = wrapper.findAll('[aria-label="Key"]');
        expect(keys.length).toBe(1);
        expect((keys[0]?.element as HTMLInputElement).value).toBe("role");

        await wrapper.find('[aria-label="Value"]').setValue("owner");
        expect(values.metadata).toEqual({ role: "owner" });
    });

    it("shows keyPlaceholder and valuePlaceholder in the inputs, keeping the labels as their names", () => {
        const { context } = makeStubFormContext({ metadata: { role: "admin" } });
        const placed = mount(OrielKeyValue, {
            props: { name: "metadata", keyLabel: "Field", valueLabel: "Content", keyPlaceholder: "e.g. role", valuePlaceholder: "e.g. admin" },
            ...withForm(context),
        });

        expect(placed.find('[aria-label="Field"]').attributes("placeholder")).toBe("e.g. role");
        expect(placed.find('[aria-label="Content"]').attributes("placeholder")).toBe("e.g. admin");

        // Unset, each label stands in.
        const labelled = mount(OrielKeyValue, { props: { name: "metadata", keyLabel: "Field", valueLabel: "Content" }, ...withForm(context) });

        expect(labelled.find('[aria-label="Field"]').attributes("placeholder")).toBe("Field");
        expect(labelled.find('[aria-label="Content"]').attributes("placeholder")).toBe("Content");
    });

    it("adds and removes rows", async () => {
        const { context } = makeStubFormContext({ metadata: { role: "admin" } });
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
        const { context, values } = makeStubFormContext({ metadata: { role: "admin" } });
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

    // R1-07: a stored null drew the word "null" and the first edit of any row saved it.
    it("draws a stored null as an empty value and never writes the word null", async () => {
        const { context, values } = makeStubFormContext({ metadata: { color: null, size: "L" } });
        const wrapper = mount(OrielKeyValue, { props: { name: "metadata" }, ...withForm(context) });

        const valueInputs = wrapper.findAll('[aria-label="Value"]').map((input) => (input.element as HTMLInputElement).value);
        expect(valueInputs).toEqual(["", "L"]);

        await wrapper.findAll('[aria-label="Value"]')[1]?.setValue("XL");

        expect(values.metadata).toEqual({ color: "", size: "XL" });
    });

    it("reorders rows with the arrow keys when reorderable", async () => {
        const { context, values } = makeStubFormContext({ metadata: { a: "1", b: "2" } });
        const wrapper = mount(OrielKeyValue, {
            props: { name: "metadata", reorderable: true, translations: { reorder: "Reorder row" } },
            ...withForm(context),
        });

        const grips = wrapper.findAll('[aria-label="Reorder row"]');
        expect(grips.length).toBe(2);
        await grips[0]?.trigger("keydown", { key: "ArrowDown" });

        expect(Object.keys(values.metadata as Record<string, string>)).toEqual(["b", "a"]);
    });

    it("reverts Sortable's own move on a pointer drop and applies the new order through state", async () => {
        const { context, values } = makeStubFormContext({ metadata: { a: "1", b: "2", c: "3" } });
        const wrapper = mount(OrielKeyValue, { props: { name: "metadata", reorderable: true }, attachTo: document.body, ...withForm(context) });

        await nextTick();

        const container = wrapper.find('[data-slot="key-value-rows"]').element as HTMLElement;
        const sortable = Sortable.get(container);

        expect(sortable).toBeTruthy();

        const options = (sortable as unknown as { options: { onStart?: (event: unknown) => void; onUpdate: (event: unknown) => void; onEnd?: (event: unknown) => void } }).options;
        const order = () => wrapper.findAll('[aria-label="Key"]').map((input) => (input.element as HTMLInputElement).value);
        const rows = Array.from(container.children) as HTMLElement[];
        const moved = rows[2]!;

        expect(order()).toEqual(["a", "b", "c"]);

        options.onStart?.({ item: moved });
        container.insertBefore(moved, rows[0]!);
        options.onUpdate({ from: container, item: moved, oldIndex: 2, newIndex: 0 });
        options.onEnd?.({ from: container, item: moved, oldIndex: 2, newIndex: 0 });

        expect(Array.from(container.querySelectorAll<HTMLInputElement>('[aria-label="Key"]')).map((input) => input.value)).toEqual(["a", "b", "c"]);

        await nextTick();

        expect(order()).toEqual(["c", "a", "b"]);
        expect(Object.keys(values.metadata as Record<string, string>)).toEqual(["c", "a", "b"]);
        wrapper.unmount();
    });

    it("aggregates a child-key error under the field (ADR-0027 D2)", () => {
        const { context, errors } = makeStubFormContext({ metadata: { role: "x" } });
        errors["metadata.role"] = "Invalid role.";
        const wrapper = mount(OrielKeyValue, { props: { name: "metadata" }, ...withForm(context) });

        expect(wrapper.find('[data-slot="field-error"]').text()).toContain("Invalid role.");
    });

    // All four default true (the wire omits them at that default), so a seeded row is fully
    // editable and both buttons render with no props set: the positive control every suppression
    // below needs.
    it("defaults editableKeys, editableValues, addable, and deletable all to true when absent from the wire", () => {
        const { context } = makeStubFormContext({ metadata: { role: "admin" } });
        const wrapper = mount(OrielKeyValue, { props: { name: "metadata" }, ...withForm(context) });

        expect(wrapper.find('[aria-label="Key"]').attributes("readonly")).toBeUndefined();
        expect(wrapper.find('[aria-label="Value"]').attributes("readonly")).toBeUndefined();
        expect(wrapper.findAll("button").map((button) => button.text())).toContain("Add row");
        expect(wrapper.find('[aria-label="Remove row"]').exists()).toBe(true);
    });

    it("renders a locked key as readonly rather than disabled, keeping it focusable and announced", async () => {
        const { context, values } = makeStubFormContext({ metadata: { role: "admin" } });
        const wrapper = mount(OrielKeyValue, { props: { name: "metadata", editableKeys: false }, ...withForm(context) });

        const key = wrapper.find('[aria-label="Key"]');
        // readonly, not disabled: a disabled input drops out of the tab order, the defect this
        // divergence from v5 avoids.
        expect(key.attributes("readonly")).toBeDefined();
        expect(key.attributes("disabled")).toBeUndefined();

        // The value stays editable; the lock is scoped to the key alone.
        const value = wrapper.find('[aria-label="Value"]');
        expect(value.attributes("readonly")).toBeUndefined();

        await value.setValue("owner");
        expect(values.metadata).toEqual({ role: "owner" });
    });

    it("renders a locked value as readonly rather than disabled", () => {
        const { context } = makeStubFormContext({ metadata: { role: "admin" } });
        const wrapper = mount(OrielKeyValue, { props: { name: "metadata", editableValues: false }, ...withForm(context) });

        const value = wrapper.find('[aria-label="Value"]');
        expect(value.attributes("readonly")).toBeDefined();
        expect(value.attributes("disabled")).toBeUndefined();

        // The key stays editable; the lock is scoped to the value alone.
        expect(wrapper.find('[aria-label="Key"]').attributes("readonly")).toBeUndefined();
    });

    it("drops the add-row button entirely when addable is false, even with rows already present", () => {
        const { context } = makeStubFormContext({ metadata: { role: "admin" } });
        const wrapper = mount(OrielKeyValue, {
            props: { name: "metadata", addable: false, addActionLabel: "Add row" },
            ...withForm(context),
        });

        expect(wrapper.findAll("button").map((button) => button.text())).not.toContain("Add row");
        // The row itself is unaffected: this is the button suppressed, not the field.
        expect(wrapper.find('[aria-label="Key"]').exists()).toBe(true);
    });

    it("drops the per-row remove button entirely when deletable is false, even with rows already present", () => {
        const { context } = makeStubFormContext({ metadata: { role: "admin" } });
        const wrapper = mount(OrielKeyValue, {
            props: { name: "metadata", deletable: false, translations: { remove: "Remove row" } },
            ...withForm(context),
        });

        expect(wrapper.find('[aria-label="Remove row"]').exists()).toBe(false);
        expect(wrapper.find('[aria-label="Key"]').exists()).toBe(true);
    });
});

// hiddenLabel() reaches these group-label fields through the same shared concern: the group's
// FieldLabel stays in the DOM naming the group via aria-labelledby and only goes visually sr-only.
describe("hiddenLabel on a group-label field", () => {
    it("applies to date picker, radio, checkbox list, tags input, and key value", () => {
        const { context } = makeStubFormContext({ metadata: { role: "admin" } });
        const radioOptions = [{ value: "email", label: "Email" }];
        const checkboxOptions = [{ value: "news", label: "News" }];

        const mounts = [
            mount(OrielDatePicker, { props: { name: "birthday", label: "Birthday", hiddenLabel: true }, ...withForm(context) }),
            mount(OrielRadio, {
                props: { name: "contact", label: "Preferred contact", options: radioOptions, hiddenLabel: true },
                ...withForm(context),
            }),
            mount(OrielCheckboxList, {
                props: { name: "interests", label: "Interests", options: checkboxOptions, hiddenLabel: true },
                ...withForm(context),
            }),
            mount(OrielTagsInput, { props: { name: "skills", label: "Skills", hiddenLabel: true } }),
            mount(OrielKeyValue, { props: { name: "metadata", label: "Metadata", hiddenLabel: true }, ...withForm(context) }),
        ];

        for (const wrapper of mounts) {
            const label = wrapper.find('[data-slot="field-label"]');
            expect(label.exists()).toBe(true);
            expect(label.classes()).toContain("sr-only");
        }
    });

    it("leaves the group label visible without the flag", () => {
        const { context } = makeStubFormContext();
        const wrapper = mount(OrielRadio, {
            props: { name: "contact", label: "Preferred contact", options: [{ value: "email", label: "Email" }] },
            ...withForm(context),
        });

        expect(wrapper.find('[data-slot="field-label"]').classes()).not.toContain("sr-only");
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
