<script setup lang="ts">
import { computed, ref, useId } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useOrielField } from "@/composables/orielForm";

interface PhoneCountry {
    value: string;
    label: string;
    dial: string;
}

/**
 * The telephone field: a country dial-code picker beside a national number input, submitting one
 * canonical E.164 string.
 *
 * No library. `intl-tel-input` owns its own markup, CSS and flag sprites, a hand-rolled lookalike
 * of controls Oriel already vendors. `libphonenumber-js` contributes per-country validity, which
 * belongs in the FormRequest (for example with `propaganistas/laravel-phone`).
 *
 * The picker is the platform's `<select>`, as the ColorPicker's swatch is the platform's colour
 * input: its keyboard model and announcement are the browser's, with typeahead over the options
 * and a native list on mobile. It also avoids the open-listbox axe problem, where an open reka
 * `Select` puts `aria-hidden` on the page behind it.
 *
 * Two controls, two names: the field label can name only one, so the picker carries its own
 * composed accessible name, as the ColorPicker's swatch and the DatePicker's trigger do.
 *
 * Eleven calling codes are shared and `+1` covers twenty-five countries, so reading a stored value
 * back into a country is a longest-prefix best effort. It decides which country the picker shows,
 * never what is submitted, and `defaultCountry` breaks the tie.
 */
defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
    default?: string;
    countries?: PhoneCountry[];
    defaultCountry?: string;
    node?: OrielNode;
}>();

const id = useId();
const countryId = useId();
const { model, error, errors, validate, blurred } = useOrielField<string>(() => props.name, props.default ?? "");

const countries = computed<PhoneCountry[]>(() => props.countries ?? []);

// A modal's fillForm() or a reactive $set() can write null over the seed.
const stored = computed(() => (typeof model.value === "string" ? model.value : ""));

/** Longest dial code first, so `+1` never shadows a longer code that also matches. */
const byLengthDescending = computed(() =>
    [...countries.value].sort((a, b) => b.dial.length - a.dial.length),
);

const matchedDial = computed<string | undefined>(() => {
    if (!stored.value.startsWith("+")) {
        return undefined;
    }

    return byLengthDescending.value.find((country) => stored.value.startsWith(country.dial))?.dial;
});

/** The reader's last pick, which an empty number cannot carry in the value. */
const picked = ref<string | undefined>();

/**
 * The country the picker shows. A shared dial code resolves to the reader's pick, then to
 * `defaultCountry` when it is one of the sharers, else the first in the list, the rule core
 * applies server side.
 */
const selectedCountry = computed<string>({
    get() {
        const dial = matchedDial.value;

        if (dial === undefined) {
            return picked.value ?? fallbackCountry.value;
        }

        const sharers = countries.value.filter((country) => country.dial === dial);

        if (picked.value !== undefined && sharers.some((country) => country.value === picked.value)) {
            return picked.value;
        }

        if (props.defaultCountry !== undefined && sharers.some((country) => country.value === props.defaultCountry)) {
            return props.defaultCountry;
        }

        return sharers[0]?.value ?? fallbackCountry.value;
    },
    set(code) {
        const dial = countries.value.find((country) => country.value === code)?.dial;

        if (dial === undefined) {
            return;
        }

        picked.value = code;

        // Changing the country re-dials the same national number rather than clearing it, which is
        // what correcting a wrong flag means.
        model.value = national.value === "" ? "" : `${dial}${national.value}`;
    },
});

const fallbackCountry = computed(
    () => props.defaultCountry ?? countries.value[0]?.value ?? "",
);

const selectedDial = computed(
    () => countries.value.find((country) => country.value === selectedCountry.value)?.dial ?? "",
);

/**
 * The national part: everything after the matched dial code. A value matching no dial code is
 * shown whole, so a number stored before this field existed is visible and editable rather than
 * blank.
 */
const national = computed<string>({
    get() {
        const dial = matchedDial.value;

        if (dial === undefined) {
            return stored.value.replace(/^\+/, "");
        }

        return stored.value.slice(dial.length);
    },
    set(typed) {
        // E.164 is digits: spaces, dashes and parentheses typed from habit are dropped here rather
        // than at submit, so what the field holds and what the body carries are the same string at
        // every moment.
        const digits = typed.replace(/[^0-9]/g, "");

        model.value = digits === "" ? "" : `${selectedDial.value}${digits}`;
    },
});

const countryLabel = computed(() =>
    props.label === undefined || props.label === "" ? "Country calling code" : `${props.label} country calling code`,
);

function onBlur(): void {
    blurred();

    if (props.live) {
        validate();
    }
}
</script>

<template>
    <OrielFieldFrame
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :required="required"
        :helper-text="helperText"
        :hint="hint"
        :hint-icon="hintIcon"
        :hint-icon-tooltip="hintIconTooltip"
        :hint-color="hintColor"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :error="error"
        :errors="errors"
        :control-id="id"
        :slots="node?.slots"
    >
        <template #control="{ describedBy }">
            <div class="flex min-w-0 items-center gap-2" data-slot="phone-controls">
                <!--
                  The width is capped rather than left to the content. The vendored wrapper is
                  `w-fit`, so an unconstrained select sizes to its widest option ("South Georgia &
                  South Sandwich Islands (+500)"), which at 390px left the number input 22px and
                  overflowed the row. An explicit width makes the row independent of which
                  countries the author curated, and `truncate` ellipsizes the names that do not
                  fit.
                -->
                <NativeSelect
                    :id="countryId"
                    v-model="selectedCountry"
                    class="w-44 shrink-0 truncate"
                    :disabled="disabled"
                    :aria-label="countryLabel"
                    :aria-invalid="error ? true : undefined"
                >
                    <NativeSelectOption
                        v-for="country in countries"
                        :key="country.value"
                        :value="country.value"
                    >
                        {{ country.label }} ({{ country.dial }})
                    </NativeSelectOption>
                </NativeSelect>
                <Input
                    :id="id"
                    v-model="national"
                    data-slot="phone-national"
                    type="tel"
                    inputmode="tel"
                    autocomplete="tel-national"
                    :disabled="disabled"
                    :aria-required="required || undefined"
                    :aria-invalid="error ? true : undefined"
                    :aria-describedby="[describedBy, `${countryId}-dial`].filter(Boolean).join(' ') || undefined"
                    @blur="onBlur"
                />
            </div>
            <!--
              The selected dial code, announced with the number input so a reader who never opens
              the picker knows what the value begins with.
            -->
            <span :id="`${countryId}-dial`" class="sr-only">{{ selectedDial }}</span>
        </template>
    </OrielFieldFrame>
</template>
