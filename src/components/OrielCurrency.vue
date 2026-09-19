<script setup lang="ts">
import { computed, defineAsyncComponent, shallowRef, useId } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";

/**
 * The monetary amount field (ADR-0076).
 *
 * THE VALUE IS A DECIMAL STRING IN MAJOR UNITS and the library speaks NUMBERS,
 * so this component owns the boundary between them. That boundary is the whole
 * point of the field: Filament v5's documented way to capture money is
 * `->mask(RawJs::make('$money($input)'))`, and its own docs admit "Alpine.js
 * will send the entire masked value to the server", with `stripCharacters()` a
 * separate call the author must remember. A field that submits `"$1,234.50"`
 * where it promised `"1234.50"` is the defect this design exists to refuse, so
 * the formatted string is never what leaves here.
 *
 * VERBATIM IS PRESERVED WHERE NOTHING CHANGED. A stored `"1234.50"` round-trips
 * through the library's number as `1234.5`, and writing that back would edit a
 * value the reader never touched — a trailing zero is not a difference worth
 * rewriting someone's data for. So the model is written only when the NUMERIC
 * value actually moves; an untouched field submits exactly the string it was
 * given, which is what ADR-0066's "Oriel converts nothing on the way in" means
 * on a field whose control happens to think in floats.
 *
 * THE LIBRARY IS OPTIONAL AND SO IS ITS CHUNK. `vue-currency-input` is the
 * fourth standing-rule-2 exception, an optional peer dependency reached only
 * through the async component below. A consumer who never renders a currency
 * field downloads none of it, and one who has not installed it at all still
 * gets a working field: the fallback is the same vendored `Input` bound
 * directly to the decimal string, which loses the grouping and the caret
 * arithmetic the exception was granted for and loses nothing else. The value
 * contract is identical on both paths, which is what makes the fallback a
 * degradation rather than a second behaviour.
 */
defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
    default?: string;
    /** ISO 4217, absent at USD per the wire's canonical form. */
    currency?: string;
    locale?: string;
    decimalPlaces?: number;
    allowNegative?: boolean;
    node?: OrielNode;
}>();

const id = useId();
const { model, error, errors, validate, blurred } = useOrielField<string>(() => props.name, props.default ?? "");

const currency = computed(() => props.currency ?? "USD");

/**
 * The fraction digits, read off `Intl` rather than sent. JPY resolves to 0, USD
 * to 2 and BHD to 3 with no table on either side of the wire, which is why
 * `decimalPlaces()` is an override in core rather than the channel.
 */
const places = computed(() => {
    if (props.decimalPlaces !== undefined) {
        return props.decimalPlaces;
    }

    try {
        return new Intl.NumberFormat(props.locale, { style: "currency", currency: currency.value })
            .resolvedOptions().minimumFractionDigits ?? 2;
    } catch {
        // An engine that does not know the code: V8 ships 162 currencies where
        // the server's ICU holds far more, so a code valid on one side can be
        // unknown on the other. Two decimals is the majority shape.
        return 2;
    }
});

const options = computed(() => ({
    currency: currency.value,
    locale: props.locale,
    precision: places.value,
    valueRange: props.allowNegative === true ? undefined : { min: 0 },
    hideGroupingSeparatorOnFocus: false,
    hideCurrencySymbolOnFocus: false,
}));

/** The string value as the library's number, or null when empty. */
const numberValue = computed<number | null>(() => {
    if (model.value === "" || model.value === undefined) {
        return null;
    }

    const parsed = Number(model.value);

    return Number.isNaN(parsed) ? null : parsed;
});

function onControlUpdate(value: number | null): void {
    if (value === null) {
        model.value = "";

        return;
    }

    // Only a real numeric change rewrites the string; see the docblock.
    if (numberValue.value !== null && numberValue.value === value) {
        return;
    }

    model.value = value.toFixed(places.value);
}

function onBlur(): void {
    blurred();

    if (props.live) {
        validate();
    }
}

/**
 * The optional peer dependency, loaded on first render of a currency field.
 * `errorComponent` is deliberately absent: a consumer without the package
 * should get the working fallback below, not an error slot, so the failure is
 * tracked here and the template chooses.
 */
const unavailable = shallowRef(false);

const CurrencyControl = defineAsyncComponent({
    loader: () => import("@/components/fields/OrielCurrencyControl.vue"),
    onError: (_error, _retry, fail) => {
        unavailable.value = true;
        fail();
    },
});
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
            <!-- The fallback path: no library, same value contract. -->
            <Input
                v-if="unavailable"
                :id="id"
                v-model="model"
                data-slot="currency-fallback"
                :disabled="disabled"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
                inputmode="decimal"
                @blur="onBlur"
            />
            <Suspense v-else>
                <CurrencyControl
                    :id="id"
                    :model-value="numberValue"
                    :options="options"
                    :disabled="disabled"
                    :required="required"
                    :invalid="error ? true : false"
                    :aria-describedby="describedBy"
                    @update:model-value="onControlUpdate"
                    @blur="onBlur"
                />
                <template #fallback>
                    <Input
                        :id="id"
                        :model-value="model"
                        :disabled="disabled"
                        inputmode="decimal"
                        readonly
                    />
                </template>
            </Suspense>
        </template>
    </OrielFieldFrame>
</template>
