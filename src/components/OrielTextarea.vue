<script setup lang="ts">
import { computed, useId } from "vue";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useOrielField } from "@/composables/orielForm";

const props = defineProps<{
    name?: string;
    label?: string;
    placeholder?: string;
    helperText?: string;
    default?: string;
    disabled?: boolean;
    required?: boolean;
    live?: boolean;
    rows?: number;
    hiddenLabel?: boolean;
}>();

const id = useId();
const { model, error, validate } = useOrielField<string | number>(() => props.name, props.default ?? "");
const errors = computed(() => (error.value ? [error.value] : undefined));
</script>

<template>
    <Field :data-invalid="error ? true : undefined">
        <FieldLabel v-if="label" :for="id" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>
        <Textarea
            :id="id"
            v-model="model"
            :placeholder="placeholder"
            :disabled="disabled"
            :rows="rows"
            :aria-required="required || undefined"
            :aria-invalid="error ? true : undefined"
            @blur="live && validate()"
        />
        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
