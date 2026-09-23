<script setup lang="ts">
import { computed } from "vue";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { FilterFields, TableFilterState } from "@/composables/orielTableState";
import { gridColumnsClasses } from "@/lib/gridClasses";
import type { TableTr } from "@/lib/tableTranslations";
import OrielTableFilterSchema from "./OrielTableFilterSchema.vue";
import OrielTableFilterSearchable from "./OrielTableFilterSearchable.vue";

// The filter form BODY (ADR-0051), extracted from the toolbar's popover
// content so the same controls, the same pending buffer, and the same
// Apply/Reset row render identically whichever surface mounts them: the
// toolbar's popover today, and a modal or an always-visible inline block once
// those placements land (ADR-0051's filtersLayout). Nothing here reads its
// own DOM ancestor or assumes a Popover/Dialog is present.
//
// `filters` is already the caller's SUPPORTED list: the KNOWN_FILTER_TYPES
// dev-warning and the unknown-type skip stay the caller's job one level up,
// because "which filter types this host tolerates" is a decision every
// mounter shares, not a rendering concern this shared body should own.
//
// `pending` is the whole draft buffer keyed by filter name, and `setPending`
// REWRITES one filter's whole field map in a single call — it never merges
// into the prior one — matching how the state composable's
// setFilter()/applyFilters() replace a filter's whole query-string subtree
// rather than patching it (ADR-0051 D1/D4a).
const props = defineProps<{
    filters: TableFilterState[];
    pending: Record<string, FilterFields>;
    setPending: (name: string, fields: FilterFields) => void;
    liveFilters: boolean;
    appliedFilterCount: number;
    onApply: () => void;
    onReset: () => void;
    tr: TableTr;
    // An optional heading rendered above the controls (v5's own "Filters"
    // heading, packages/tables/resources/views/components/filters.blade.php:14-16).
    // The popover's icon-only trigger already names the whole affordance on
    // its own aria-label/title (ADR-0020 D4), so the toolbar leaves this
    // unset; an always-visible placement that renders no separate trigger of
    // its own is expected to pass one.
    heading?: string;
    // The filter form's resolved column count (filtersFormColumns, ADR-0051).
    // Applied to an INNER grid wrapping only the per-filter controls
    // (gridColumnsClasses, the same literal-class table OrielGridContext
    // uses), never to this component's own outer root: CSS Grid distributes
    // only DIRECT children into cells, so the heading and the Apply/Reset row
    // stay outside that grid and keep spanning the full width, stacked above
    // and below it by the outer flex column. Unset renders one column
    // (gridColumnsClasses(undefined, 1)), which is the popover's own layout
    // today and stays visually a plain vertical stack.
    columns?: number | Record<string, number>;
    // Where the reset sits (ADR-0097, v5's filtersResetActionPosition). Header
    // is the default on both sides, so the wire carries only "footer".
    resetPosition?: string;
}>();

const resetInFooter = computed(() => props.resetPosition === "footer");
const showsReset = computed(() => props.appliedFilterCount > 0);

// The sentinel value for a filter's "Any" option: the vendored select forbids
// an empty item value, so this stands in for "no selection" and maps back to
// clearing the filter.
const ANY_VALUE = "__any";

function fieldsFor(name: string): FilterFields {
    return props.pending[name] ?? {};
}

function scalarField(name: string, field: string): string | null {
    const value = fieldsFor(name)[field];

    return typeof value === "string" ? value : null;
}

function listField(name: string, field: string): string[] {
    const value = fieldsFor(name)[field];

    // Members are narrowed rather than asserted: since ADR-0054 a field's value
    // can be a rule tree, and the built-in controls this file renders read
    // scalar fields only. A tree reaching here would be a filter type mismatch,
    // and answering "no members" is the reading that cannot paint a wrong one.
    return Array.isArray(value) ? value.filter((member): member is string => typeof member === "string") : [];
}

// The base filter's own field name is `isActive` (ADR-0051 D4a, Filament's
// own), written as the '1' activation token or dropped entirely, never a
// boolean on the wire.
function isBaseChecked(name: string): boolean {
    return scalarField(name, "isActive") === "1";
}

function onBaseFilter(name: string, checked: boolean): void {
    props.setPending(name, { isActive: checked ? "1" : null });
}

// Shared by the ternary and the single (non-searchable) select: both read and
// write the `value` field (ADR-0051 D4a).
function onSelectFilter(name: string, value: unknown): void {
    const selected = String(value);

    props.setPending(name, { value: selected === ANY_VALUE ? null : selected });
}

// A multiple() select's members now travel as a real array under `values`
// (ADR-0051 D4a, retiring the ADR-0030 D4 comma convention), never a joined
// string.
function onMemberToggle(name: string, member: string, checked: boolean): void {
    const members = listField(name, "values").filter((candidate) => candidate !== member);

    if (checked) {
        members.push(member);
    }

    props.setPending(name, { values: members.length > 0 ? members : null });
}

// The searchable combobox's own pending shape mirrors filter.multiple: a
// single filter reads/writes the scalar `value` field, a multiple one the
// array `values` field. OrielTableFilterSearchable itself stays untyped about
// which field it is — it only knows "one value or many" — so the field name is
// resolved here, at the boundary.
function searchablePending(filter: TableFilterState): string | string[] | null {
    return filter.multiple ? listField(filter.name, "values") : scalarField(filter.name, "value");
}

function setSearchablePending(filter: TableFilterState, value: string | string[] | null): void {
    if (filter.multiple) {
        props.setPending(filter.name, { values: Array.isArray(value) && value.length > 0 ? value : null });

        return;
    }

    props.setPending(filter.name, { value: typeof value === "string" && value !== "" ? value : null });
}
</script>

<template>
    <div class="flex flex-col gap-3" data-oriel-table-filters>
        <!-- v5's header row (filters.blade.php:16-40): the heading, and the
        reset beside it unless the table moved it to the footer. The row exists
        without a heading too, because six of the nine placements pass none. -->
        <div
            v-if="props.heading || (!resetInFooter && showsReset)"
            class="flex items-center justify-between gap-2"
            data-slot="table-filters-header"
        >
            <span v-if="props.heading" class="text-sm font-semibold">{{ props.heading }}</span>
            <Button
                v-if="!resetInFooter && showsReset"
                variant="ghost"
                size="sm"
                class="ms-auto"
                data-slot="table-filters-reset"
                @click="props.onReset"
            >
                {{ props.tr('filtersReset', 'Reset filters') }}
            </Button>
        </div>

        <!-- The controls' own grid (ADR-0051 filtersFormColumns): only THIS
        wrapper's direct children are the per-filter divs, so gridColumnsClasses
        actually distributes one filter per cell. The heading above and the
        Apply/Reset row below sit outside it, in the outer flex column, so they
        stay full width regardless of the column count. -->
        <div class="grid gap-3" :class="gridColumnsClasses(props.columns, 1)" data-oriel-table-filters-grid>
        <!-- A query builder spans the whole grid row (ADR-0054). Filament v5
        does the same and does it the same way — unconditionally, in the
        filter's own `setUp()` (`Tables/Filters/QueryBuilder.php:85`,
        `$this->columnSpanFull()`, against the trait default of `1` every other
        filter keeps) — so the span belongs to the TYPE rather than to author
        state, and the client can read it off the type without the wire carrying
        a span it would never vary. It is not cosmetic: the always-visible
        placements default to a 2-to-5 column ramp, and a rule tree holding a
        nested group inside one fifth of a row is unusable at every width. -->
        <div
            v-for="filter in props.filters"
            :key="filter.name"
            class="flex flex-col gap-1.5"
            :class="filter.type === 'query-builder' ? 'col-span-full' : undefined"
            :data-slot="`table-filter-${filter.name}`"
        >
            <!-- A filter carrying its own schema replaces the built-in
            control outright (ADR-0051 D1): the type discriminator stays
            whatever the server sent (a schema-bearing Filter is still
            'base'), so this branches on schema presence before the type
            switch below ever runs. -->
            <div v-if="(filter.schema ?? []).length > 0" role="group" :aria-label="filter.label">
                <OrielTableFilterSchema
                    :filter="filter"
                    :fields="fieldsFor(filter.name)"
                    :set-fields="(fields: FilterFields) => props.setPending(filter.name, fields)"
                />
            </div>

            <!-- The base filter: a checkbox row, or a switch row under
            toggle() (ADR-0030 D6), writing the isActive field (ADR-0051
            D4a). -->
            <label
                v-else-if="filter.type === 'base'"
                class="flex items-center gap-2 text-sm font-medium"
            >
                <Switch
                    v-if="filter.toggle"
                    :model-value="isBaseChecked(filter.name)"
                    :aria-label="filter.label"
                    data-slot="table-filter-toggle"
                    @update:model-value="(checked: boolean) => onBaseFilter(filter.name, checked)"
                />
                <Checkbox
                    v-else
                    :model-value="isBaseChecked(filter.name)"
                    :aria-label="filter.label"
                    data-slot="table-filter-checkbox"
                    @update:model-value="(checked) => onBaseFilter(filter.name, checked === true)"
                />
                <span>{{ filter.label }}</span>
            </label>

            <!-- The ternary: a three-option select over the
            placeholder/true/false labels (ADR-0030 D3/D6), reading and
            writing the value field (ADR-0051 D4a). -->
            <template v-else-if="filter.type === 'ternary'">
                <label class="text-sm font-medium">{{ filter.label }}</label>
                <Select
                    :model-value="scalarField(filter.name, 'value') ?? ANY_VALUE"
                    @update:model-value="(value) => onSelectFilter(filter.name, value)"
                >
                    <SelectTrigger class="w-full" :aria-label="filter.label">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem :value="ANY_VALUE">{{ filter.placeholder ?? props.tr('filterAny', 'Any') }}</SelectItem>
                        <SelectItem value="1">{{ filter.trueLabel ?? 'Yes' }}</SelectItem>
                        <SelectItem value="0">{{ filter.falseLabel ?? 'No' }}</SelectItem>
                    </SelectContent>
                </Select>
            </template>

            <!-- A searchable() select filter: the popover combobox
            (ADR-0031 D7) — a filter input over the option list, client-side
            over the wire options or async through the filter's optionsUrl.
            The value/values field split happens at the boundary functions
            above, not inside the combobox itself. -->
            <OrielTableFilterSearchable
                v-else-if="filter.searchable"
                :filter="filter"
                :pending="searchablePending(filter)"
                :set-pending="(value) => setSearchablePending(filter, value)"
                :search-prompt="props.tr('filterSearchPrompt', 'Start typing to search…')"
                :loading-label="props.tr('filterLoading', 'Loading…')"
                :no-results-label="props.tr('filterNoResults', 'No results found')"
                :no-options-label="props.tr('filterNoOptions', 'No options')"
            />

            <!-- A multiple() select: a checkbox group, one row per option
            (ADR-0030 D4/D6), writing the values field as a real array
            (ADR-0051 D4a). -->
            <template v-else-if="filter.multiple">
                <span class="text-sm font-medium">{{ filter.label }}</span>
                <div class="flex flex-col gap-1.5" role="group" :aria-label="filter.label">
                    <label
                        v-for="option in filter.options ?? []"
                        :key="option.value"
                        class="flex items-center gap-2 text-sm"
                    >
                        <Checkbox
                            :model-value="listField(filter.name, 'values').includes(option.value)"
                            data-slot="table-filter-member"
                            @update:model-value="(checked) => onMemberToggle(filter.name, option.value, checked === true)"
                        />
                        <span>{{ option.label }}</span>
                    </label>
                </div>
            </template>

            <!-- The single select, the ADR-0012 original, writing the value
            field (ADR-0051 D4a). -->
            <template v-else>
                <label class="text-sm font-medium">{{ filter.label }}</label>
                <Select
                    :model-value="scalarField(filter.name, 'value') ?? ANY_VALUE"
                    @update:model-value="(value) => onSelectFilter(filter.name, value)"
                >
                    <SelectTrigger class="w-full" :aria-label="filter.label">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem :value="ANY_VALUE">{{ props.tr('filterAny', 'Any') }}</SelectItem>
                        <SelectItem
                            v-for="option in filter.options ?? []"
                            :key="option.value"
                            :value="option.value"
                        >
                            {{ option.label }}
                        </SelectItem>
                    </SelectContent>
                </Select>
            </template>
        </div>
        </div>

        <div v-if="!props.liveFilters || (resetInFooter && showsReset)" class="flex items-center gap-2" data-slot="table-filters-footer">
            <Button
                v-if="!props.liveFilters"
                size="sm"
                data-slot="table-filters-apply"
                @click="props.onApply"
            >
                {{ props.tr('filtersApply', 'Apply') }}
            </Button>
            <Button
                v-if="resetInFooter && showsReset"
                variant="ghost"
                size="sm"
                data-slot="table-filters-reset"
                @click="props.onReset"
            >
                {{ props.tr('filtersReset', 'Reset filters') }}
            </Button>
        </div>
    </div>
</template>
