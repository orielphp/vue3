<script setup lang="ts">
import { type Breakpoint, CSS_COLUMNS } from "@/lib/gridClassTables";
import { gridColumnsClasses } from "@/lib/gridClasses";
import { computed, ref, useId } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useOrielField } from "@/composables/orielForm";
import type { OrielNode } from "@/protocol";

// A multi-choice checkbox list; the value is an array of the selected option values. searchable()
// and bulkToggleable() operate over the same filtered view: the filter narrows the rendered
// options purely client side (they are already on the wire), and select-all and deselect-all scope
// to that filtered subset, as v5's toggleAllCheckboxes() iterates the visible options. columns()
// flow down each column by default (CSS multi-column, v5's GridDirection::Column), across each row
// under gridDirection 'row'.
type OptionValue = string | number | boolean | bigint;

interface CheckboxOption {
    value: OptionValue;
    label: string;
    /**
     * disableOptionWhen(): listed but not pickable, and left alone by both bulk toggles.
     * Positive-only.
     */
    disabled?: boolean;
}

interface CheckboxListTranslations {
    search?: string;
    no_search_results?: string;
    select_all?: string;
    deselect_all?: string;
}

defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
    options?: CheckboxOption[];
    columns?: number | Record<string, number>;
    gridDirection?: "row" | "column";
    descriptions?: Record<string, string>;
    default?: OptionValue[];
    searchable?: boolean;
    bulkToggleable?: boolean;
    translations?: CheckboxListTranslations;
    node?: OrielNode;}>();

const labelId = useId();
const { model, errors, validate } = useOrielField<OptionValue[]>(() => props.name, props.default ?? []);

// A checkbox list is array-valued, so a failure can land on a child key (`interests.1`).
// `errorsFor()` includes those; the scalar `error` would drop every child message, as TagsInput
// and KeyValue also avoid.
const displayErrors = computed(() => (errors.value.length > 0 ? errors.value : undefined));
const invalid = computed(() => (errors.value.length > 0 ? true : undefined));

// v5's per breakpoint columns arrive as Grid's breakpoint object, drawn with Grid's classes, or
// as CSS columns while the options flow down each column.
const perBreakpoint = computed(() => (typeof props.columns === "object" ? props.columns : undefined));
const multiColumn = computed(() => perBreakpoint.value !== undefined || ((props.columns as number | undefined) ?? 1) > 1);
const flowsDown = computed(() => multiColumn.value && props.gridDirection !== "row");

const groupStyle = computed(() => {
    if (!multiColumn.value || perBreakpoint.value !== undefined) {
        return undefined;
    }

    return flowsDown.value
        ? { columnCount: props.columns as number, columnGap: "0.5rem" }
        : { gridTemplateColumns: `repeat(${props.columns as number}, minmax(0, 1fr))` };
});

const groupColumnClasses = computed<string[]>(() => {
    const columns = perBreakpoint.value;

    if (columns === undefined) {
        return [];
    }

    if (!flowsDown.value) {
        return gridColumnsClasses(columns, 1);
    }

    const tiers = Object.entries({ default: 1, ...columns }) as Array<[Breakpoint, number]>;

    return ["gap-x-2", ...tiers.map(([breakpoint, count]) => CSS_COLUMNS[breakpoint]?.[count] ?? "").filter(Boolean)];
});

function describe(value: OptionValue): string | undefined {
    return props.descriptions?.[String(value)];
}

function descriptionId(value: OptionValue): string {
    return `${optionId(value)}-description`;
}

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
// and deselect-all cannot reach it. A disabled option is skipped by both, so it keeps whatever
// state it holds, and both skip entirely while the whole field is disabled.
function selectAll(): void {
    if (props.disabled) {
        return;
    }

    const current = new Set(Array.isArray(model.value) ? model.value : []);

    for (const option of filteredOptions.value) {
        if (option.disabled !== true) {
            current.add(option.value);
        }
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

    const visible = new Set(filteredOptions.value.filter((option) => option.disabled !== true).map((option) => option.value));
    const current = Array.isArray(model.value) ? model.value : [];

    model.value = current.filter((value) => !visible.has(value));

    if (props.live) {
        validate();
    }
}
</script>

<template>
    <OrielFieldFrame
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :required="required"
        :helper-text="helperText"
        :hint="hint"
        :hint-icon="hintIcon"
        :hint-icon-tooltip="hintIconTooltip"
        :hint-color="hintColor"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :slots="node?.slots"
        :error="errors[0]"
        :errors="displayErrors"
        :control-id="labelId"
        :label-for="false"
        :short-row="!searchable && !bulkToggleable"
    >
        <template #control="{ describedBy, labelledBy }">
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
            :aria-labelledby="labelledBy"
            :aria-describedby="describedBy"
            :aria-invalid="invalid"
            :class="['text-foreground', flowsDown ? 'block' : 'grid gap-2', ...groupColumnClasses]"
            :style="groupStyle"
        >
            <p
                v-if="searchable && filteredOptions.length === 0"
                data-slot="checkbox-list-no-results"
                class="text-sm text-muted-foreground"
            >
                {{ noResultsLabel }}
            </p>
            <!--
              A column-flowing option is kept whole and spaced by its own margin, as columns have no
              row gap.
            -->
            <div
                v-for="option in filteredOptions"
                :key="String(option.value)"
                data-slot="checkbox-list-option"
                :class="['flex gap-2', describe(option.value) ? 'items-start' : 'items-center', flowsDown ? 'mb-2 break-inside-avoid' : '', option.disabled === true && 'opacity-50']"
            >
                <Checkbox
                    :id="optionId(option.value)"
                    :model-value="isChecked(option.value)"
                    :disabled="disabled || option.disabled === true"
                    :aria-describedby="describe(option.value) ? descriptionId(option.value) : undefined"
                    :class="describe(option.value) ? 'mt-0.5' : undefined"
                    v-bind="extraInputAttributes"
                    @update:model-value="(checked) => toggle(option.value, checked)"
                />
                <div v-if="describe(option.value)" class="grid gap-0.5">
                    <FieldLabel :for="optionId(option.value)" class="font-normal">{{ option.label }}</FieldLabel>
                    <FieldDescription :id="descriptionId(option.value)">{{ describe(option.value) }}</FieldDescription>
                </div>
                <FieldLabel v-else :for="optionId(option.value)" class="font-normal">{{ option.label }}</FieldLabel>
            </div>
        </div>
        </template>
    </OrielFieldFrame>
</template>
