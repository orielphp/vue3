<script setup lang="ts">
import { computed, useId } from "vue";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { useOrielField } from "@/composables/orielForm";

// A multi-choice checkbox list (ADR-0027 D6). The value is an array of the
// selected option values. Built on the existing checkbox primitive.
type OptionValue = string | number | boolean;

interface CheckboxOption {
    value: OptionValue;
    label: string;
}

const props = defineProps<{
    name?: string;
    label?: string;
    helperText?: string;
    options?: CheckboxOption[];
    columns?: number;
    default?: OptionValue[];
    disabled?: boolean;
    required?: boolean;
    live?: boolean;
    hiddenLabel?: boolean;
}>();

const labelId = useId();
const { model, error, validate } = useOrielField<OptionValue[]>(() => props.name, props.default ?? []);
const errors = computed(() => (error.value ? [error.value] : undefined));

const gridStyle = computed(() =>
    props.columns && props.columns > 1 ? { gridTemplateColumns: `repeat(${props.columns}, minmax(0, 1fr))` } : undefined,
);

function isChecked(value: OptionValue): boolean {
    return Array.isArray(model.value) && model.value.includes(value);
}

function toggle(value: OptionValue, checked: boolean | "indeterminate"): void {
    const current = Array.isArray(model.value) ? model.value : [];
    model.value = checked === true ? [...current, value] : current.filter((entry) => entry !== value);

    if (props.live) {
        validate();
    }
}

function optionId(value: OptionValue): string {
    return `${labelId}-${String(value)}`;
}
</script>

<template>
    <Field :data-invalid="error ? true : undefined">
        <FieldLabel :id="labelId" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>
        <div
            role="group"
            :aria-labelledby="labelId"
            :aria-invalid="error ? true : undefined"
            class="grid gap-2"
            :style="gridStyle"
        >
            <div v-for="option in options ?? []" :key="String(option.value)" class="flex items-center gap-2">
                <Checkbox
                    :id="optionId(option.value)"
                    :model-value="isChecked(option.value)"
                    :disabled="disabled"
                    @update:model-value="(checked) => toggle(option.value, checked)"
                />
                <FieldLabel :for="optionId(option.value)" class="font-normal">{{ option.label }}</FieldLabel>
            </div>
        </div>
        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
