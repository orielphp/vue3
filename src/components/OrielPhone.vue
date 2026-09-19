<script setup lang="ts">
import { computed, useId } from "vue";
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
 * The telephone field (ADR-0076): a country dial-code picker beside a national
 * number input, submitting one canonical E.164 string.
 *
 * NO LIBRARY, WHICH WAS THE DECISION RATHER THAN THE DEFAULT. `intl-tel-input`
 * is what the consumer vendors and it fails rule 2's interlock test rather than
 * its weight test: it owns its own markup, 306 `.iti` CSS rules and four flag
 * sprites, which is precisely the hand-rolled lookalike rule 2 refuses.
 * `libphonenumber-js` would have cleared the bar and was declined on scope: its
 * contribution is per-country VALIDITY, and validity belongs to the FormRequest
 * under ADR-0005 and ADR-0073 — which is where the consumer puts it too, with
 * `propaganistas/laravel-phone` on the server while its dominant client field
 * ignores the library's validator entirely.
 *
 * THE PICKER IS THE PLATFORM'S OWN `<select>`, on the ADR-0049 ColorPicker
 * precedent: a control whose keyboard model and screen-reader announcement are
 * the browser's problem rather than ours, with typeahead over 242 options for
 * free and a real native list on mobile. It also sidesteps the standing
 * open-listbox axe wall, where an open reka `Select` puts `aria-hidden` on the
 * page behind it and no browser test can scan the open state.
 *
 * TWO CONTROLS, TWO NAMES. The field label can only name one of them, so the
 * picker carries its own composed accessible name — the same divergence the
 * ColorPicker's swatch and the DatePicker's trigger take, and an unnamed select
 * is an axe failure that "the label names the other control" does not fix.
 *
 * WHAT SPLITTING CANNOT DO, stated rather than discovered. Eleven calling codes
 * are shared and `+1` covers twenty-five countries, so reading a STORED value
 * back into a country is a longest-prefix best effort. It decides which country
 * the picker shows and never what is submitted, and `defaultCountry` breaks the
 * tie for the country the application actually cares about.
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

/** Longest dial code first, so `+1` never shadows a longer code that also matches. */
const byLengthDescending = computed(() =>
    [...countries.value].sort((a, b) => b.dial.length - a.dial.length),
);

/** The dial code a stored value starts with, or undefined when it starts with none. */
const matchedDial = computed<string | undefined>(() => {
    if (!model.value.startsWith("+")) {
        return undefined;
    }

    return byLengthDescending.value.find((country) => model.value.startsWith(country.dial))?.dial;
});

/**
 * The country the picker shows. A shared dial code resolves to `defaultCountry`
 * when that country is one of the sharers, else the first in the list, which is
 * the same deterministic rule core applies server-side.
 */
const selectedCountry = computed<string>({
    get() {
        const dial = matchedDial.value;

        if (dial === undefined) {
            return fallbackCountry.value;
        }

        const sharers = countries.value.filter((country) => country.dial === dial);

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

        // Changing the country re-dials the SAME national number rather than
        // clearing it, which is what a reader correcting a wrong flag means.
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
 * The national part: everything after the matched dial code. A value that
 * matches no dial code is shown whole rather than hidden, so a number stored
 * before this field existed is visible and editable instead of silently blank.
 */
const national = computed<string>({
    get() {
        const dial = matchedDial.value;

        if (dial === undefined) {
            return model.value.replace(/^\+/, "");
        }

        return model.value.slice(dial.length);
    },
    set(typed) {
        // E.164 IS DIGITS. The reader may type spaces, dashes or parentheses out
        // of habit and they are dropped here rather than at submit, so what the
        // field holds and what the body carries are the same string at every
        // moment. This is the line the consumer does not hold: its own value
        // keeps the reader's spaces on one of two submission paths.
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
                <!-- WIDTH IS CAPPED AND MEASURED, not left to the content. The
                     vendored wrapper is `w-fit`, so an unconstrained select sizes to
                     its widest option — and with the full 242-country list the
                     widest is "South Georgia & South Sandwich Islands (+500)". At
                     390px that measured 350px of select against 22px of number
                     input, with the row overflowing (380 scroll against 326 client).
                     An explicit width makes the row's geometry independent of which
                     countries the author curated, and `truncate` ellipsizes the few
                     names that do not fit rather than pushing the number out. -->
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
            <!-- The selected dial code, announced with the number input so a reader
                 who never opens the picker still knows what the value begins with. -->
            <span :id="`${countryId}-dial`" class="sr-only">{{ selectedDial }}</span>
        </template>
    </OrielFieldFrame>
</template>
