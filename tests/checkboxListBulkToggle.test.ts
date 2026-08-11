import type { VueWrapper } from "@vue/test-utils";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import { describe, expect, it } from "vitest";
import type { OrielFormContext } from "@/index";
import { OrielCheckboxList, orielFormKey } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

// The same lightweight OrielFormContext stub the other adapter suites use
// (tests/form-field-wave.test.ts, tests/fields.test.ts, ...), duplicated
// locally per that established convention. It puts a real reactive bag behind
// the field, so every assertion below reads the MODEL VALUE the field would
// actually submit, never checkbox DOM state as a proxy for it.
function makeContext(initial: Record<string, unknown> = {}) {
    const values = reactive<Record<string, unknown>>({ ...initial });

    const context: OrielFormContext = {
        value: (name) => values[name],
        setValue: (name, value) => {
            values[name] = value;
        },
        errorFor: () => undefined,
        errorsFor: () => [],
        errorKeysFor: () => [],
        validate: () => {},
        clearErrors: () => {},
        validateOnly: () => {},
    };

    return { context, values };
}

function withForm(context: OrielFormContext) {
    return { global: { provide: { [orielFormKey]: context } } };
}

const options = [
    { value: "php", label: "PHP" },
    { value: "vue", label: "Vue" },
    { value: "rust", label: "Rust" },
];

function findButton(wrapper: VueWrapper, text: string) {
    const button = wrapper.findAll("button").find((candidate) => candidate.text() === text);

    if (!button) {
        throw new Error(`No button with text "${text}"`);
    }

    return button;
}

async function search(wrapper: VueWrapper, query: string): Promise<void> {
    await wrapper.find('input[aria-label="Start typing to search…"]').setValue(query);
}

// *** THE HIGHEST-RISK BEHAVIOUR IN THIS ADAPTER ***. Filament v5's own
// toggleAllCheckboxes() iterates visibleCheckboxListOptions, never the full
// option list, so select-all and deselect-all must scope to whatever the
// filter currently shows. A naive "toggle every option" implementation is
// indistinguishable from the correct one until a reader searches first, and
// only then does it submit values the reader never saw — which is why every
// assertion below reads the array the field would actually submit, not which
// checkboxes happen to be painted.
describe("OrielCheckboxList bulk toggle scoping", () => {
    it("select-all with no filter active selects every enabled option", async () => {
        const { context, values } = makeContext({ interests: [] });
        const wrapper = mount(OrielCheckboxList, {
            props: { name: "interests", options, bulkToggleable: true, searchable: true },
            ...withForm(context),
        });

        await findButton(wrapper, "Select all").trigger("click");

        expect([...(values.interests as string[])].sort()).toEqual(["php", "rust", "vue"]);
    });

    it("select-all under an active filter selects only the options the filter currently shows", async () => {
        const { context, values } = makeContext({ interests: [] });
        const wrapper = mount(OrielCheckboxList, {
            props: { name: "interests", options, bulkToggleable: true, searchable: true },
            ...withForm(context),
        });

        await search(wrapper, "vu");
        await findButton(wrapper, "Select all").trigger("click");

        expect(values.interests).toEqual(["vue"]);
    });

    it("keeps a selection made before the filter, and hidden by it, selected through a filtered select-all", async () => {
        // php was selected before anyone typed a query. The query below hides
        // it, and select-all must neither drop it nor re-derive it: it simply
        // never touches an option it cannot currently see.
        const { context, values } = makeContext({ interests: ["php"] });
        const wrapper = mount(OrielCheckboxList, {
            props: { name: "interests", options, bulkToggleable: true, searchable: true },
            ...withForm(context),
        });

        await search(wrapper, "vu");
        await findButton(wrapper, "Select all").trigger("click");

        expect([...(values.interests as string[])].sort()).toEqual(["php", "vue"]);
    });

    it("deselect-all under a filter removes only the currently visible selections", async () => {
        const { context, values } = makeContext({ interests: ["php", "vue"] });
        const wrapper = mount(OrielCheckboxList, {
            props: { name: "interests", options, bulkToggleable: true, searchable: true },
            ...withForm(context),
        });

        await search(wrapper, "vu");
        await findButton(wrapper, "Deselect all").trigger("click");

        // vue was visible and is gone; php was hidden by the filter and stays,
        // exactly the asymmetry the doctrine is about.
        expect(values.interests).toEqual(["php"]);
    });

    it("skips a disabled field entirely: neither select-all nor deselect-all toggles anything", async () => {
        const { context, values } = makeContext({ interests: ["php"] });
        const wrapper = mount(OrielCheckboxList, {
            props: { name: "interests", options, bulkToggleable: true, disabled: true },
            ...withForm(context),
        });

        const selectAll = findButton(wrapper, "Select all");
        const deselectAll = findButton(wrapper, "Deselect all");

        // Both buttons carry the disabled attribute, matching every other
        // control on a disabled field.
        expect(selectAll.attributes("disabled")).toBeDefined();
        expect(deselectAll.attributes("disabled")).toBeDefined();

        // And even so, the model stays exactly as seeded: nothing is added by
        // select-all, nothing is removed by deselect-all. There is no
        // per-option disabled on the wire (CheckboxList options normalise to
        // value/label only), so the field-level flag is the one "disabled"
        // state a checkbox here ever carries, and both toggles refuse to act
        // on any option while it is set.
        await selectAll.trigger("click");
        await deselectAll.trigger("click");

        expect(values.interests).toEqual(["php"]);
    });
});
