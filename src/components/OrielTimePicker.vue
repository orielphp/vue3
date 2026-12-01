<script setup lang="ts">
import { computed, useId } from "vue";
import type { OrielAffixProps, OrielFieldProps } from "@/lib/fieldProps";
import type { OrielNode } from "@/protocol";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import OrielTimeFields from "@/components/fields/OrielTimeFields.vue";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";
import { nativeTimeStep, storageShape, toStorage } from "@/lib/temporalFields";

// The stored value carries no date and no timezone: `H:i:s` by default, shortened to `H:i` by
// seconds(false) as in v5. A native `<input type="time">` drops seconds whenever the seconds
// spinner is hidden, so every write is normalised through toStorage().
//
// This field carries no date props (min or max date, display format, caption layout): none mean
// anything without a date.
//
// native and seconds both default to true and are emitted only as false. Vue coerces an absent
// boolean prop to false, so withDefaults restores the defaults; v5's default here is the native
// time input.
defineOptions({ orielReceivesNode: true });

const props = withDefaults(
    defineProps<OrielFieldProps & OrielAffixProps & {
        // Rendered by the native control only: the vendored unit inputs carry their own HH, MM and
        // SS placeholders.
        placeholder?: string;
        default?: string;
        native?: boolean;
        seconds?: boolean;
        // The declared storage format, absent whenever it equals what this component derives from
        // `seconds`.
        format?: string;
        hoursStep?: number;
        minutesStep?: number;
        secondsStep?: number;
        node?: OrielNode;
    }>(),
    { native: true, seconds: true },
);

const id = useId();
const { model, error, errors, validate, blurred } = useOrielField<string>(() => props.name, props.default ?? "");

const useUnitInputs = computed(() => props.native === false);

// Whether the stored string carries seconds, a different question from whether the seconds input
// renders.
const shape = computed(() => storageShape(props.format, props.seconds));

// In seconds, and what makes the native control show or hide its seconds spinner.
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
        :autofocus="autofocus"
        :label-for="!useUnitInputs"
        :slots="node?.slots"
    >
        <template #control="{ describedBy }">
            <OrielAffixes
                :slots="node?.slots"
                :prefix="prefix"
                :suffix="suffix"
                :prefix-icon="prefixIcon"
                :suffix-icon="suffixIcon"
                :prefix-icon-color="prefixIconColor"
                :suffix-icon-color="suffixIconColor"
            >
                <!--
                  Component-scoped color-scheme: the native time control's chrome follows the
                  app's theme with no host CSS.
                -->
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
                    :aria-describedby="describedBy"
                    v-bind="extraInputAttributes"
                    @update:model-value="onNative"
                    @blur="blurred()"
                />

                <!--
                  No calendar and no popover: a time-only field has no second half, so the unit
                  inputs sit inline where the native control would. Each carries its own name
                  composed from the field's label, so the label element addresses none of them. No
                  aria-describedby: OrielTimeFields renders three plain unit inputs with no
                  group-role container to carry it.
                -->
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
        </template>
    </OrielFieldFrame>
</template>
