import { describe, expect, it } from "vitest";
import { frameProps } from "@/lib/fieldProps";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielBuilder from "@/components/OrielBuilder.vue";
import OrielCheckbox from "@/components/OrielCheckbox.vue";
import OrielCheckboxList from "@/components/OrielCheckboxList.vue";
import OrielColorPicker from "@/components/OrielColorPicker.vue";
import OrielDatePicker from "@/components/OrielDatePicker.vue";
import OrielDateTimePicker from "@/components/OrielDateTimePicker.vue";
import OrielFileUpload from "@/components/OrielFileUpload.vue";
import OrielKeyValue from "@/components/OrielKeyValue.vue";
import OrielMarkdownEditor from "@/components/OrielMarkdownEditor.vue";
import OrielRadio from "@/components/OrielRadio.vue";
import OrielRepeater from "@/components/OrielRepeater.vue";
import OrielRichEditor from "@/components/OrielRichEditor.vue";
import OrielSelect from "@/components/OrielSelect.vue";
import OrielTagsInput from "@/components/OrielTagsInput.vue";
import OrielTextarea from "@/components/OrielTextarea.vue";
import OrielTextEntry from "@/components/OrielTextEntry.vue";
import OrielTextInput from "@/components/OrielTextInput.vue";
import OrielTimePicker from "@/components/OrielTimePicker.vue";
import OrielToggle from "@/components/OrielToggle.vue";

/**
 * The guard for `src/lib/fieldProps.ts`. Those adapters take their shared props from an imported
 * type, and Vue's SFC compiler must resolve the import to generate the runtime prop declarations.
 * If resolution stopped working, `vue-tsc` would still pass and every shared key would silently
 * fall through as a DOM attribute, so this asserts the runtime declarations. Swapping the imported
 * type for an unresolvable local fails both cases.
 */
const FIELD_KEYS = ["name", "label", "helperText", "disabled", "required", "live", "hiddenLabel"];
const AFFIX_KEYS = ["prefix", "suffix", "prefixIcon", "suffixIcon", "prefixIconColor", "suffixIconColor"];

function declaredProps(component: unknown): string[] {
    return Object.keys((component as { props?: Record<string, unknown> }).props ?? {});
}

const sharingFieldProps: Array<[string, unknown]> = [
    ["OrielBuilder", OrielBuilder],
    ["OrielCheckbox", OrielCheckbox],
    ["OrielCheckboxList", OrielCheckboxList],
    ["OrielColorPicker", OrielColorPicker],
    ["OrielDatePicker", OrielDatePicker],
    ["OrielDateTimePicker", OrielDateTimePicker],
    ["OrielFileUpload", OrielFileUpload],
    ["OrielKeyValue", OrielKeyValue],
    ["OrielMarkdownEditor", OrielMarkdownEditor],
    ["OrielRadio", OrielRadio],
    ["OrielRepeater", OrielRepeater],
    ["OrielRichEditor", OrielRichEditor],
    ["OrielSelect", OrielSelect],
    ["OrielTagsInput", OrielTagsInput],
    ["OrielTextarea", OrielTextarea],
    ["OrielTextInput", OrielTextInput],
    ["OrielTimePicker", OrielTimePicker],
    ["OrielToggle", OrielToggle],
];

const sharingAffixProps: Array<[string, unknown]> = [
    ["OrielAffixes", OrielAffixes],
    ["OrielColorPicker", OrielColorPicker],
    ["OrielDatePicker", OrielDatePicker],
    ["OrielDateTimePicker", OrielDateTimePicker],
    ["OrielSelect", OrielSelect],
    ["OrielTextEntry", OrielTextEntry],
    ["OrielTextInput", OrielTextInput],
    ["OrielTimePicker", OrielTimePicker],
];

describe("the shared field prop types reach the runtime declarations", () => {
    it.each(sharingFieldProps)("%s declares every OrielFieldProps key", (_name, component) => {
        const declared = declaredProps(component);

        for (const key of FIELD_KEYS) {
            expect(declared).toContain(key);
        }
    });

    it.each(sharingAffixProps)("%s declares every OrielAffixProps key", (_name, component) => {
        const declared = declaredProps(component);

        for (const key of AFFIX_KEYS) {
            expect(declared).toContain(key);
        }
    });

    it("still declares each adapter's own props beside the shared ones", () => {
        // The positive control for the assertions above: an intersection that
        // silently dropped the inline half would leave these missing.
        expect(declaredProps(OrielTextInput)).toContain("inputType");
        expect(declaredProps(OrielSelect)).toContain("optionsUrl");
        expect(declaredProps(OrielRepeater)).toContain("addActionLabel");
        expect(declaredProps(OrielToggle)).toContain("default");
    });
});

describe("frameProps (R1-09)", () => {
    it("reads the eleven frame keys off the props and the node's slots", () => {
        const slots = { "above-label": [{ type: "text", props: { content: "x" } }] };
        const props = {
            label: "L",
            hiddenLabel: true,
            inlineLabel: true,
            required: true,
            helperText: "H",
            hint: "h",
            hintIcon: "i",
            hintIconTooltip: "t",
            hintColor: "c",
            extraFieldWrapperAttributes: { "data-x": "1" },
            name: "not forwarded",
            node: { type: "text-input", slots },
        };

        expect(frameProps(props)).toEqual({
            label: "L",
            hiddenLabel: true,
            inlineLabel: true,
            required: true,
            helperText: "H",
            hint: "h",
            hintIcon: "i",
            hintIconTooltip: "t",
            hintColor: "c",
            extraFieldWrapperAttributes: { "data-x": "1" },
            slots,
        });
    });
});
