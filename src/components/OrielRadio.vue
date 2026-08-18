<script setup lang="ts">
import {useId} from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useOrielField } from "@/composables/orielForm";

// A single-choice radio group (ADR-0027 D5). The value is a scalar; boolean
// option values (from the builder's boolean() sugar) are preserved.
interface RadioOption {
    value: string | number;
    label: string;
}

const props = defineProps<OrielFieldProps & {
    options?: RadioOption[];
    descriptions?: Record<string, string>;
    default?: string | number;
    inline?: boolean;}>();

const labelId = useId();
const { model, error, errors, validate } = useOrielField<string | number>(() => props.name, props.default ?? "");

function optionId(value: string | number): string {
    return `${labelId}-${String(value)}`;
}

function describe(value: string | number): string | undefined {
    return props.descriptions?.[String(value)];
}
</script>

<template>
    <Field :data-invalid="error ? true : undefined">
        <FieldLabel :id="labelId" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>
        <RadioGroup
            v-model="model"
            :aria-labelledby="labelId"
            :aria-invalid="error ? true : undefined"
            :disabled="disabled"
            :class="inline ? 'flex flex-row flex-wrap gap-4' : undefined"
            @update:model-value="live && validate()"
        >
            <div v-for="option in options ?? []" :key="String(option.value)" class="flex items-start gap-2">
                <RadioGroupItem :id="optionId(option.value)" :value="option.value" class="mt-0.5" />
                <div class="grid gap-0.5">
                    <FieldLabel :for="optionId(option.value)" class="font-normal">{{ option.label }}</FieldLabel>
                    <FieldDescription v-if="describe(option.value)">{{ describe(option.value) }}</FieldDescription>
                </div>
            </div>
        </RadioGroup>
        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
