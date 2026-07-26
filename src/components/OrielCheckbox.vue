<script setup lang="ts">
import { computed, useId } from "vue";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { useOrielField } from "@/composables/orielForm";

const props = defineProps<{
    name?: string;
    label?: string;
    helperText?: string;
    default?: boolean;
    disabled?: boolean;
    required?: boolean;
    live?: boolean;
    hiddenLabel?: boolean;
}>();

const id = useId();
const { model, error, validate } = useOrielField<boolean>(() => props.name, props.default ?? false);
const errors = computed(() => (error.value ? [error.value] : undefined));
</script>

<template>
    <Field orientation="horizontal" :data-invalid="error ? true : undefined">
        <Checkbox
            :id="id"
            v-model="model"
            :disabled="disabled"
            :aria-required="required || undefined"
            :aria-invalid="error ? true : undefined"
            @update:model-value="live && validate()"
        />
        <FieldContent>
            <FieldLabel v-if="label" :for="id" :class="hiddenLabel ? 'sr-only' : undefined">
                {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
            </FieldLabel>
            <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
            <FieldError :errors="errors" />
        </FieldContent>
    </Field>
</template>
