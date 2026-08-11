<script setup lang="ts">
import { computed, useId } from "vue";
import OrielAffixes from "@/components/fields/OrielAffixes.vue";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";

/**
 * ADR-0060 adds the affixes and the HTML-attribute tuners. `mask` is not among
 * them and is not coming: v5's masking is an Alpine directive, and this renderer
 * has no behaviour layer to host one (see the refusal on the PHP builder).
 *
 * `maxLength` / `minLength` are the browser's own `maxlength` / `minlength`, so
 * they constrain typing and nothing else; the FormRequest stays the validation
 * authority (ADR-0005), which is exactly what the attribute pair means in v5 too.
 */
const props = defineProps<{
    name?: string;
    label?: string;
    placeholder?: string;
    helperText?: string;
    default?: string;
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
    maxLength?: number;
    minLength?: number;
    inputMode?: string;
    step?: number | string;
    inputType?: string;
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
        <OrielAffixes
            :prefix="prefix"
            :suffix="suffix"
            :prefix-icon="prefixIcon"
            :suffix-icon="suffixIcon"
            :prefix-icon-color="prefixIconColor"
            :suffix-icon-color="suffixIconColor"
        >
            <Input
                :id="id"
                v-model="model"
                :type="inputType"
                :placeholder="placeholder"
                :disabled="disabled"
                :maxlength="maxLength"
                :minlength="minLength"
                :inputmode="inputMode"
                :step="step"
                :aria-required="required || undefined"
                :aria-invalid="error ? true : undefined"
                @blur="live && validate()"
            />
        </OrielAffixes>
        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
