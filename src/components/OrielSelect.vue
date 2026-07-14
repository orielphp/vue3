<script setup lang="ts">
import { computed, useId } from "vue";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useOrielField } from "../composables/orielForm";

interface SelectOption {
    value: string | number;
    label: string;
}

const props = defineProps<{
    name?: string;
    label?: string;
    placeholder?: string;
    helperText?: string;
    options?: SelectOption[];
    default?: string | number;
    disabled?: boolean;
    required?: boolean;
    live?: boolean;
}>();

const id = useId();
const { model, error, validate } = useOrielField<string | number>(() => props.name, props.default ?? "");
const errors = computed(() => (error.value ? [error.value] : undefined));

// Reka's SelectRoot shows the placeholder only when it has no value, but the
// form state uses "" for "no selection". Map "" to undefined for the control
// and back to "" for the form so a required, unselected field stays empty.
const selected = computed<string | number | undefined>({
    get: () => (model.value === "" || model.value === undefined || model.value === null ? undefined : model.value),
    set: (value) => {
        model.value = value ?? "";
    },
});
</script>

<template>
    <Field :data-invalid="error ? true : undefined">
        <FieldLabel v-if="label" :for="id">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>
        <Select v-model="selected" :disabled="disabled" :required="required" @update:model-value="live && validate()">
            <SelectTrigger
                :id="id"
                class="w-full"
                :aria-invalid="error ? true : undefined"
            >
                <SelectValue :placeholder="placeholder" />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="option in options ?? []"
                    :key="String(option.value)"
                    :value="option.value"
                >
                    {{ option.label }}
                </SelectItem>
            </SelectContent>
        </Select>
        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
