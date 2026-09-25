<script setup lang="ts">
import { computed, ref, useId } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";

// A multi-choice checkbox list; the value is an array of the selected option values. searchable()
// and bulkToggleable() operate over the same filtered view: the filter narrows the rendered
// options purely client side (they are already on the wire), and select-all and deselect-all scope
// to that filtered subset, as v5's toggleAllCheckboxes() iterates the visible options.
type OptionValue = string | number | boolean;

interface CheckboxOption {
    value: OptionValue;
    label: string;
}

interface CheckboxListTranslations {
    search?: string;
    no_search_results?: string;
    select_all?: string;
    deselect_all?: string;
}

const props = defineProps<OrielFieldProps & {
    options?: CheckboxOption[];
    columns?: number;
    default?: OptionValue[];
    searchable?: boolean;
    bulkToggleable?: boolean;
    translations?: CheckboxListTranslations;}>();

const labelId = useId();
const { model, errors, validate } = useOrielField<OptionValue[]>(() => props.name, props.default ?? []);

// A checkbox list is array-valued, so a failure can land on a child key (`interests.1`).
// `errorsFor()` includes those; the scalar `error` would drop every child message, as TagsInput
// and KeyValue also avoid.
const displayErrors = computed(() => (errors.value.length > 0 ? errors.value : undefined));
const invalid = computed(() => (errors.value.length > 0 ? true : undefined));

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

// The filter query, matching labels case-insensitively over the options already here: no
// optionsUrl, no request.
const query = ref("");

const filteredOptions = computed<CheckboxOption[]>(() => {
    const all = props.options ?? [];

    if (!props.searchable || query.value === "") {
        return all;
    }

    const needle = query.value.toLowerCase();

    return all.filter((option) => option.label.toLowerCase().includes(needle));
});

// The fallbacks mirror OrielSelect's, since core sources both from the select's chrome keys.
const searchLabel = computed(() => props.translations?.search ?? "Start typing to search…");
const noResultsLabel = computed(() => props.translations?.no_search_results ?? "No results found");
const selectAllLabel = computed(() => props.translations?.select_all ?? "Select all");
const deselectAllLabel = computed(() => props.translations?.deselect_all ?? "Deselect all");

// Both toggles act on filteredOptions, the computed the template renders, never on the full list.
// An option the filter hides is left as it was: a selection made before the search stays selected,
// and deselect-all cannot reach it. Options carry no per-option disabled, so the only disabled
// state is the field-level flag, and both toggles skip entirely when it is set.
function selectAll(): void {
    if (props.disabled) {
        return;
    }

    const current = new Set(Array.isArray(model.value) ? model.value : []);

    for (const option of filteredOptions.value) {
        current.add(option.value);
    }

    model.value = [...current];

    if (props.live) {
        validate();
    }
}

function deselectAll(): void {
    if (props.disabled) {
        return;
    }

    const visible = new Set(filteredOptions.value.map((option) => option.value));
    const current = Array.isArray(model.value) ? model.value : [];

    model.value = current.filter((value) => !visible.has(value));

    if (props.live) {
        validate();
    }
}
</script>

<template>
    <Field :data-invalid="invalid">
        <FieldLabel :id="labelId" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>

        <Input
            v-if="searchable"
            v-model="query"
            data-slot="checkbox-list-search"
            type="text"
            class="mb-2"
            :placeholder="searchLabel"
            :aria-label="searchLabel"
            :disabled="disabled"
        />

        <!--
          `text-foreground` is load-bearing on this row and the option grid below: the Field
          carries the vendored `data-[invalid=true]:text-destructive`, right for a one-control
          field and wrong here, where one failing option would paint every option label and both
          bulk buttons red. The field's label and message keep the colour.
        -->
        <div v-if="bulkToggleable" class="text-foreground mb-2 flex gap-2">
            <Button
                type="button"
                data-slot="checkbox-list-select-all"
                variant="outline"
                size="sm"
                :disabled="disabled"
                @click="selectAll"
            >
                {{ selectAllLabel }}
            </Button>
            <Button
                type="button"
                data-slot="checkbox-list-deselect-all"
                variant="outline"
                size="sm"
                :disabled="disabled"
                @click="deselectAll"
            >
                {{ deselectAllLabel }}
            </Button>
        </div>

        <div
            role="group"
            :aria-labelledby="labelId"
            :aria-invalid="invalid"
            class="text-foreground grid gap-2"
            :style="gridStyle"
        >
            <p
                v-if="searchable && filteredOptions.length === 0"
                data-slot="checkbox-list-no-results"
                class="text-sm text-muted-foreground"
            >
                {{ noResultsLabel }}
            </p>
            <div
                v-for="option in filteredOptions"
                :key="String(option.value)"
                data-slot="checkbox-list-option"
                class="flex items-center gap-2"
            >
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
        <FieldError :errors="displayErrors" />
    </Field>
</template>
