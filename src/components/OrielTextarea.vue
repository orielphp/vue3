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
    autosize?: boolean;
    maxLength?: number;
    minLength?: number;
}>();

const id = useId();
const { model, error, validate } = useOrielField<string | number>(() => props.name, props.default ?? "");
const errors = computed(() => (error.value ? [error.value] : undefined));

// autosize grows the box to fit its content via the CSS `field-sizing`
// property (Filament's own mechanism, not a ResizeObserver or a JS height
// calculation), which also makes `rows` behave as a MINIMUM rather than a
// fixed size. The vendored Textarea already ships `field-sizing-content`
// unconditionally, so the false branch (the wire's own default) has to
// override it back to `fixed` explicitly, or every textarea would auto-grow
// regardless of this prop. `field-sizing-fixed`/`field-sizing-content` are
// literal Tailwind v4.1 utilities (not arbitrary syntax) that tailwind-merge
// already recognises as one conflict group, so passing the class here
// cleanly replaces the vendored default rather than stacking beside it.
// Filament also drops the manual resize grabber while autosize is on, since
// a box that already tracks its content has nothing for a drag handle to do.
const textareaClass = computed(() => (props.autosize ? "field-sizing-content resize-none" : "field-sizing-fixed"));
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
            :maxlength="maxLength"
            :minlength="minLength"
            :class="textareaClass"
            :aria-required="required || undefined"
            :aria-invalid="error ? true : undefined"
            @blur="live && validate()"
        />
        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
