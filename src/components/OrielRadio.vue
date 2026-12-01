<script setup lang="ts">
import {useId} from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useOrielField } from "@/composables/orielForm";
import type { OrielNode } from "@/protocol";

// A single-choice radio group whose value is a scalar; boolean option values (from boolean()
// sugar) are preserved.
interface RadioOption {
    value: string | number | bigint;
    label: string;
    /** disableOptionWhen(): listed but not pickable. Positive-only. */
    disabled?: boolean;
}

defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
    options?: RadioOption[];
    descriptions?: Record<string, string>;
    default?: string | number | bigint;
    inline?: boolean;
    node?: OrielNode;}>();

const labelId = useId();
const { model, error, errors, validate } = useOrielField<string | number | bigint>(() => props.name, props.default ?? "");

function optionId(value: string | number | bigint): string {
    return `${labelId}-${String(value)}`;
}

function describe(value: string | number | bigint): string | undefined {
    return props.descriptions?.[String(value)];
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
        :control-id="labelId"
        :autofocus="autofocus"
        :label-for="false"
        :slots="node?.slots"
    >
        <!--
          A radio group has no single labelable control, so the frame points the label's `for` at
          nothing (labelFor false) and the group names itself with `aria-labelledby` against the
          frame's label, which the frame hands out as `labelledBy`. describedBy goes on the group
          container for the same reason.
        -->
        <template #control="{ describedBy, labelledBy }">
            <RadioGroup
                v-model="model"
                :aria-labelledby="labelledBy"
                :aria-invalid="error ? true : undefined"
                :aria-describedby="describedBy"
                :disabled="disabled"
                :class="inline ? 'flex flex-row flex-wrap gap-4' : undefined"
                @update:model-value="live && validate()"
            >
                <div v-for="option in options ?? []" :key="String(option.value)" class="flex items-start gap-2">
                    <RadioGroupItem :id="optionId(option.value)" :value="option.value" :disabled="option.disabled === true" class="mt-0.5" v-bind="extraInputAttributes" />
                    <div :class="['grid gap-0.5', option.disabled === true && 'opacity-50']">
                        <FieldLabel :for="optionId(option.value)" class="font-normal">{{ option.label }}</FieldLabel>
                        <FieldDescription v-if="describe(option.value)">{{ describe(option.value) }}</FieldDescription>
                    </div>
                </div>
            </RadioGroup>
        </template>
    </OrielFieldFrame>
</template>
