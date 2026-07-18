<script setup lang="ts">
import { computed, useId } from "vue";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { TagsInput, TagsInputInput, TagsInputItem, TagsInputItemDelete, TagsInputItemText } from "@/components/ui/tags-input";
import { useOrielField } from "@/composables/orielForm";

// Free-text tags (ADR-0027 D7). The value is always an array of strings. Enter
// and comma add a tag (reka's default delimiter), suggestions ride a native
// datalist, and the per-tag remove aria interpolates the tag label. Child-key
// errors (tags.1) aggregate under the field via the shared errors list.
const props = defineProps<{
    name?: string;
    label?: string;
    placeholder?: string;
    helperText?: string;
    suggestions?: string[];
    default?: string[];
    translations?: { remove?: string };
    disabled?: boolean;
    required?: boolean;
    live?: boolean;
}>();

const inputId = useId();
const listId = useId();
const { model, errors, validate } = useOrielField<string[]>(() => props.name, props.default ?? []);
const hasError = computed(() => errors.value.length > 0);

function removeLabel(tag: string): string {
    return (props.translations?.remove ?? "Remove :label").replaceAll(":label", tag);
}
</script>

<template>
    <Field :data-invalid="hasError ? true : undefined">
        <FieldLabel :for="inputId">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>
        <TagsInput
            v-model="model"
            :add-on-paste="true"
            :delimiter="','"
            :disabled="disabled"
            :aria-invalid="hasError ? true : undefined"
            @update:model-value="live && validate()"
        >
            <TagsInputItem v-for="tag in model" :key="tag" :value="tag">
                <TagsInputItemText />
                <TagsInputItemDelete :aria-label="removeLabel(tag)" />
            </TagsInputItem>
            <TagsInputInput
                :id="inputId"
                :placeholder="placeholder"
                :list="suggestions && suggestions.length ? listId : undefined"
                :aria-required="required || undefined"
            />
        </TagsInput>
        <datalist v-if="suggestions && suggestions.length" :id="listId">
            <option v-for="suggestion in suggestions" :key="suggestion" :value="suggestion" />
        </datalist>
        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
