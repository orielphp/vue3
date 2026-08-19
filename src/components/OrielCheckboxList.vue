<script setup lang="ts">
import { computed, ref, useId } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";

// A multi-choice checkbox list (ADR-0027 D6). The value is an array of the
// selected option values. Built on the existing checkbox primitive.
// searchable() and bulkToggleable() land together (both operate over the same
// filtered view): a filter box narrows the rendered options PURELY CLIENT
// SIDE (they are already on the wire, so there is never a request), and the
// select-all / deselect-all pair scopes to that same filtered subset, never
// to every option, matching Filament v5's own toggleAllCheckboxes(), which
// iterates visibleCheckboxListOptions rather than the full list.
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

// A checkbox list is array valued, so a failure can land on a CHILD key
// (`interests.1`) rather than on the field's own. `errorsFor()` is the fold that
// includes those (ADR-0027 D2) and `useOrielField` documents this adapter as one
// of the three compound ones that render it; reading the scalar `error` instead
// dropped every child message on the floor, which is the sibling shape TagsInput
// and KeyValue already use.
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

// The filter query. Matches by label only, case-insensitively, over the
// options already handed to this component: no optionsUrl, no request, ever.
const query = ref("");

const filteredOptions = computed<CheckboxOption[]>(() => {
    const all = props.options ?? [];

    if (!props.searchable || query.value === "") {
        return all;
    }

    const needle = query.value.toLowerCase();

    return all.filter((option) => option.label.toLowerCase().includes(needle));
});

// The fallback strings mirror OrielSelect's own (CheckboxList.php's
// resolveProps() sources both from the SELECT's chrome keys,
// forms.select_search_prompt and forms.select_no_results, so a wire that
// somehow omitted them should still read the same as an unlocalized select).
const searchLabel = computed(() => props.translations?.search ?? "Start typing to search…");
const noResultsLabel = computed(() => props.translations?.no_search_results ?? "No results found");
const selectAllLabel = computed(() => props.translations?.select_all ?? "Select all");
const deselectAllLabel = computed(() => props.translations?.deselect_all ?? "Deselect all");

// *** THE LOAD-BEARING PART ***: both toggles act on filteredOptions, the
// same computed the template renders from, never on the unfiltered options
// list. An option the filter has hidden is left exactly as it was: a
// selection made before the search stays selected, and deselect-all cannot
// reach it either. There is no per-option disabled on the wire (the field's
// options normalise to value/label only), so the one "disabled" a checkbox
// here ever carries is the field-level flag, and both toggles skip the whole
// operation when it is set, exactly as a disabled option would be skipped.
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
            `text-foreground` is load bearing on both this row and the option grid
            below (the ADR-0043 amendment 2 trap, which this field had never been
            given the remedy for). The Field above carries the vendored
            `data-[invalid=true]:text-destructive`, which is right for a field whose
            content IS one control, and wrong here: without these resets a single
            failing option paints all five option labels and both bulk buttons red,
            so the field reports that everything in it failed. The field's own label
            and the message keep the colour, which is the signal that belongs.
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
