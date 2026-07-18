<script setup lang="ts">
import { computed, useId } from "vue";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { TagsInput, TagsInputInput, TagsInputItem, TagsInputItemDelete, TagsInputItemText } from "@/components/ui/tags-input";
import { useOrielField } from "@/composables/orielForm";

// Free-text tags (ADR-0027 D7). The value is always an array of strings. Enter
// and comma add a tag (reka's default delimiter). suggestions are offered as a
// quick-add row of chips beneath the field; this replaces the native datalist,
// which could not commit a tag on select and was not scriptable. Child-key
// errors (tags.1) aggregate under the field via the shared errors list.
const props = defineProps<{
    name?: string;
    label?: string;
    placeholder?: string;
    helperText?: string;
    suggestions?: string[];
    default?: string[];
    translations?: { remove?: string; suggestions?: string };
    disabled?: boolean;
    required?: boolean;
    live?: boolean;
}>();

const inputId = useId();
const suggestionsId = useId();
const { model, errors, validate } = useOrielField<string[]>(() => props.name, props.default ?? []);
const hasError = computed(() => errors.value.length > 0);

// The model is a string array, but a form that has not seeded this field yet
// hands back undefined, so read it defensively before deriving from it.
const currentTags = computed<string[]>(() => (Array.isArray(model.value) ? model.value : []));

// Only the suggestions not already chosen are offered, so a chip never adds a
// duplicate and a fully-used set hides itself.
const availableSuggestions = computed(() => (props.suggestions ?? []).filter((suggestion) => !currentTags.value.includes(suggestion)));
const showSuggestions = computed(() => !props.disabled && availableSuggestions.value.length > 0);

function removeLabel(tag: string): string {
    return (props.translations?.remove ?? "Remove :label").replaceAll(":label", tag);
}

// Commit a suggestion as a tag. Driven from the chip's pointerdown (default
// prevented) so the input never blurs first and focus never leaves the field
// (the pointerdown-vs-blur ordering), and from Enter/Space for the keyboard. The
// value is appended directly, so no delimiter is ever typed, then focus returns
// to the input and a live field re-validates.
function addSuggestion(suggestion: string): void {
    if (currentTags.value.includes(suggestion)) {
        return;
    }

    model.value = [...currentTags.value, suggestion];

    if (typeof document !== "undefined") {
        document.getElementById(inputId)?.focus();
    }

    if (props.live) {
        validate();
    }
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
                :aria-required="required || undefined"
                :aria-describedby="showSuggestions ? suggestionsId : undefined"
            />
        </TagsInput>
        <div v-if="showSuggestions" :id="suggestionsId" class="flex flex-wrap items-center gap-1.5">
            <span class="text-xs text-muted-foreground">{{ translations?.suggestions ?? 'Suggestions' }}</span>
            <button
                v-for="suggestion in availableSuggestions"
                :key="suggestion"
                type="button"
                :data-oriel-tag-suggestion="suggestion"
                class="rounded-md border border-input bg-transparent px-2 py-0.5 text-xs hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                @mousedown.prevent="addSuggestion(suggestion)"
                @keydown.enter.prevent="addSuggestion(suggestion)"
                @keydown.space.prevent="addSuggestion(suggestion)"
            >
                {{ suggestion }}
            </button>
        </div>
        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
