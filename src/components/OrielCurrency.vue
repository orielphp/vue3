<script setup lang="ts">
import { computed, defineAsyncComponent, shallowRef, useId } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";

/**
 * The monetary amount field.
 *
 * The value is a decimal string in major units and the library speaks numbers, so this component
 * owns the boundary. v5's documented approach is `->mask(RawJs::make('$money($input)'))`, whose
 * docs admit the entire masked value is sent to the server; a field submitting `"$1,234.50"` where
 * it promised `"1234.50"` is the defect refused here, so the formatted string never leaves.
 *
 * Verbatim is preserved where nothing changed: a stored `"1234.50"` round-trips through the
 * library as `1234.5`, so the model is written only when the numeric value moves, and an untouched
 * field submits the string it was given.
 *
 * The library is optional, and so is its chunk: `vue-currency-input` is an optional peer
 * dependency reached only through the async component below. Without it, the fallback is the
 * vendored `Input` bound to the decimal string, losing grouping and caret arithmetic and nothing
 * else; the value contract is identical on both paths.
 */
defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
    default?: string;
    /** ISO 4217, absent at USD. */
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
 * The fraction digits, read off `Intl` rather than sent: JPY resolves to 0, USD to 2 and BHD to 3,
 * which is why `decimalPlaces()` is an override in core rather than the channel.
 */
const places = computed(() => {
    if (props.decimalPlaces !== undefined) {
        return props.decimalPlaces;
    }

    try {
        return new Intl.NumberFormat(props.locale, { style: "currency", currency: currency.value })
            .resolvedOptions().minimumFractionDigits ?? 2;
    } catch {
        // An engine that does not know the code: V8 ships fewer currencies than the server's ICU,
        // so a code valid on one side can be unknown on the other. Two decimals is the majority
        // shape.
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
 * The optional peer dependency, loaded on first render. `errorComponent` is absent so a consumer
 * without the package gets the working fallback, not an error slot; the failure is tracked here
 * and the template chooses.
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
