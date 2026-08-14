<script setup lang="ts">
import { computed, useId } from "vue";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import OrielTimeFields from "@/components/fields/OrielTimeFields.vue";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";
import { nativeTimeStep, storageShape, toStorage } from "@/lib/temporalFields";

// The stored value carries no date and no timezone, and its shape is the ADR-0066
// storage contract: `H:i:s` by default, shortened to `H:i` by seconds(false)
// exactly as v5 shortens it. A native `<input type="time">` drops the seconds
// component from its own value whenever the seconds spinner is hidden, so every
// write is normalised back into the declared shape through toStorage().
//
// This field carries NO date props at all (no min/max date, no display format,
// no caption layout): none of them mean anything without a date component, and
// core does not emit them here either.
//
// native and seconds BOTH default to true: the wire omits each at its true
// default and emits false only for the vendored control / the hidden seconds.
// Vue coerces an ABSENT boolean prop to false rather than undefined, so a `??
// true` fallback would read an absent flag as false; withDefaults is what makes
// an absent flag read TRUE. v5's own default for this field is the native
// `<input type="time">`, so getting that wrong would replace the default
// rendering rather than an edge case.
const props = withDefaults(
    defineProps<{
        name?: string;
        label?: string;
        // Rendered by the native control only: the vendored unit inputs carry
        // their own HH/MM/SS placeholders, since a single hint cannot sit in
        // three boxes.
        placeholder?: string;
        helperText?: string;
        default?: string;
        native?: boolean;
        seconds?: boolean;
        // The declared storage format, absent whenever it equals the derivation
        // this component performs off `seconds` (ADR-0002 canonical form).
        format?: string;
        hoursStep?: number;
        minutesStep?: number;
        secondsStep?: number;
        disabled?: boolean;
        required?: boolean;
        live?: boolean;
        hiddenLabel?: boolean;
        prefix?: string;
        suffix?: string;
        prefixIcon?: string;
        suffixIcon?: string;
        prefixIconColor?: string;
        suffixIconColor?: string;
    }>(),
    { native: true, seconds: true },
);

const id = useId();
const { model, error, validate } = useOrielField<string>(() => props.name, props.default ?? "");
const errors = computed(() => (error.value ? [error.value] : undefined));

const useUnitInputs = computed(() => props.native === false);

// Whether the STORED string carries seconds, which is not the same question as
// whether the seconds input renders (ADR-0066).
const shape = computed(() => storageShape(props.format, props.seconds));

// In seconds, and the reason the native control shows or hides its own seconds
// spinner (v5's DateTimePicker::getStep(), re-read at v5.7.5).
const step = computed(() =>
    nativeTimeStep({
        seconds: props.seconds,
        hoursStep: props.hoursStep,
        minutesStep: props.minutesStep,
        secondsStep: props.secondsStep,
    }),
);

function onNative(value: string | number): void {
    model.value = toStorage(String(value), shape.value);
}

function onUnits(value: string): void {
    model.value = value;

    if (props.live) {
        validate();
    }
}
</script>

<template>
    <Field :data-invalid="error ? true : undefined">
        <FieldLabel :for="useUnitInputs ? undefined : id" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>

        <OrielAffixes
            :prefix="prefix"
            :suffix="suffix"
            :prefix-icon="prefixIcon"
            :suffix-icon="suffixIcon"
            :prefix-icon-color="prefixIconColor"
            :suffix-icon-color="suffixIconColor"
        >
            <!-- component-scoped color-scheme (ADR-0027 date amendment): the native
                 time control's chrome follows the app's light/dark theme with no host
                 CSS, since color-scheme is scoped to the element it is set on. -->
            <Input
                v-if="!useUnitInputs"
                :id="id"
                :model-value="model"
                type="time"
                class="scheme-light dark:scheme-dark"
                :step="step"
                :placeholder="placeholder"
                :disabled="disabled"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                @update:model-value="onNative"
                @blur="live && validate()"
            />

            <!-- No calendar and no popover: a time-only field has no second half to
                 coordinate, so the unit inputs sit inline where the native control
                 would be. Each carries its own accessible name composed from this
                 field's label, which is why the label element addresses none of them
                 (the ADR-0027 precedent: the name a screen reader reads is the
                 composed one). -->
            <OrielTimeFields
                v-else
                :model-value="model"
                :seconds="seconds"
                :store-seconds="shape.seconds"
                :hours-step="hoursStep"
                :minutes-step="minutesStep"
                :seconds-step="secondsStep"
                :disabled="disabled"
                :field-label="label"
                :invalid="error ? true : undefined"
                @update:model-value="onUnits"
            />
        </OrielAffixes>

        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
